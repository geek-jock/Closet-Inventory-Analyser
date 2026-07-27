import { Readable } from 'stream';
import {
  RequestUploadUrlBody,
  RequestUploadUrlResponse,
} from '@workspace/api-zod';
import { Router, type IRouter, type Request, type Response } from 'express';

import { ObjectPermission } from '../lib/objectAcl';
import {
  ObjectNotFoundError,
  ObjectStorageService,
} from '../lib/objectStorage';
import { requireAuth, getUserId } from '../lib/auth';

const router: IRouter = Router();
const objectStorageService = new ObjectStorageService();

/**
 * POST /storage/uploads/request-url
 *
 * Request a presigned URL for direct-to-GCS upload.
 * Auth required — prevents unauthenticated write-URL minting.
 * After the upload completes, the client MUST call /storage/confirm-upload
 * to register ownership via ACL metadata before the object can be served.
 */
router.post('/storage/uploads/request-url', requireAuth, async (req: Request, res: Response) => {
  const parsed = RequestUploadUrlBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Missing or invalid required fields' });
    return;
  }

  try {
    const { name, size, contentType } = parsed.data;
    const uploadURL = await objectStorageService.getObjectEntityUploadURL();
    const objectPath = objectStorageService.normalizeObjectEntityPath(uploadURL);

    res.json(
      RequestUploadUrlResponse.parse({
        uploadURL,
        objectPath,
        metadata: { name, size, contentType },
      }),
    );
  } catch (error) {
    req.log.error({ err: error }, 'Error generating upload URL');
    res.status(500).json({ error: 'Failed to generate upload URL' });
  }
});

/**
 * POST /storage/confirm-upload
 *
 * After a direct-to-GCS upload completes, call this to register ACL ownership.
 * Accepts the objectPath (entity ID) returned by /storage/uploads/request-url.
 * Returns the entity ID which is then used with GET /storage/objects/:objectPath.
 */
router.post('/storage/confirm-upload', requireAuth, async (req: Request, res: Response) => {
  const userId = getUserId(req);
  const { objectPath } = req.body as { objectPath?: string };

  if (!objectPath || typeof objectPath !== 'string') {
    res.status(400).json({ error: 'objectPath is required' });
    return;
  }

  try {
    const entityId = await objectStorageService.trySetObjectEntityAclPolicy(objectPath, {
      owner: userId,
      visibility: 'private',
    });
    res.json({ ok: true, objectPath: entityId });
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      res.status(404).json({ error: 'Object not found or not yet available' });
      return;
    }
    req.log.error({ err: error }, 'Error confirming upload');
    res.status(500).json({ error: 'Failed to confirm upload' });
  }
});

/**
 * GET /storage/public-objects/*
 *
 * Serve public assets from PUBLIC_OBJECT_SEARCH_PATHS.
 * Unconditionally public — no authentication or ACL checks.
 */
router.get('/storage/public-objects/*filePath', async (req: Request, res: Response) => {
  try {
    const raw = req.params.filePath;
    const filePath = Array.isArray(raw) ? raw.join('/') : raw;
    const file = await objectStorageService.searchPublicObject(filePath);
    if (!file) {
      res.status(404).json({ error: 'File not found' });
      return;
    }

    const response = await objectStorageService.downloadObject(file);
    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));

    if (response.body) {
      const nodeStream = Readable.fromWeb(response.body as ReadableStream<Uint8Array>);
      nodeStream.pipe(res);
    } else {
      res.end();
    }
  } catch (error) {
    req.log.error({ err: error }, 'Error serving public object');
    res.status(500).json({ error: 'Failed to serve public object' });
  }
});

/**
 * GET /storage/objects/*
 *
 * Serve private object entities from PRIVATE_OBJECT_DIR.
 * Security model:
 * 1. Require authentication BEFORE any storage lookup (prevents existence oracle).
 * 2. Retrieve the object file.
 * 3. Check ACL ownership via canAccessObjectEntity — objects without ACL are denied.
 * 4. Return 404 (not 403) for both missing and unauthorized objects to prevent
 *    information disclosure about which paths exist.
 */
router.get('/storage/objects/*path', requireAuth, async (req: Request, res: Response) => {
  const userId = getUserId(req);

  try {
    const raw = req.params.path;
    // Wildcard captures the entity ID (e.g. "uploads/uuid") — no /objects/ prefix
    const entityId = Array.isArray(raw) ? raw.join('/') : raw;

    let objectFile;
    try {
      objectFile = await objectStorageService.getObjectEntityFile(entityId);
    } catch (e) {
      // Uniform 404 — prevents existence oracle regardless of error reason
      res.status(404).json({ error: 'Not found' });
      return;
    }

    const canAccess = await objectStorageService.canAccessObjectEntity({
      userId,
      objectFile,
      requestedPermission: ObjectPermission.READ,
    });

    if (!canAccess) {
      // Return 404 not 403 to prevent path-existence disclosure
      res.status(404).json({ error: 'Not found' });
      return;
    }

    const response = await objectStorageService.downloadObject(objectFile);
    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));

    if (response.body) {
      const nodeStream = Readable.fromWeb(response.body as ReadableStream<Uint8Array>);
      nodeStream.pipe(res);
    } else {
      res.end();
    }
  } catch (error) {
    req.log.error({ err: error }, 'Error serving object');
    res.status(500).json({ error: 'Failed to serve object' });
  }
});

export default router;
