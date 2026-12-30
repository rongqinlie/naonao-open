import { setTimeout } from "node:timers/promises";
import type { Context } from "@deepseek-ai/cordis";
import type { Domain } from "@deepseek-ai/dsh-storage-domain";
import { z } from "zod";
import { arkKeyPattern, imageModels, setupArk, videoModels } from "./arkModels";
import { imageId, readArk, registerSettings } from "./arkSettings";
import { readBytes, requestSchema, submitSchema, type statusSchema } from "./studio";
import { digest, inspectImage, maxVideoBytes, type Workspace } from "./workspace";

export const arkProvider = "volcengineArk";
export const videoDownloadTimeoutMs = 10 * 60 * 1000;
const originalImage = "doubao-seedream-5-0-flash-260915";
const originalVideo = "doubao-seedance-2-0-fast-260128";
const imageSizes = { "16:9": "2048x1152", "9:16": "1152x2048", "1:1": "1536x1536" };
const ratios = z.enum(["16:9", "9:16", "1:1"]);
const duration = Array.from({ length: 12 }, (_, index) => index + 4);
const resolution = ["480p", "720p"];
const taskPath = "contents/generations/tasks";
const taskId = z.string().regex(/^cgt-[a-zA-Z0-9-]{5,120}$/);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const receipt = z.strictObject({
  fingerprint: hash, modelId: z.enum([...imageModels, ...videoModels].map(model => model.id)), taskId: taskId.optional(),
  firstFrameSha256: hash.optional(), sha256: hash.optional(), completionTokens: z.int().nonnegative().optional(),
});
const domain = { name: "naonao", version: 1, tables: { ark: { valueSchema: receipt } } };
const generated = z.object({
  id: taskId, model: z.string(), status: z.enum(["queued", "running", "succeeded", "cancelled", "failed", "expired"]),
  content: z.object({ video_url: z.string().optional() }).nullish(),
  usage: z.object({ completion_tokens: z.int().nonnegative().optional() }).nullish(),
  error: z.object({ code: z.string().optional() }).nullish(),
});
export const imageSchema = requestSchema.extend({
  providerId: z.literal(arkProvider), modelId: imageId,
  prompt: z.string().trim().min(1).max(1600).describe("单张分镜的场景、人物、动作、景别、构图和光线"),
  ratio: ratios,
});

function errorCode(code?: string) {
  return code && /^[a-zA-Z][a-zA-Z0-9._-]{0,100}$/.test(code) ? code : "Unknown";
}

async function fetchVideo(address: string, signal: AbortSignal) {
  const url = URL.parse(address);
  if (!url || url.protocol !== "https:" || url.username || url.password || url.port || !url.hostname.endsWith(".volces.com")) {
    throw new Error("方舟视频下载域名异常，请核对原任务，未向其他站点发送凭据");
  }
  const downloadSignal = AbortSignal.any([signal, AbortSignal.timeout(videoDownloadTimeoutMs)]);
  const response = await fetch(url, {
    redirect: "error", credentials: "omit", signal: downloadSignal,
  }).catch(() => {
    signal.throwIfAborted();
    throw new Error("方舟已生成视频，暂时无法连接下载地址。请用原编号取回 MP4，不要重新下单。");
  });
  if (response.status !== 200) {
    await response.body?.cancel();
    throw new Error("方舟成片下载失败，HTTP " + response.status + "。请在链接过期前复查原任务");
  }
  const data = await readBytes(response, maxVideoBytes).catch((error) => {
    signal.throwIfAborted();
    if (downloadSignal.aborted || error instanceof TypeError) {
      throw new Error("方舟已生成视频，下载超时或中断。请用原编号取回 MP4，不要重新下单。");
    }
    throw error;
  });
  if (data.length < 24 || data.toString("ascii", 4, 8) !== "ftyp") throw new Error("方舟返回的成片不是有效的 MP4");
  return data;
}

