import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { error, success } from "@/lib/responseFormat";
import { createSession, sessionCookie, verifyLocalPassword } from "@/utils/platform/session";

const credentials = { password: z.string().min(1).max(256) };

export default Router().post("/", validateFields(credentials), (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!verifyLocalPassword(req.body.password)) return res.status(401).json(error("工作区密码错误", null, 40100));
  const session = createSession();
  res.setHeader("Set-Cookie", sessionCookie(session));
  res.json(success({ user: session.user }));
});
