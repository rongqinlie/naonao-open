import { Router } from "express";
import type { Request } from "express";
import u from "@/utils";
import { success } from "@/lib/responseFormat";
import { readProjects } from "@/utils/platform/projects";
import type { PlatformSession } from "@/utils/platform/session";

const router = Router();

export default router.get("/", async (req, res) => {
  const session = (req as Request & { platform?: PlatformSession }).platform!;
  const projects = await readProjects(session.userId);
  const visible = [];
  for (const project of projects) {
    try {
      const directory = await u.workspace.resolveWorkspace(req, project.directory);
      visible.push({ ...project, directory });
    } catch (cause) {
      const status = (cause as { status?: number }).status;
      // 工作区内被移动的项目仍可从首页重新绑定目录。
      if (status === 404) visible.push(project);
      else if (status !== 400 && status !== 403) throw cause;
    }
  }
  res.set("Cache-Control", "no-store").json(success(visible));
});
