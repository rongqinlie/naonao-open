import { setTimeout } from "node:timers/promises";
import type { Context } from "@deepseek-ai/cordis";
import type {} from "@deepseek-ai/dsh-launch-environment";
import { z } from "zod";
import { digest, maxVideoBytes, type Workspace } from "./workspace";

const modes = z.enum(["text", "singleImage", "startEndRequired", "endFrameOptional", "startFrameOptional", "reference"]);
const providerId = z.string().regex(/^[a-z][a-zA-Z0-9]{0,95}$/);
const modelId = z.string().trim().min(1).max(200);
const requestId = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/).describe("本工作区内唯一的镜头编号，如 ocean01。重试必须沿用，重新生成须换新编号");
const imagePath = z.string().min(1).max(1024).describe("当前工作区中的相对路径，PNG、JPEG 或 WebP，单张最多 8 MB");
export const requestSchema = z.strictObject({ requestId });
export const submitSchema = requestSchema.extend({
  providerId, modelId,
  mode: modes.describe("text 无图，singleImage 单图，startEndRequired 首尾两张，endFrameOptional 单图为首帧，startFrameOptional 单图为尾帧。传两帧时首帧在前。reference 按模型上限传 1 至 4 张参考图"),
  prompt: z.string().trim().min(1).max(12000).describe("画面、主体动作、运镜和声音要求。支持引用的供应商可用 {{ref 1}} 表示第 1 张图，依次编号"),
  images: z.array(imagePath).min(1).max(4).optional(),
  duration: z.int().min(1).max(60).describe("秒数，必须与模型的分辨率组合匹配"),
  resolution: z.string().trim().min(1).max(64).optional(),
  ratio: z.enum(["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"]),
  generateAudio: z.boolean().optional().describe("仅在模型支持可选音频时设置"),
});
export const statusSchema = requestSchema.extend({
  waitSeconds: z.int().min(0).max(45).optional().describe("仅在运行中等待，默认 10 秒，最多 45 秒"),
  resume: z.boolean().optional().describe("仅对可恢复的中断任务使用，凭原供应商回执恢复"),
});

export const modelSchema = z.object({
  providerId, modelId, label: z.string().max(200), modes: z.array(modes), maxImages: z.int().min(0).max(4),
  audio: z.xor([z.boolean(), z.literal("optional")]).optional(),
  options: z.array(z.object({ duration: z.array(z.number()), resolution: z.array(z.string()) })),
});
export const taskSchema = z.object({
  taskId: z.uuid(), state: z.enum(["running", "interrupted", "succeeded", "failed", "cancelled"]),
  resumable: z.boolean(), canvas: z.string().regex(/^deepseekHarness\/video[a-f0-9]{32}\.json$/),
  extension: z.enum(["mp4", "webm", "mov", "ogv"]).optional(),
});

function taskIdFor(directory: string, id: string) {
  const hex = digest(JSON.stringify(["naonaoVideo", directory, id]));
  return [hex.slice(0, 8), hex.slice(8, 12), "8" + hex.slice(13, 16), "a" + hex.slice(17, 20), hex.slice(20, 32)].join("-");
}

export async function readBytes(response: Response, limit: number) {
  if (!response.body) throw new Error("naonao 未返回内容");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new Error("naonao 响应过大");
      chunks.push(value);
    }
    return Buffer.concat(chunks, size);
  } finally { await reader.cancel().catch(() => {}); }
}

export function launchSetting(ctx: Context, key: string) {
  // 只接受启动环境和用户主配置，项目目录的 .env 不能把私有令牌转发到另一个站点。
  return ctx.get("launchEnvironment")?.getFrom(key, ["process", "user-env"])?.value;
}

