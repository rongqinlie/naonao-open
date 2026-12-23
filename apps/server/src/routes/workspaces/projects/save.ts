import { Router } from "express";
import u from "@/utils";
import type { Request } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import { writeProjects } from "@/utils/platform/projects";
import type { PlatformSession } from "@/utils/platform/session";

const router = Router();
const projectSchema = z.object({
  directory: z.string().min(1).max(4096),
  name: z.string().min(1).max(200),
  lastOpenedAt: z.number().int().nonnegative(),
});

export default router.put("/", validateFields({ projects: z.array(projectSchema).max(500) }), async (req, res) => {
  const session = (req as Request & { platform?: PlatformSession }).platform!;
  const projects = [];
  for (const item of req.body.projects) {
    const { directory, name, lastOpenedAt } = projectSchema.parse(item);
    try {
      projects.push({ directory: await u.workspace.resolveWorkspace(req, directory), name, lastOpenedAt });
    } catch (cause) {
      // 目录被移走时保留原有记录，仍由打开和列出项目时的工作区校验决定可用性。
      if ((cause as { status?: number }).status !== 404) throw cause;
      projects.push({ directory, name, lastOpenedAt });
    }
  }
  await writeProjects(session.userId, projects);
  res.json(success(null, "项目列表已保存"));
});
