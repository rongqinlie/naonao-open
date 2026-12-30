import { randomUUID } from "node:crypto";
import { Worker } from "node:worker_threads";
import type { Context } from "@deepseek-ai/cordis";
import type { JsonSchemaNode, ToolRunContext } from "@deepseek-ai/dsh-tools";
import { z } from "zod";
import { ark, arkProvider, imageSchema, videoDownloadTimeoutMs } from "./ark";
import { setupArk } from "./arkModels";
import type { RenderInput } from "./renderer";
import { modelSchema, requestSchema, statusSchema, studio, submitSchema, taskSchema } from "./studio";
import { workspace } from "./workspace";

export const name = "naonaoVideo";
export const inject = ["tools", "fs", "workingDirectory"];

const text = (length: number) => z.string().trim().min(1).max(length).regex(/^[^\x00-\x09\x0b-\x1f\x7f]+$/u);
const renderSchema = z.strictObject({
  ratio: z.enum(["16:9", "9:16", "1:1"]).optional().describe("默认 16:9，短边为 720 像素"),
  scenes: z.array(z.strictObject({
    title: text(54).describe("画面主标题，最多 54 字，推荐 16 字以内"),
    caption: text(96).optional().describe("可选副标题，最多 96 字"),
    seconds: z.int().min(1).max(15).optional().describe("1 至 15 秒，默认 4 秒"),
    image: z.string().min(1).max(1024).optional().describe("工作区内 PNG、JPEG 或 WebP 相对路径，省略时使用动态山景"),
  })).min(1).max(12).describe("按顺序编排 1 至 12 个镜头，总时长不超过 60 秒"),
});

const saved = z.strictObject({ file: z.string(), bytes: z.int(), sha256: z.string() });
const renderOutput = saved.extend({
  state: z.literal("succeeded"), kind: z.literal("local"), width: z.int(), height: z.int(), seconds: z.int(),
});
const modelsOutput = z.strictObject({
  local: z.boolean(), connected: z.boolean(), models: z.array(modelSchema),
  imageModels: z.array(z.object({ providerId: z.string(), modelId: z.string(), label: z.string(), ratios: z.array(z.string()) })),
  guidance: z.string(),
});
const model = { providerId: z.string(), modelId: z.string() };
const imageOutput = saved.extend({
  ...requestSchema.shape, ...model, state: z.literal("succeeded"), width: z.int().optional(), height: z.int().optional(),
});
const taskOutput = taskSchema.extend({
  ...requestSchema.shape, ...saved.partial().shape, taskId: z.string(), canvas: z.string().optional(),
  providerId: model.providerId.optional(), modelId: model.modelId.optional(), firstFrameSha256: z.string().optional(),
  completionTokens: z.int().optional(), reason: z.string().optional(),
});

async function encode(input: RenderInput, signal: AbortSignal) {
  signal.throwIfAborted();
  const worker = new Worker(new URL("./renderer.js", import.meta.url), {
    workerData: input, env: {}, execArgv: [], resourceLimits: { maxOldGenerationSizeMb: 384 },
  });
  let abort: () => void;
  try {
    return await new Promise<Uint8Array>((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      worker.once("message", result => result.bytes ? resolve(result.bytes) : reject(new Error(result.message)));
      worker.once("error", () => reject(new Error("无法启动渲染，请重新安装完整的 naonao 视频插件")));
      worker.once("exit", () => reject(new Error("渲染进程提前退出")));
    });
  } finally {
    signal.removeEventListener("abort", abort!);
    await worker.terminate();
  }
}

function toolSchema(schema: z.ZodObject) {
  // Harness 的 JSON Schema 子集不接受长度、范围和正则，实际调用仍按完整的 Zod 规则校验。
  const parameters = z.toJSONSchema(schema, {
    target: "draft-7",
    override({ jsonSchema }) {
      for (const key of ["minLength", "maxLength", "minimum", "maximum", "minItems", "maxItems", "pattern", "format"]) delete jsonSchema[key];
    },
  });
  delete parameters.$schema;
  // 去除 Zod 附加的不可枚举 ~standard，确保 Harness 能将工具参数完整投影给模型。
  return structuredClone(parameters);
}

