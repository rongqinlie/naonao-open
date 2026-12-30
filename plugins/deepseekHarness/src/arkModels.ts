export const imageModels = [
  { id: "doubao-seedream-5-0-flash-260915", label: "Seedream 5.0 Flash" },
  { id: "doubao-seedream-5-0-pro-260628", label: "Seedream 5.0 Pro" },
] as const;

export const videoModels = [
  { id: "doubao-seedance-2-0-fast-260128", label: "Seedance 2.0 Fast" },
  { id: "doubao-seedance-2-0-260128", label: "Seedance 2.0" },
] as const;

export const settingsEndpoint = "naonao/arkSettings";
export const arkKeyPattern = /^[!-~]{16,512}$/;
export const setupArk = "请在 Harness 的「设置 → naonao 视频」填写火山方舟 API Key 并选择生图和视频模型。请勿把密钥发到对话中。";

export type ArkSettings = {
  imageId: typeof imageModels[number]["id"];
  videoId: typeof videoModels[number]["id"];
  source: "none" | "environment" | "saved";
  hasEnvironment: boolean;
  revision: string;
};

export type SettingsResponse = { settings: ArkSettings; visible?: string[] };
