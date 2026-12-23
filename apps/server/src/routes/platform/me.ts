import { Router, type Request } from "express";
import { success } from "@/lib/responseFormat";
import type { PlatformSession } from "@/utils/platform/session";

export default Router().get("/", (req, res) => {
  const session = (req as Request & { platform: PlatformSession }).platform;
  res.set("Cache-Control", "no-store").json(success({ user: session.user }));
});
