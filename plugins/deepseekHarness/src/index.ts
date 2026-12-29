import { randomUUID } from "node:crypto";
import { Worker } from "node:worker_threads";
import type { Context } from "@deepseek-ai/cordis";
import type { JsonSchemaNode, ToolRunContext } from "@deepseek-ai/dsh-tools";
import { z } from "zod";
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
const modelsOutput = z.strictObject({ local: z.boolean(), connected: z.boolean(), models: z.array(modelSchema) });
const taskOutput = taskSchema.extend({ ...requestSchema.shape, ...saved.partial().shape });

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
  function register<T extends z.ZodObject>(name: string, description: string, schema: T, output: z.ZodObject,
    execute: (args: z.output<T>, exec: ToolRunContext) => Promise<object>) {
    ctx.tools.register({
      name, description, parameters: toolSchema(schema), timeoutMs: 240000,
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

  register("naonao_video_models", "列出自托管 naonao 已配置的视频模型、生成模式和时长与分辨率组合。调用视频模型前先查询。local 表示本机分镜渲染可用。", z.strictObject({}), modelsOutput, async (_, exec) => {
    const client = studio(ctx);
    return { local: true, connected: !!client, models: client ? await client.models(exec.signal) : [] };
  });

  ctx.on("tools/pre-execute", async (exec, next) => {
    const decision = await next();
    if (decision.kind !== "allow") return decision;
    if (exec.name === "naonao_generate_video") {
      const parsed = submitSchema.safeParse(exec.arguments);
      if (!parsed.success || !studio(ctx)) return decision;
      const { providerId, modelId, images, duration, requestId } = parsed.data;
      return { kind: "ask", reason: "提交镜头 " + requestId + " 到 " + providerId + " / " + modelId + "，发送提示词与 " + (images?.length ?? 0) + " 张图，时长 " + duration + " 秒。供应商可能收费。" };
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
    return client.task(action, args, await workspace(ctx, exec), exec.signal);
  }

  register("naonao_generate_video", "按 naonao_video_models 返回的能力提交文生视频、图生视频或首尾帧任务。会向供应商发送提示词和参考图并可能计费。提交后使用原 requestId 查询，断线或超时禁止自动换号重提。", submitSchema, taskOutput, (args, exec) => remote("generate", args, exec));
  register("naonao_video_status", "在原工作区查视频任务并取回成片。running 时继续查询，succeeded 后向用户提供 file 与画布路径。中断时仅在 resumable 为真且用户同意后用 resume 恢复。", statusSchema, taskOutput, (args, exec) => remote("status", args, exec));
  register("naonao_cancel_video", "仅在用户明确要求时停止指定 naonao 视频任务，不能保证供应商撤单或退费。", requestSchema, taskOutput, (args, exec) => remote("cancel", args, exec));
}