export function ark(ctx: Context) {
  registerSettings(ctx, listModels);
  let opened: Promise<Domain<typeof domain>> | undefined;
  ctx.effect(() => async () => { if (opened) await (await opened).close(); });
  const busy = new Set<string>();

  async function records() {
    const storage = ctx.get("storageDomain");
    if (!storage) throw new Error("需要 Harness 存储服务保存回执，未提交付费任务");
    opened ??= storage.open(domain);
    return (await opened).table("ark");
  }

  async function api<T>(key: string, path: string, schema: z.ZodType<T>, signal: AbortSignal, body?: object) {
    if (!arkKeyPattern.test(key)) throw new Error(setupArk);
    const image = path === "images/generations";
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(image ? 195000 : 30000)]);
    const response = await fetch("https://ark.cn-beijing.volces.com/api/v3/" + path, {
      method: body ? "POST" : "GET", redirect: "error", credentials: "omit", cache: "no-store", signal: timeout,
      headers: { Authorization: "Bearer " + key, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => { throw new Error("无法确认方舟请求结果，请检查网络"); });
    const data = await readBytes(response, image ? 12 * 1024 * 1024 : 2 * 1024 * 1024);
    let result: unknown;
    try { result = JSON.parse(data.toString()); } catch {
      if (response.ok) throw new Error("方舟返回了非 JSON 响应，HTTP " + response.status);
    }
    if (!response.ok) {
      const code = z.object({ error: z.object({ code: z.string() }) }).safeParse(result).data?.error.code;
      const reason = response.status === 401 ? "，请检查专用 Key" : response.status === 403 || response.status === 404 ? "，请核对模型开通状态和 Key 权限" : "";
      const message = "方舟请求失败，HTTP " + response.status + " " + errorCode(code) + reason;
      throw Object.assign(new Error(message), { status: response.status });
    }
    const parsed = schema.safeParse(result);
    if (!parsed.success) throw new Error("方舟响应缺少必要字段，请核对原请求");
    return parsed.data;
  }

  async function listModels(key: string, signal: AbortSignal) {
    const result = await api(key, "models", z.object({ data: z.array(z.object({ id: z.string() })) }), signal);
    return new Set(result.data.map(model => model.id));
  }

  async function models(signal: AbortSignal) {
    const { apiKey, settings } = await readArk(ctx);
    if (!apiKey) return;
    const visible = await listModels(apiKey, signal);
    // 付费前就检查持久化能力，避免生成结束才发现宿主无法记录任务。
    await records();
    return {
      imageModels: imageModels.filter(model => model.id === settings.imageId && visible.has(model.id)).map(model => ({
        providerId: arkProvider, modelId: model.id, label: model.label, ratios: ratios.options,
      })),
      models: videoModels.filter(model => model.id === settings.videoId && visible.has(model.id)).map(model => ({
        providerId: arkProvider, modelId: model.id, label: model.label, modes: ["singleImage"], maxImages: 1,
        audio: "optional", options: [{ duration, resolution }],
      })),
    };
  }

  function slot(files: Workspace, requestId: string, video: boolean) {
    // 沿用 1.1 版的回执地址，切换模型不能让同一镜头产生第二笔订单。
    return digest(JSON.stringify([files.directory, requestId, video ? originalVideo : originalImage]));
  }

  async function videoInput(files: Workspace, args: z.infer<typeof submitSchema>) {
    if (args.mode !== "singleImage" || args.images?.length !== 1 ||
      !duration.includes(args.duration) || !resolution.includes(args.resolution ?? "") || !ratios.safeParse(args.ratio).success) {
      throw new Error("方舟视频需要单张首帧，4 至 15 秒，480p 或 720p，16:9、9:16 或 1:1");
    }
    const data = await files.image(args.images[0]);
    const { width, height, extension } = inspectImage(data);
    const [w, h] = args.ratio.split(":").map(Number);
    if (Math.min(width, height) < 300 || Math.max(width, height) > 6000 || Math.abs(width * h / (height * w) - 1) > 0.02) {
      throw new Error("请使用边长 300 至 6000 像素且与目标画幅一致的首帧");
    }
    const url = "data:image/" + (extension === "jpg" ? "jpeg" : extension) + ";base64," + Buffer.from(data).toString("base64");
    const body = {
      model: args.modelId, content: [{ type: "text", text: args.prompt }, { type: "image_url", role: "first_frame", image_url: { url } }],
      duration: args.duration, resolution: args.resolution, ratio: "adaptive", generate_audio: args.generateAudio ?? false, watermark: false,
    };
    return { body, firstFrameSha256: digest(data) };
  }

  // 先持久化请求摘要，再发唯一一次 POST。连接中断不能证明平台没接单。
  async function selection(video: boolean, modelId: string) {
    const { settings, apiKey } = await readArk(ctx);
    if (!apiKey || !arkKeyPattern.test(apiKey)) return { error: setupArk };
    const selected = video ? settings.videoId : settings.imageId;
    if (modelId !== selected) {
      return { error: "模型与「设置 → naonao 视频」不符，未提交。请用 naonao_video_models 重新查询并确认模型。" };
    }
    return { apiKey, selected };
  }

  async function submit(files: Workspace, args: z.infer<typeof imageSchema> | z.infer<typeof submitSchema>, signal: AbortSignal) {
    const { requestId, prompt, modelId } = args;
    const video = "mode" in args;
    // 用户在授权弹窗显示期间可能修改了配置，付款前再核对一次。
    const { apiKey, selected, error } = await selection(video, modelId);
    if (!apiKey || !selected) throw new Error(error);
    const { body, firstFrameSha256 } = video ? await videoInput(files, args) : {
      body: { model: modelId, prompt, size: imageSizes[args.ratio], response_format: "b64_json", output_format: "jpeg", watermark: false },
      firstFrameSha256: undefined,
    };
    const id = slot(files, requestId, video);
    if (busy.has(id)) throw new Error("该镜头正在提交，请等待原任务，禁止换号重提");
    busy.add(id);
    try {
      const table = await records();
      const fingerprint = digest(JSON.stringify(body));
      const previous = table.get(id);
      if (previous) {
        if (previous.fingerprint !== fingerprint) throw new Error("相同编号对应的参数或首帧已经变化，未重复提交");
        if (video) {
          const result = await status(files, { requestId, waitSeconds: 0 }, signal);
          if (!result) throw new Error("原视频回执丢失，未重复下单");
          return result;
        }
        if (previous.sha256) {
          const saved = await files.savedFile("naonao" + id.slice(0, 32) + ".jpg", previous.sha256);
          if (saved) return { requestId, state: "succeeded", providerId: arkProvider, modelId, ...saved };
        }
        throw new Error("该分镜已提交且无法确认本地结果，请先核对方舟用量，未重复下单");
      }
      signal.throwIfAborted();
      const pending = { modelId: selected, fingerprint, firstFrameSha256 };
      await table.put(id, pending);
      try {
        if (video) {
          const result = await api(apiKey, taskPath, z.object({ id: taskId }), signal, body);
          await table.put(id, { ...pending, taskId: result.id });
          return { requestId, state: "running", providerId: arkProvider, modelId, taskId: result.id, firstFrameSha256, resumable: false };
        }
        const result = await api(apiKey, "images/generations", z.object({ data: z.array(z.object({ b64_json: z.string() })).length(1) }), signal, body);
        const bytes = Buffer.from(result.data[0].b64_json, "base64");
        const { width, height, extension } = inspectImage(bytes);
        if (extension !== "jpg") throw new Error("方舟返回的分镜格式与 JPEG 请求不符");
        const file = "naonao" + id.slice(0, 32) + ".jpg";
        const saved = await files.save(file, bytes);
        await table.put(id, { ...pending, sha256: saved.sha256 });
        return { requestId, state: "succeeded", providerId: arkProvider, modelId, width, height, ...saved, file };
      } catch (error) {
        signal.throwIfAborted();
        throw new Error((error instanceof Error ? error.message : "提交或保存失败") + "。请核对方舟记录，不要自动换编号重试");
      }
    } finally { busy.delete(id); }
  }

  async function status(files: Workspace, args: z.infer<typeof statusSchema>, signal: AbortSignal) {
    if (!ctx.get("storageDomain")) return;
    const { requestId, waitSeconds = 10 } = args;
    const id = slot(files, requestId, true);
    const table = await records();
    const record = table.get(id);
    if (!record) return;
    if (!record.taskId) throw new Error("未取得方舟视频回执，请先核对控制台，禁止自动重提");
    const info = {
      providerId: arkProvider, modelId: record.modelId, requestId, taskId: record.taskId,
      firstFrameSha256: record.firstFrameSha256, resumable: false,
    };
    const file = "naonao" + id.slice(0, 32) + ".mp4";
    if (record.sha256) {
      const saved = await files.savedFile(file, record.sha256);
      if (saved) return { ...info, state: "succeeded", completionTokens: record.completionTokens, ...saved };
    }
    const { apiKey } = await readArk(ctx);
    if (!apiKey) throw new Error(setupArk);
    const until = Date.now() + waitSeconds * 1000;
    while (true) {
      const result: z.infer<typeof generated> = await api(apiKey, taskPath + "/" + record.taskId, generated, signal);
      if (result.id !== record.taskId || result.model !== record.modelId) throw new Error("方舟回执与原视频任务不匹配");
      if (result.status === "succeeded") {
        if (!result.content?.video_url) throw new Error("方舟暂无下载地址，请复查原任务");
        const bytes = await fetchVideo(result.content.video_url, signal);
        if (record.sha256 && digest(bytes) !== record.sha256) throw new Error("重新下载的视频与原结果不符");
        const saved = await files.save(file, bytes);
        const completionTokens = result.usage?.completion_tokens;
        await table.put(id, { ...record, sha256: saved.sha256, completionTokens });
        return { ...info, state: "succeeded", ...saved, file, completionTokens };
      }
      if (result.status !== "running" && result.status !== "queued") {
        return { ...info, state: result.status === "cancelled" ? "cancelled" : "failed", reason: result.status + " " + errorCode(result.error?.code) };
      }
      if (Date.now() >= until) return { ...info, state: "running" };
      await setTimeout(Math.min(4000, until - Date.now()), undefined, { signal });
    }
  }

  async function hasVideo(files: Workspace, requestId: string) {
    if (!ctx.get("storageDomain")) return false;
    return !!(await records()).get(slot(files, requestId, true));
  }

  return { models, selection, submit, status, hasVideo };
}