export function studio(ctx: Context) {
  const token = launchSetting(ctx, "NAONAO_HARNESS_TOKEN");
  if (!token) return;
  if (!/^[\w-]{32,128}$/.test(token)) throw new Error("请检查 NAONAO_HARNESS_TOKEN 格式");
  const url = URL.parse(launchSetting(ctx, "NAONAO_HARNESS_URL") ?? "http://127.0.0.1:3100");
  if (!url || url.pathname !== "/" || url.username || url.password || url.search || url.hash ||
    (url.protocol !== "https:" && !(url.protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)))) {
    throw new Error("NAONAO_HARNESS_URL 须为 HTTPS 站点或本机回环 HTTP 地址，不能带路径、凭据或参数");
  }

  const origin = url.origin;
  async function fetchStudio(path: string, signal: AbortSignal, body?: unknown) {
    let response: Response;
    try {
      response = await fetch(new URL("/api/harness/" + path, origin), {
        method: body ? "POST" : "GET", redirect: "error", credentials: "omit", cache: "no-store",
        headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined, signal,
      });
    } catch {
      signal.throwIfAborted();
      throw new Error("无法连接 naonao，请检查站点、证书和网络");
    }
    if (response.ok) return response;
    await response.body?.cancel();
    const hints: Record<number, string> = {
      400: "参数与模型能力不匹配，请核对模式、图片、时长和分辨率",
      401: "请核对双方 NAONAO_HARNESS_TOKEN 及服务版本",
      403: "服务拒绝访问，请检查视频授权和工作区",
      404: "服务接口、模型或原任务不存在",
      409: "相同编号的生成参数发生变化、文件冲突或任务尚未完成",
      413: "参考图或视频超过大小限制", 429: "服务正在忙，请稍后复查",
    };
    throw new Error(hints[response.status] ?? "naonao 请求失败，HTTP " + response.status);
  }

  async function json<T>(path: string, schema: z.ZodType<T>, signal: AbortSignal, body?: unknown) {
    const response = await fetchStudio(path, AbortSignal.any([signal, AbortSignal.timeout(30000)]), body);
    const bytes = await readBytes(response, 1024 * 1024);
    try { return z.object({ code: z.literal(200), data: schema }).parse(JSON.parse(bytes.toString())).data; }
    catch { throw new Error("naonao 响应不符合视频接口约定，请检查服务版本"); }
  }

  async function task(action: "generate" | "status" | "cancel", args: z.infer<typeof submitSchema> | z.infer<typeof statusSchema>,
    files: Workspace, signal: AbortSignal) {
    const { requestId } = args;
    const taskId = taskIdFor(files.directory, requestId);
    const suffix = "。请使用原编号 " + requestId + " 查询状态，不要换号重复提交";
    let body: object = { taskId };
    if ("prompt" in args) {
      const { requestId: id, images, ...options } = args;
      const references: string[] = [];
      for (const path of images ?? []) references.push(Buffer.from(await files.image(path)).toString("base64"));
      body = { taskId, ...options, images: references };
    } else if (args.resume) body = { taskId, resume: true };
    try {
      let result = await json(action, taskSchema, signal, body);
      const wait = "waitSeconds" in args ? args.waitSeconds : undefined;
      const until = Date.now() + (action === "status" ? wait ?? 10 : 0) * 1000;
      while (result.taskId === taskId && result.state === "running" && Date.now() < until) {
        await setTimeout(Math.min(3000, until - Date.now()), undefined, { signal });
        result = await json("status", taskSchema, signal, { taskId });
      }
      if (result.taskId !== taskId || result.canvas !== "deepseekHarness/video" + taskId.replaceAll("-", "") + ".json") {
        throw new Error("naonao 返回了其他任务");
      }
      const info = { requestId, ...result };
      if (result.state !== "succeeded") return info;
      if (!result.extension) throw new Error("已生成，尚未取得有效的视频格式");
      const response = await fetchStudio("video?taskId=" + taskId, AbortSignal.any([signal, AbortSignal.timeout(90000)]));
      const types = { mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", ogv: "video/ogg" };
      if (response.headers.get("content-type")?.split(";")[0].trim() !== types[result.extension]) {
        await response.body?.cancel();
        throw new Error("服务器返回了其他类型的文件，未写入工作区");
      }
      const bytes = await readBytes(response, maxVideoBytes);
      if (response.headers.get("x-naonao-sha256") !== digest(bytes)) throw new Error("视频内容校验失败，未写入工作区");
      const saved = await files.save("naonao" + taskId.replaceAll("-", "") + "." + result.extension, bytes);
      return { ...info, ...saved };
    } catch (error) {
      signal.throwIfAborted();
      throw new Error((error instanceof Error ? error.message : "视频任务暂时无法确认") + suffix);
    }
  }
  return { models: (signal: AbortSignal) => json("models", z.array(modelSchema), signal), task };
}
