import { createHash } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Context } from "@deepseek-ai/cordis";
import type { ToolRunContext } from "@deepseek-ai/dsh-tools";
import type {} from "@deepseek-ai/dsh-fs";
import type {} from "@deepseek-ai/dsh-working-directory";
import type {} from "@deepseek-ai/dsh-sandbox-policy";
import { realpath, writeAtomic } from "@toonflow/file";
import { imageSize } from "image-size";

const maxImageBytes = 8 * 1024 * 1024;
export const maxVideoBytes = 100 * 1024 * 1024;

export function digest(bytes: Uint8Array | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function workspace(ctx: Context, exec: ToolRunContext) {
  const { signal, agent } = exec;
  signal.throwIfAborted();
  if (exec.host) throw new Error("视频插件仅支持本地 Harness 工作区");
  const policy = ctx.get("sandboxPolicy")?.resolve({ session: agent?.session, parent: exec.parent?.token });
  if (policy?.mode === "read-only" || (!policy && ctx.fs.sandboxMode !== undefined)) throw new Error("当前工作区不允许写入视频");
  const cwd = agent ? await ctx.workingDirectory.ensure(agent, signal) : policy?.workspaceRoot ?? ".";
  const root = await ctx.fs.resolve(cwd, { signal });
  const directory = ctx.fs.processPath(root);
  if (policy && !ctx.fs.contains(await ctx.fs.resolve(policy.workspaceRoot, { signal }), root)) throw new Error("当前目录不在 Harness 工作区内");

  async function image(path: string) {
    if (!/\.(?:png|jpe?g|webp)$/i.test(path) || /[:\\\x00-\x1f]/.test(path) || path.split("/").some(part => !part || part.startsWith("."))) {
      throw new Error("分镜图须为工作区内 PNG、JPEG 或 WebP 的相对路径");
    }
    const source = await ctx.fs.resolve(path, { cwd: directory, signal });
    if (!ctx.fs.contains(root, source) || (await ctx.fs.lstat(path, { cwd: directory }, signal))?.type !== "file") {
      throw new Error("分镜图须为工作区内的普通文件");
    }
    const bytes = await ctx.fs.readBytes(source, signal, maxImageBytes);
    const info = imageSize(bytes);
    if (!["png", "jpg", "webp"].includes(info.type ?? "") || !info.width || !info.height || info.width * info.height > 16000000) {
      throw new Error("分镜图须为 1600 万像素以内的 PNG、JPEG 或 WebP");
    }
    return bytes;
  }

  async function save(name: string, bytes: Uint8Array) {
    signal.throwIfAborted();
    if (!/^naonao[a-f0-9]{32}\.(mp4|mov|webm|ogv)$/.test(name) || !bytes.length || bytes.length > maxVideoBytes) throw new Error("视频文件无效或超过 100 MB");
    const target = await ctx.fs.resolve(name, { cwd: directory, signal });
    const path = join(directory, name);
    if (!ctx.fs.contains(root, target) || ctx.fs.processPath(target) !== path) throw new Error("视频路径已改变");
    const existing = await ctx.fs.lstat(name, { cwd: directory }, signal);
    const sha256 = digest(bytes);
    const saved = { file: target.displayPath, bytes: bytes.length, sha256 };
    if (existing) {
      if (existing.type !== "file" || existing.size !== bytes.length || digest(await ctx.fs.readBytes(target, signal, maxVideoBytes)) !== sha256) {
        throw new Error("同名文件已存在且内容不同，未覆盖。请移走该文件后复查原任务");
      }
      return saved;
    }
    if (typeof ctx.fs.writeBytes === "function") {
      try {
        await ctx.fs.writeBytes(target, bytes, { kind: "createIfAbsent" }, signal, policy);
        return saved;
      } catch (error) {
        const cause = (error as Error)?.cause as (NodeJS.ErrnoException & { dest?: string }) | undefined;
        if (cause?.syscall !== "link" || cause.dest !== path || (cause.code !== "ENOTSUP" && cause.code !== "EOPNOTSUPP")) throw error;
      }
    }
    // ACT: Harness 0.2 只支持文本写入，部分移动硬盘不支持硬链接。两者均仅允许在本地工作区内独占新建。
    if (fileURLToPath(ctx.fs.fileUrl(root)) !== directory || await realpath(directory) !== directory) throw new Error("当前文件服务不支持本地视频写入");
    signal.throwIfAborted();
    await writeAtomic(path, bytes, { exclusive: true, mode: 0o600 });
    return saved;
  }

  return { image, save, directory };
}

export type Workspace = Awaited<ReturnType<typeof workspace>>;
