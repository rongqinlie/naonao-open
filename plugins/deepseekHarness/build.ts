import { readFile } from "@toonflow/file";
import { dependencies, name } from "./package.json";

const license = await readFile(new URL("../../LICENSE", import.meta.url), "utf8");
const result = await Bun.build({
  entrypoints: ["src/index.ts", "src/renderer.ts"],
  target: "node",
  outdir: "dist",
  banner: "/*\n" + license.trim() + "\n*/",
  // 内联工作区文件包，排除仅在 Android 和鸿蒙上使用的 Bun 原生接口。
  external: [...Object.keys(dependencies), "*renameExclusive.ts"],
});
if (!result.success) throw new AggregateError(result.logs, "无法构建视频插件");

// 按 Harness 的客户端模块约定注册延迟加载的工厂，React 与样式生命周期由宿主统一管理。
const css = await readFile(new URL("./src/settings.css", import.meta.url), "utf8");
const client = await Bun.build({
  entrypoints: ["src/client.tsx"],
  target: "browser",
  format: "cjs",
  outdir: "dist",
  external: ["react", "react/jsx-runtime", "@deepseek-ai/dsh-client-ui-primitives"],
  jsx: { runtime: "automatic", development: false },
  banner: `window.__ModuleLoader__.load({id:${JSON.stringify(name)},factory:require=>{const module={exports:{}};const exports=module.exports;`,
  footer: `return module.exports},meta:()=>({stylesheets:{"src/settings.css":{text:()=>${JSON.stringify(css)}}}})});`,
});
if (!client.success) throw new AggregateError(client.logs, "无法构建视频模型设置页");
