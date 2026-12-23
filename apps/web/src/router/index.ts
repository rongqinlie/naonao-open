import { createRouter, createWebHashHistory } from "vue-router";
import { useHelloStore } from "@/stores/hello";
import { checkPlatformLogin, loginVisible } from "@/lib/platformAuth";
import { useWorkspaceStore } from "@/stores/workspace";
import { ElMessage } from "element-plus";
const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    {
      path: "/",
      redirect: "/home",
    },
    {
      path: "/login",
      redirect: { path: "/home", query: { login: "1" } },
    },
    {
      path: "/hello",
      beforeEnter: async () => await useHelloStore().load() ? { path: "/home", replace: true } : true,
      component: () => import("@/pages/hello/index.vue"),
    },
    {
      path: "/home",
      component: () => import("@/pages/home/index.vue"),
    },
    {
      path: "/canvas",
      redirect: "/workspace",
    },
    {
      path: "/workspace",
      component: () => import("@/pages/workspace/index.vue"),
    },
  ],
});

router.beforeEach(async to => {
  if (to.path === "/home") {
    if (to.query.login === "1" && !await checkPlatformLogin()) loginVisible.value = true;
    return true;
  }
  if (!await checkPlatformLogin()) {
    loginVisible.value = true;
    return { path: "/home", replace: true };
  }
  if (to.path !== "/workspace") return true;
  const workspace = useWorkspaceStore();
  const directory = typeof to.query.directory === "string" ? to.query.directory : workspace.project?.directory;
  if (!directory) return { path: "/home", replace: true };
  if (workspace.project?.directory !== directory) {
    try {
      await workspace.openProject(directory);
    } catch (error) {
      ElMessage.error(error instanceof Error ? error.message : "无法恢复项目，请从首页重新打开");
      return { path: "/home", replace: true };
    }
  }
  if (to.query.directory !== directory) return { ...to, query: { ...to.query, directory }, replace: true };
  return true;
});
export default router;