export function apply(ctx: Context) {
  const direct = ark(ctx);
  function register<T extends z.ZodObject>(name: string, description: string, schema: T, output: z.ZodObject,
    execute: (args: z.output<T>, exec: ToolRunContext) => Promise<object>) {
    // 沿用原编号提交也会进入取片流程，下载之外还需留出轮询、校验和保存时间。
    const canDownload = name === "naonao_video_status" || name === "naonao_generate_video";
    ctx.tools.register({
      name, description, parameters: toolSchema(schema),
      timeoutMs: canDownload ? videoDownloadTimeoutMs + 2 * 60 * 1000 : 240000,
      output: {
        schema: toolSchema(output) as JsonSchemaNode,
        render: (_args, result) => [{ type: "text", text: JSON.stringify(result) }],
      },
      async execute(input, exec) {
        exec.signal.throwIfAborted();
        const parsed = schema.safeParse(input);
        if (!parsed.success) {
          const fields = parsed.error.issues.slice(0, 5).map(issue => issue.path.join(".") || "参数");
          throw new Error("请根据工具说明检查字段及取值范围，不能添加额外参数。涉及 " + fields.join("、"));
        }
        return execute(parsed.data, exec);
      },
    });
  }

  let rendering = false;
  register("naonao_render_video", "本机将分镜文字和可选的本地图片渲染为无声 H.264 MP4，输出到当前工作区。无需密钥、无外发。只在用户需要图文短片、预演或本地渲染时使用，不能当成 AI 模型生成的画面。", renderSchema, renderOutput, async ({ scenes, ratio = "16:9" }, exec) => {
    if (rendering) throw new Error("当前有本地渲染正在进行，请稍后重试");
    const seconds = scenes.reduce((sum, scene) => sum + (scene.seconds ?? 4), 0);
    if (seconds > 60) throw new Error("单条视频最多 60 秒，请拆分镜头");
    rendering = true;
    try {
      const files = await workspace(ctx, exec);
      const width = ratio === "16:9" ? 1280 : 720;
      const height = ratio === "9:16" ? 1280 : 720;
      const input: RenderInput = { width, height, scenes: [] };
      let size = 0;
      for (const scene of scenes) {
        const image = scene.image ? await files.image(scene.image) : undefined;
        size += image?.byteLength ?? 0;
        if (size > 32 * 1024 * 1024) throw new Error("分镜图合计不能超过 32 MB");
        input.scenes.push({ ...scene, seconds: scene.seconds ?? 4, image });
      }
      const bytes = await encode(input, AbortSignal.any([exec.signal, AbortSignal.timeout(210000)]));
      const saved = await files.save("naonao" + randomUUID().replaceAll("-", "") + ".mp4", bytes);
      return { state: "succeeded", kind: "local", width, height, seconds, ...saved };
    } finally { rendering = false; }
  });

  register("naonao_video_models", "先查分镜生图 imageModels 和视频 models。火山方舟支持 Seedream 生图后将结果作为 Seedance 首帧。local 和 localMotion 仅为本地渲染，不是 AI 生成。缺少方舟模型时指引用户打开「设置 → naonao 视频」，不要索取密钥或用渲染替代。", z.strictObject({}), modelsOutput, async (_, exec) => {
    const client = studio(ctx);
    const catalog = await direct.models(exec.signal);
    const models = client ? await client.models(exec.signal) : [];
    return {
      local: true, connected: !!(client || catalog), models: [...(catalog?.models ?? []), ...models],
      imageModels: catalog?.imageModels ?? [],
      guidance: catalog ? "方舟只列出「设置 → naonao 视频」已选择且账号可见的模型，实际调用还需开通并授权。生图和视频使用同一画幅，首帧传图片工具返回的 file。" : setupArk,
    };
  });

  ctx.on("tools/pre-execute", async (exec, next) => {
    const decision = await next();
    if (decision.kind !== "allow") return decision;
    if (exec.name === "naonao_generate_image") {
      const args = imageSchema.safeParse(exec.arguments).data;
      if (!args) return decision;
      const { error } = await direct.selection(false, args.modelId);
      if (error) return { kind: "deny", reason: error };
      return { kind: "ask", reason: "将分镜 " + args.requestId + " 的提示词发送给火山方舟 " + args.modelId + "，付费生成一张 " + args.ratio + " 图片。" };
    }
    if (exec.name === "naonao_generate_video") {
      const parsed = submitSchema.safeParse(exec.arguments);
      if (!parsed.success) return decision;
      const { providerId, modelId, images, duration, requestId, resolution } = parsed.data;
      if (providerId === arkProvider) {
        const { error } = await direct.selection(true, modelId);
        if (error) return { kind: "deny", reason: error };
      } else if (!studio(ctx)) return decision;
      return { kind: "ask", reason: "提交镜头 " + requestId + " 到 " + providerId + " / " + modelId + "，发送提示词与 " + (images?.length ?? 0) + " 张图，" + (resolution ?? "") + " " + duration + " 秒。供应商可能收费。" };
    }
    if (exec.name === "naonao_video_status" && statusSchema.safeParse(exec.arguments).data?.resume && studio(ctx)) {
      return { kind: "ask", reason: "使用原回执继续中断的 naonao 视频任务。" };
    }
    if (exec.name === "naonao_cancel_video" && requestSchema.safeParse(exec.arguments).success && studio(ctx)) {
      return { kind: "ask", reason: "停止 naonao 原任务，已接单的供应商仍可能计费。" };
    }
    return decision;
  });

  async function remote(action: "generate" | "status" | "cancel", args: z.infer<typeof submitSchema> | z.infer<typeof statusSchema>, exec: ToolRunContext) {
    const client = studio(ctx);
    if (!client) throw new Error("未连接 naonao。请在服务端和 Harness 配置 NAONAO_HARNESS_TOKEN，勿将密钥发到对话中");
    const files = await workspace(ctx, exec);
    if (action !== "status" && await direct.hasVideo(files, args.requestId)) {
      throw new Error("此编号已有方舟视频任务，未向自托管服务发送请求。请在方舟控制台管理原任务");
    }
    return client.task(action, args, files, exec.signal);
  }

  register("naonao_generate_image", "使用 naonao_video_models 返回的火山方舟 Seedream 模型付费生成一张 AI 分镜图并保存。后续图生视频传入返回的 file 字段，使用相同画幅。超时不自动重提。", imageSchema, imageOutput, async (args, exec) => {
    return direct.submit(await workspace(ctx, exec), args, exec.signal);
  });
  register("naonao_generate_video", "按 naonao_video_models 提交视频任务。火山方舟用 singleImage，images 填一张分镜图的相对路径，画幅与首帧一致。会向供应商发送提示词和图片并计费。用原 requestId 查询，断线或超时禁止换号重提。", submitSchema, taskOutput, async (args, exec) => {
    if (args.providerId !== arkProvider) return remote("generate", args, exec);
    return direct.submit(await workspace(ctx, exec), args, exec.signal);
  });
  register("naonao_video_status", "原工作区按 requestId 查询并取回成片。running 时建议 waitSeconds 设为 40 继续查。succeeded 后给出 file，若有 canvas 也一并提供。仅在 resumable 为真且用户同意时才传 resume。", statusSchema, taskOutput, async (args, exec) => {
    const result = await direct.status(await workspace(ctx, exec), args, exec.signal);
    if (result) return result;
    if (!studio(ctx)) throw new Error("未找到原视频回执，请核对工作区和镜头编号，不要重复提交");
    return remote("status", args, exec);
  });
  register("naonao_cancel_video", "仅在用户明确要求时停止自托管 naonao 视频任务，不能保证供应商撤单或退费。方舟直连任务请到火山方舟管理。", requestSchema, taskOutput, (args, exec) => remote("cancel", args, exec));
}
