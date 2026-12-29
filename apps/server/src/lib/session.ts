import type { NextFunction, Request, Response } from "express";
import { error } from "@/lib/responseFormat";
import { findSession, readSessionId, verifyHarnessToken, type PlatformSession } from "@/utils/platform/session";

const harnessRoutes = new Set(["GET /harness/models", "POST /harness/generate", "POST /harness/status", "POST /harness/cancel", "GET /harness/video"]);

export function platformSession(req: Request, res: Response, next: NextFunction) {
  if (req.path === "/platform/login" && req.method === "POST") return next();
  if (req.path.toLowerCase().startsWith("/harness/")) {
    res.set("Cache-Control", "no-store");
    if (harnessRoutes.has(req.method + " " + req.path) && !req.get("origin") && verifyHarnessToken(req.get("authorization"))) return next();
    res.status(401).json(error("未授权的视频插件请求", null, 401));
    return;
  }
  const session = findSession(readSessionId(req.headers.cookie));
  if (!session) {
    res.set("Cache-Control", "no-store").status(401).json(error("请先登录", null, 40100));
    return;
  }
  (req as Request & { platform?: PlatformSession }).platform = session;
  next();
}
