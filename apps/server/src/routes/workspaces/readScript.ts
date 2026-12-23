import { raw, Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { error, success } from "@/lib/responseFormat";
import u from "@/utils";

const query = { name: z.string().min(1).max(255).regex(/^[^/\\\x00-\x1f]+\.(docx|txt|md|markdown)$/i) };

// 原文件不落盘，确认分镜后再由画布保存可编辑正文。
export default Router().post("/", validateFields(query, "query"), raw({ type: "application/octet-stream", limit: "10mb" }), async (req, res) => {
  u.mcpControl.assertAppRequest(req);
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json(error("请选择非空的剧本文件"));
  try {
    const text = (await u.documents.readDocument(req.query.name as string, req.body)).toString("utf8").trim();
    if (!text) return res.status(422).json(error("未读取到剧本正文", null, 422));
    if (text.length > 100000) return res.status(413).json(error("单次导入请控制在 10 万字内，长剧本可按集拆分", null, 413));
    res.set("Cache-Control", "no-store").json(success({ text }));
  } catch (cause) {
    res.status(422).json(error(cause instanceof Error ? cause.message : "无法解析剧本", null, 422));
  }
});
