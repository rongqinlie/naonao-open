import { lstat, mkdir, readFile, writeAtomic } from "@toonflow/file";
import { dirname, resolve } from "node:path";
import conf from "@/utils/conf";

export type PlatformProject = {
  directory: string;
  name: string;
  lastOpenedAt: number;
};

function validateUserId(userId: string) {
  if (typeof userId !== "string" || !userId || userId === "." || userId === ".." || /[\\/:\x00-\x1f]/.test(userId)) {
    throw Object.assign(new Error("无效的工作区用户标识"), { status: 403 });
  }
}

async function ensureDirectory(path: string) {
  await mkdir(path, { recursive: true });
  if (!(await lstat(path)).isDirectory()) throw Object.assign(new Error("工作区目录不能是符号链接"), { status: 403 });
  return path;
}

export async function ensurePlatformWorkspace(userId: string) {
  validateUserId(userId);
  const root = await ensureDirectory(resolve(dirname(conf.path), "workspaces"));
  return ensureDirectory(resolve(root, userId));
}

async function projectsFile(userId: string) {
  validateUserId(userId);
  const directory = await ensureDirectory(resolve(dirname(conf.path), "projects"));
  return resolve(directory, `${userId}.json`);
}

export async function readProjects(userId: string) {
  async function read(path: string) {
    try {
      if (!(await lstat(path)).isFile()) throw Object.assign(new Error("项目列表必须是普通文件"), { status: 403 });
      return await readFile(path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }
  // ACT: 兼容早期放在工作区目录内的列表文件，读取后下次保存迁移到工作区之外。
  const raw = await read(await projectsFile(userId)) ?? await read(resolve(await ensurePlatformWorkspace(userId), "projects.json"));
  if (raw === null) return [];
  const list = JSON.parse(raw) as unknown;
  if (!Array.isArray(list)) return [];
  return list.filter((item): item is PlatformProject => !!item
    && typeof item.directory === "string"
    && typeof item.name === "string"
    && typeof item.lastOpenedAt === "number");
}

export async function writeProjects(userId: string, projects: PlatformProject[]) {
  await writeAtomic(await projectsFile(userId), JSON.stringify(projects, null, 2));
}
