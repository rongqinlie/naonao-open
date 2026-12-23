import { Router } from "express";
import type { Request } from "express";
import { success } from "@/lib/responseFormat";
import { clearSessionCookie, removeSession, type PlatformSession } from "@/utils/platform/session";

const router = Router();

export default router.post("/", (req, res) => {
  const session = (req as Request & { platform?: PlatformSession }).platform!;
  removeSession(session.sessionId);
  res.setHeader("Set-Cookie", clearSessionCookie());
  res.json(success(null, "已退出登录"));
});
