import { useState, useCallback } from "react";
import { useRequestUploadUrl, useConfirmUpload } from "@workspace/api-client-react";

export function useUpload({ onSuccess }: { onSuccess?: (data: { objectPath: string }) => void } = {}) {
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(0);

  const requestUrl = useRequestUploadUrl();
  const confirmUpload = useConfirmUpload();

  const uploadFile = useCallback(async (file: File) => {
    try {
      setIsUploading(true);
      setProgress(10);

      // 1. Request a presigned URL
      const res = await requestUrl.mutateAsync({
        data: {
          name: file.name,
          size: file.size,
          contentType: file.type,
        },
      });

      setProgress(30);

      // 2. Upload directly to GCS presigned URL
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            setProgress(30 + Math.round((event.loaded / event.total) * 50));
          }
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) resolve();
          else reject(new Error(`Upload failed with status ${xhr.status}`));
        };
        xhr.onerror = () => reject(new Error("Upload failed"));
        xhr.open("PUT", res.uploadURL);
        xhr.setRequestHeader("Content-Type", file.type);
        xhr.send(file);
      });

      setProgress(85);

      // 3. Confirm upload to register ACL ownership (required before the file can be served)
      const confirmed = await confirmUpload.mutateAsync({
        data: { objectPath: res.objectPath },
      });

      setProgress(100);

      const finalPath = confirmed.objectPath ?? res.objectPath;
      if (onSuccess) onSuccess({ objectPath: finalPath });
      return finalPath;
    } catch (err) {
      console.error("Upload failed", err);
      throw err;
    } finally {
      setIsUploading(false);
    }
  }, [requestUrl, confirmUpload, onSuccess]);

  return { uploadFile, isUploading, progress };
}
