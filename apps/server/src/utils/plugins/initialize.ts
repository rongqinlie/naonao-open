import { cp, lstat, mkdir, readFile, readdir, writeAtomic, writeFile } from "@toonflow/file";
import { createHash } from "node:crypto";
import { resolve } from "node:path";

export default async function initializePlugins(targetDirectory: string, sourceDirectory: string, fileFilter?: RegExp | readonly string[], revision?: string) {
  const marker = resolve(targetDirectory, "initialized");
  const initialized = await readFile(marker, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  const syncBundled = revision === undefined && !!fileFilter;
  if (!syncBundled && initialized !== null && (revision === undefined || initialized === revision)) return;

  const entries = await readdir(sourceDirectory, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!entries) return;
  await mkdir(targetDirectory, { recursive: true });
  if ((await lstat(targetDirectory)).isSymbolicLink()) throw new Error("插件目录不能是符号链接");
  const files = entries.filter(file => fileFilter
    ? file.isFile() && (fileFilter instanceof RegExp ? fileFilter.test(file.name) : fileFilter.includes(file.name))
    : file.isDirectory());
  if (!files.length && revision === undefined) return;
  // 独立服务记录随包文件指纹。旧安装缺少指纹时，保留原文件，从本次构建开始比对。
  const prior = syncBundled && initialized?.startsWith("{") ? JSON.parse(initialized) as Record<string, string> : undefined;
  const hashes = { ...prior };
  for (const file of files) {
    const source = resolve(sourceDirectory, file.name);
    const target = resolve(targetDirectory, file.name);
    if (!fileFilter) {
      await cp(source, target, { recursive: true, force: false });
      continue;
    }
    const content = await readFile(source);
    if (!syncBundled) {
      await writeAtomic(target, content);
      continue;
    }
    const hash = createHash("sha256").update(content).digest("hex");
    const previous = prior?.[file.name];
    hashes[file.name] = hash;
    if (previous === hash) continue;
    const existing = await lstat(target).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return null;
    });
    if (!existing) {
      // 不重新安装已卸载的节点或工具。
      if (previous || (initialized !== null && !prior)) continue;
      await writeAtomic(target, content, { exclusive: true });
    } else if (existing.isFile() && previous) {
      const current = createHash("sha256").update(await readFile(target)).digest("hex");
      if (current === previous) await writeAtomic(target, content);
    }
  }
  if (syncBundled) {
    const next = JSON.stringify(hashes);
    if (next !== initialized) await writeAtomic(marker, next);
    return;
  }
  // 同一构建只同步一次；安装器移除标记以支持同版本重装，构建变化支持升级和降级。
  await (revision === undefined ? writeFile(marker, "", { flag: "wx" }) : writeAtomic(marker, revision, { mode: 0o666 })).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "EEXIST") throw error;
  });
}
