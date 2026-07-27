import { getAuth } from "@clerk/express";
import type { Request, Response, NextFunction } from "express";

const DEV_USER_ID = "dev-user";

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (process.env.NODE_ENV !== "production") {
    (req as any).userId = DEV_USER_ID;
    next();
    return;
  }
  const auth = getAuth(req);
  const userId = auth?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  (req as any).userId = userId;
  next();
}

export function getUserId(req: Request): string {
  return (req as any).userId as string;
}
