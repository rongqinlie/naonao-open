import type { NextFunction, Request, Response } from "express";
import { error } from "@/lib/responseFormat";
import { findSession, readSessionId, type PlatformSession } from "@/utils/platform/session";

export function platformSession(req: Request, res: Response, next: NextFunction) {
  if (req.path === "/platform/login" && req.method === "POST") return next();
  const session = findSession(readSessionId(req.headers.cookie));
  if (!session) {
    res.set("Cache-Control", "no-store").status(401).json(error("请先登录", null, 40100));
    return;
  }
  (req as Request & { platform?: PlatformSession }).platform = session;
  next();
}
