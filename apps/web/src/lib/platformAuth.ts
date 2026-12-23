import axios from "axios";
import { ref } from "vue";
import { invalidateNodeModels } from "@toonflow/nodes-scaffold/nodeAi";

export const platformAuthenticated = ref(false);
export const loginVisible = ref(false);

export function requirePlatformLogin() {
  if (platformAuthenticated.value) return true;
  loginVisible.value = true;
  return false;
}

function expireLogin(show = true) {
  platformAuthenticated.value = false;
  loginState = undefined;
  invalidateNodeModels("language");
  invalidateNodeModels("media");
  if (show) loginVisible.value = true;
}

window.addEventListener("toonflow:session-expired", () => expireLogin());

axios.interceptors.response.use(undefined, error => {
  if (axios.isAxiosError(error) && error.response?.status === 401) {
    const url = error.config?.url ?? "";
    if (!url.includes("/api/platform/login")) {
      expireLogin(!url.includes("/api/platform/me") || platformAuthenticated.value);
    }
  }
  return Promise.reject(error);
});

export type PlatformUser = {
  id: string;
  name: string;
  role: string;
};

let loginState: Promise<boolean> | undefined;
let currentUserId = "";

function reloadHome() {
  const url = new URL(window.location.href);
  url.hash = "/home";
  window.history.replaceState(null, "", url);
  window.location.reload();
}

export function checkPlatformLogin() {
  loginState ??= axios
    .get<{ code: number; data?: { user?: PlatformUser } }>("/api/platform/me", {
      timeout: 15000,
      validateStatus: status => status === 200 || status === 401,
    })
    .then(({ data }) => {
      platformAuthenticated.value = data.code === 200 && !!data.data?.user?.id;
      if (platformAuthenticated.value) currentUserId = data.data!.user!.id;
      return platformAuthenticated.value;
    })
    .catch(() => {
      loginState = undefined;
      throw new Error("无法确认登录状态，请检查服务和网络连接后重试");
    });
  return loginState;
}

export async function platformLogin(credentials: { password: string }) {
  try {
    const { data } = await axios.post<{ code: number; data?: { user: PlatformUser }; message?: string }>("/api/platform/login", credentials);
    if (data.code !== 200 || !data.data?.user) throw new Error(data.message || "登录失败，请重试");
    const previousId = currentUserId;
    loginState = undefined;
    if (!await checkPlatformLogin()) throw new Error("登录后未收到会话，请检查浏览器的 Cookie 权限及服务的 HTTPS 配置");
    loginVisible.value = false;
    if (previousId && previousId === currentUserId && window.location.hash.split("?")[0] === "#/workspace") {
      // 同一用户在画布中重新登录时保留尚未落盘的编辑，不自动重发生成请求。
      window.dispatchEvent(new Event("toonflow:provider-config-changed"));
      return;
    }
    reloadHome();
  } catch (error) {
    if (error instanceof Error && !axios.isAxiosError(error)) throw error;
    if (axios.isAxiosError<{ message?: string }>(error)) throw new Error(error.response?.data?.message || "登录失败，请重试");
    throw new Error("登录失败，请重试");
  }
}

export async function platformLogout() {
  await axios.post("/api/platform/logout");
  platformAuthenticated.value = false;
  loginState = undefined;
  reloadHome();
}
