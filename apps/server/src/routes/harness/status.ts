import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

export default Router().post("/", validateFields({ ...u.harness.taskFields, resume: z.boolean().optional() }), async (req, res) => {
  res.json(success(await u.harness.status(req.body.taskId, req.body.resume === true)));
});
