import { readFile } from "@toonflow/file";
import { dependencies } from "./package.json";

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
