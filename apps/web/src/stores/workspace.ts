import { defineStore } from "pinia";
import { ref } from "vue";
import axios from "axios";
import { ElMessage } from "element-plus";
import { platformAuthenticated } from "@/lib/platformAuth";
import type { AgentAttachment } from "@/components/agent/types";

export type Project = {
  directory: string;
  name: string;
  lastOpenedAt: number;
};

export const useWorkspaceStore = defineStore("workspace", () => {
  const project = ref<Project | null>(null);
  const projectList = ref<Project[]>([]);
  const projectLoading = ref(false);
  const projectLoadingDrawn = ref(false);
  const projectLoadingVisible = ref(false);
  const pendingAgentMessage = ref<{ directory: string; prompt: string; attachments?: AgentAttachment[]; model: string; reasoningEffort: string } | null>(null);
  let loading: Promise<void> | undefined;
  let saveQueue = Promise.resolve();

  function loadProjects() {
    loading ??= axios.get<{ code: number; data?: Project[] }>("/api/workspaces/projects")
      .then(({ data }) => {
        if (data.code !== 200 || !Array.isArray(data.data)) throw new Error("读取项目列表失败");
        projectList.value = data.data;
      })
      .finally(() => { loading = undefined; });
    return loading;
  }

  function saveProjects(update: (current: Project[]) => Project[], signal?: AbortSignal) {
    const saving = saveQueue.then(async () => {
      await loadProjects();
      signal?.throwIfAborted();
      const projects = update(projectList.value);
      const { data } = await axios.put("/api/workspaces/projects/save", { projects });
      if (data.code !== 200) throw new Error(data.message || "项目列表保存失败");
      projectList.value = projects;
      if (project.value) project.value = projects.find(item => item.directory === project.value?.directory) ?? null;
    });
    saveQueue = saving.catch(() => {});
    return saving;
  }

  async function addProject(path: string, name?: string, signal?: AbortSignal, previousDirectory = path) {
    const { data } = await axios.get<{ code: number; data?: { directory: string }; message?: string }>("/api/workspaces/check", {
      params: { directory: path }, headers: { "x-toonflow-workspace": "1" }, signal,
    });
    signal?.throwIfAborted();
    if (data.code !== 200 || !data.data?.directory) throw new Error(data.message || "工作目录校验失败");
    const checkedDirectory = data.data.directory;
    await saveProjects(current => {
      const existing = current.find(item => item.directory === previousDirectory) ?? current.find(item => item.directory === checkedDirectory);
      const projectName = name?.trim() || existing?.name || checkedDirectory.split(/[\\/]/).filter(Boolean).at(-1) || checkedDirectory;
      return [
        { directory: checkedDirectory, name: projectName, lastOpenedAt: Date.now() },
        ...current.filter(item => item.directory !== previousDirectory && item.directory !== checkedDirectory),
      ];
    }, signal);
    return projectList.value[0];
  }

  async function openProject(path: string, previousDirectory = path, signal?: AbortSignal) {
    project.value = await addProject(path, undefined, signal, previousDirectory);
    pendingAgentMessage.value = null;
  }

  function renameProject(path: string, name: string) {
    if (!name.trim()) return;
    return saveProjects(current => current.map(item => item.directory === path ? { ...item, name: name.trim() } : item))
      .catch(() => { ElMessage.error("重命名失败，项目列表未保存"); });
  }

  function removeProject(path: string) {
    return saveProjects(current => current.filter(item => item.directory !== path))
      .catch(() => { ElMessage.error("移除失败，项目列表未保存"); });
  }

  if (platformAuthenticated.value) void loadProjects().catch(() => { ElMessage.error("读取项目列表失败，请刷新页面重试"); });

  return { project, projectList, projectLoading, projectLoadingDrawn, projectLoadingVisible, pendingAgentMessage, addProject, openProject, renameProject, removeProject, loadProjects };
});
