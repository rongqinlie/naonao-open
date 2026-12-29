import { Router } from "express";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

export default Router().post("/", validateFields(u.harness.taskFields), async (req, res) => {
  res.json(success(await u.harness.status(req.body.taskId, false, true)));
});
