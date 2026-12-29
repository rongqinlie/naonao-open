import { Router } from "express";
import { validateFields } from "@/lib/middleware";
import u from "@/utils";

export default Router().get("/", validateFields(u.harness.taskFields, "query"), async (req, res) => {
  const { bytes, mimeType, hash } = await u.harness.video(req.query.taskId as string);
  res.set({ "Content-Type": mimeType, "X-Naonao-Sha256": hash, "X-Content-Type-Options": "nosniff" }).send(bytes);
});
