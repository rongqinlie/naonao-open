import { randomUUID } from "node:crypto";
import type { Context } from "@deepseek-ai/cordis";
import type { HostConnectionHandle } from "@deepseek-ai/dsh-client-connection";
import type { CredentialKey, CredentialRecord } from "@deepseek-ai/dsh-credentials";
import { z } from "zod";
import { arkKeyPattern, imageModels, settingsEndpoint, videoModels, type ArkSettings, type SettingsResponse } from "./arkModels";
import { launchSetting } from "./studio";

const recordKey = "dsh-plugin-naonao-video/ark" as CredentialKey;
export const imageId = z.enum(imageModels.map(model => model.id));
const videoId = z.enum(videoModels.map(model => model.id));
const revision = z.union([z.uuid(), z.literal("")]);
const key = z.string().trim().regex(arkKeyPattern);
const payload = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("load") }),
  z.strictObject({ action: z.literal("check"), key: key.optional() }),
  z.strictObject({ action: z.literal("save"), revision, imageId, videoId, key: key.optional() }),
  z.strictObject({ action: z.literal("clear"), revision }),
]);
const envelope = z.strictObject({
  type: z.literal("client-request"), rpcId: z.string().min(1).max(100),
  method: z.literal(settingsEndpoint), payload: z.unknown(),
});

function readRecord(ctx: Context, record?: CredentialRecord) {
  if (record && record.kind !== "api-key") throw new Error("naonao 凭据格式异常");
  const environment = launchSetting(ctx, "NAONAO_ARK_API_KEY")?.trim();
  const saved = record?.key;
  const settings: ArkSettings = {
    imageId: imageId.parse(record?.env?.NAONAO_ARK_IMAGE_MODEL ?? imageModels[0].id),
    videoId: videoId.parse(record?.env?.NAONAO_ARK_VIDEO_MODEL ?? videoModels[0].id),
    source: saved ? "saved" : environment ? "environment" : "none",
    hasEnvironment: !!environment,
    revision: revision.parse(record?.env?.NAONAO_ARK_REVISION ?? ""),
  };
  return { settings, apiKey: saved || environment };
}

export async function readArk(ctx: Context) {
  try {
    return readRecord(ctx, await ctx.get("credentials")?.readRecord(recordKey));
  } catch {
    throw new Error("无法读取 naonao 视频配置，请检查 Harness 本机凭据存储");
  }
}

type ListModels = (apiKey: string, signal: AbortSignal) => Promise<Set<string>>;

type Change = Extract<z.infer<typeof payload>, { action: "save" | "clear" }>;

async function saveSelection(ctx: Context, change: Change, signal: AbortSignal) {
  const credentials = ctx.get("credentials");
  if (!credentials) throw new Error("当前 Harness 没有启用本机凭据存储");
  const nextRevision = randomUUID();
  const stored = await credentials.modifyRecord(recordKey, async current => {
    // 验证方舟连接期间，其他窗口可能已经保存了新配置。
    signal.throwIfAborted();
    if (readRecord(ctx, current).settings.revision !== change.revision) return;
    const nextKey = change.action === "clear" ? undefined : change.key ?? (current?.kind === "api-key" ? current.key : undefined);
    return {
      kind: "api-key",
      ...(nextKey ? { key: nextKey } : {}),
      env: {
        NAONAO_ARK_REVISION: nextRevision,
        NAONAO_ARK_IMAGE_MODEL: change.action === "clear" ? imageModels[0].id : change.imageId,
        NAONAO_ARK_VIDEO_MODEL: change.action === "clear" ? videoModels[0].id : change.videoId,
      },
    };
  });
  const updated = readRecord(ctx, stored).settings;
  if (updated.revision === nextRevision) return updated;
}

function connectionMessage(error: unknown) {
  const code = error instanceof Error && "status" in error ? error.status : undefined;
  if (code === 401) return "方舟未接受此 API Key，请检查是否复制完整或已失效。";
  if (code === 403) return "方舟拒绝访问，请核对密钥的资源项目、权限和 IP 限制。";
  if (code === 429) return "方舟请求过于频繁，请稍后重试。";
  return "无法获取方舟模型列表，请检查网络后重试。原配置未更改。";
}

async function handleSettings(ctx: Context, request: Request, listModels: ListModels) {
  if (request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") {
    return new Response(null, { status: 415 });
  }
  const message = envelope.safeParse(await request.json().catch(() => null));
  if (!message.success) return new Response(null, { status: 400 });
  const reply = { type: "server-response", rpcId: message.data.rpcId };
  const success = (value: SettingsResponse) => Response.json({ ...reply, result: { ok: true, value } });
  const failure = (message: string) => Response.json({
    ...reply, result: { ok: false, error: { code: "naonao/config", message, details: {} } },
  });
  const input = payload.safeParse(message.data.payload);
  if (!input.success) return failure("请检查 API Key 格式和模型选项，密钥中不能有空格或换行。");
  const args = input.data;
  const stale = "配置已在其他窗口更新，请重新打开此页再修改。";
  try {
    const { settings, apiKey } = await readArk(ctx);
    if (args.action === "load") return success({ settings });
    if ("revision" in args && args.revision !== settings.revision) return failure(stale);
    if (args.action !== "check" && !ctx.get("credentials")) return failure("当前 Harness 没有启用本机凭据存储。");

    let visible: string[] | undefined;
    if (args.action !== "clear") {
      const candidate = args.key ?? apiKey;
      if (!candidate || !arkKeyPattern.test(candidate)) return failure("请先填写有效的火山方舟 API Key。");
      let catalog: Set<string>;
      try {
        catalog = await listModels(candidate, request.signal);
      } catch (error) {
        return failure(connectionMessage(error));
      }
      visible = [...imageModels, ...videoModels].map(model => model.id).filter(id => catalog.has(id));
      if (args.action === "check") return success({ settings, visible });
      if (!catalog.has(args.imageId) || !catalog.has(args.videoId)) {
        return failure("所选模型在当前方舟账号中不可见。请检测连接，选择可见的模型并核对开通状态。");
      }
    }
    const updated = await saveSelection(ctx, args, request.signal);
    return updated ? success({ settings: updated, visible }) : failure(stale);
  } catch {
    return failure("无法读写 Harness 凭据，请重新打开此页检查保存状态。");
  }
}

export function registerSettings(ctx: Context, listModels: ListModels) {
  // Harness 仅向认证通过的所有者开放精确路由，桌面版复用宿主 IPC，无需监听本机端口。
  ctx.inject(["connection"], host => {
    const connection: HostConnectionHandle = host.connection;
    connection.fetch.register({
      path: "/api/" + settingsEndpoint, methods: ["POST"], requestBody: "buffered",
      fetch: request => handleSettings(host, request, listModels),
    });
  });
}
