import { createHash } from "node:crypto";
import { join } from "node:path";
import { lstat, mkdir, readFile, realpath } from "@toonflow/file";
import { z } from "zod";
import { ensurePlatformWorkspace } from "@/utils/platform/projects";
import { resolveWorkspacePath, writeWorkspaceFile } from "@/utils/workspace/files";
import { listMediaModels } from "./generation";
import { detectMimeType } from "./priceReference";
import { videoGenerationSchema } from "./schemas";
import * as tasks from "./tasks";

const project = "deepseekHarness";
const frameModes = ["text", "singleImage", "startEndRequired", "endFrameOptional", "startFrameOptional"] as const;
const imageLimit = 8 * 1024 * 1024;
const imageExtensions = new Map([["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"]]);
const videoExtensions = new Map([["video/mp4", "mp4"], ["video/webm", "webm"], ["video/quicktime", "mov"], ["video/ogg", "ogv"]]);

export const taskFields = { taskId: z.uuid().lowercase() };
export const generationFields = {
  ...taskFields,
  providerId: videoGenerationSchema.shape.providerId,
  modelId: z.string().trim().min(1).max(200),
  prompt: z.string().trim().min(1).max(12000),
  mode: z.enum([...frameModes, "reference"]),
  duration: z.int().min(1).max(60),
  resolution: videoGenerationSchema.shape.resolution,
  ratio: z.enum(["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"]),
  generateAudio: z.boolean().optional(),
  images: z.array(z.string().min(4).max(Math.ceil(imageLimit / 3) * 4)).max(4),
};
const submission = z.strictObject(generationFields);
type Submission = z.infer<typeof submission>;

function reject(message: string, status = 400): never {
  throw Object.assign(new Error(message), { status });
}

function sha256(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function workspace() {
  const root = await realpath(await ensurePlatformWorkspace("local"));
  const path = join(root, project);
  await mkdir(path, { recursive: true });
  if (!(await lstat(path)).isDirectory() || await realpath(path) !== path) reject("视频工作区无效", 403);
  return path;
}

function owner(taskId: string) {
  return { nodeId: taskId, canvasPath: "video" + taskId.replaceAll("-", "") + ".json" };
}

function referenceLimit(mode: unknown) {
  if (!Array.isArray(mode) || !mode.every(item => typeof item === "string")) return 0;
  const item = mode.find(value => /^imageReference:[1-9]\d{0,2}$/.test(value));
  return item ? Math.min(4, Number(item.split(":")[1])) : 0;
}

async function videoModels() {
  return (await listMediaModels()).filter(model => model.type === "video").map(model => {
    const modes: unknown[] = Array.isArray(model.mode) ? model.mode : [];
    const maxImages = Math.max(0, ...modes.map(referenceLimit));
    const frames = frameModes.filter(mode => modes.includes(mode));
    const options = (model.durationResolutionMap ?? []).map(item => ({
      duration: item.duration.filter(value => Number.isInteger(value) && value > 0 && value <= 60), resolution: item.resolution,
    })).filter(item => item.duration.length);
    if (model.durationResolutionMap?.length && !options.length) return;
    return {
      providerId: model.providerId, modelId: model.modelId, label: model.label, audio: model.audio,
      modes: maxImages ? [...frames, "reference"] : frames,
      maxImages: Math.max(maxImages, ...frames.map(mode => mode === "text" ? 0 : mode === "singleImage" ? 1 : 2)),
      options, rawModes: modes,
    };
  }).filter(model => model !== undefined).filter(model => model.modes.length);
}

export async function models() {
  return (await videoModels()).map(({ rawModes, ...item }) => item);
}

async function validateModel(input: Submission) {
  const model = (await videoModels()).find(item => item.providerId === input.providerId && item.modelId === input.modelId);
  if (!model) reject("视频模型未配置", 404);
  const { duration, resolution, mode, images } = input;
  if (!model.modes.includes(mode)) reject("视频模型不支持当前模式");
  if (model.options.length && !model.options.some(item => item.duration.includes(duration) &&
    (item.resolution.length ? !!resolution && item.resolution.includes(resolution) : !resolution))) reject("时长和分辨率组合无效");
  if (input.generateAudio !== undefined && model.audio !== "optional" && input.generateAudio !== (model.audio === true)) reject("音频设置无效");
  if (mode === "reference") {
    const supported = model.rawModes.find(value => images.length > 0 && referenceLimit(value) >= images.length);
    if (!supported) reject("参考图数量无效");
    return supported;
  }
  const counts = { text: [0], singleImage: [1], startEndRequired: [2], endFrameOptional: [1, 2], startFrameOptional: [1, 2] };
  if (!counts[mode].includes(images.length)) reject("首尾帧数量无效");
  return mode;
}

async function publish(cwd: string, file: string, bytes: Buffer) {
  const { path } = await resolveWorkspacePath(cwd, file);
  try { await writeWorkspaceFile(path, bytes, true); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    const info = await lstat(path);
    if (!info.isFile() || info.size !== bytes.length || !bytes.equals(await readFile(path))) reject("画布或素材已经变化，禁止覆盖", 409);
  }
}

async function prepareImage(encoded: string) {
  const bytes = Buffer.from(encoded, "base64");
  const mimeType = detectMimeType(bytes, "");
  const ext = imageExtensions.get(mimeType);
  if (!ext || bytes.length > imageLimit || bytes.toString("base64") !== encoded) reject("分镜图格式或大小无效");
  const metadata = await new Bun.Image(bytes).metadata().catch(() => reject("分镜图无法解码"));
  if (!metadata.width || !metadata.height || metadata.width * metadata.height > 16000000) reject("参考图像素数过大");
  return { bytes, file: { path: "frame" + sha256(bytes) + "." + ext, mimeType } };
}

function describe(taskId: string, task: Awaited<ReturnType<typeof tasks.status>>[number]) {
  const file = task.result?.data?.[0];
  return {
    taskId, state: task.state, resumable: task.resumable, canvas: project + "/" + owner(taskId).canvasPath,
    extension: file && videoExtensions.get(file.mimeType),
  };
}

export async function generate(body: unknown) {
  const input = submission.parse(body);
  const { taskId, images, mode, ...options } = input;
  const selected = await validateModel(input);
  const markers = [...options.prompt.matchAll(/\{\{ref (\d+)\}\}/g)];
  if (markers.some(([, number]) => !/^[1-4]$/.test(number) || Number(number) > images.length)) reject("提示词引用与分镜图不对应");
  const frames = await Promise.all(images.map(prepareImage));
  const references = frames.map(frame => frame.file);
  const lastOnly = mode === "startFrameOptional" && frames.length === 1;
  const useImages = mode === "reference" || mode === "singleImage";
  const request = videoGenerationSchema.parse({
    ...options, mode: selected, outputDirectory: "assets/" + taskId,
    referenceOrder: markers.length ? references.map((_, index) => useImages
      ? { type: "image", index }
      : { type: index === 0 && !lastOnly ? "firstFrame" : "lastFrame" }) : undefined,
    ...(useImages ? { images: references } : {
      firstFrame: lastOnly ? undefined : references[0], lastFrame: references[lastOnly ? 0 : 1],
    }),
  });

  const cwd = await workspace();
  const { nodeId, canvasPath } = owner(taskId);
  const nodes = references.map((file, index) => ({
    id: taskId + "Frame" + index, type: "remote-imageNode", position: { x: 80, y: 210 + index * 680 },
    data: { label: "分镜图 " + (index + 1), outputs: { image: { dataType: "IMAGE", value: { url: file.path, mimeType: file.mimeType } } } },
  }));
  const edges = nodes.map(node => ({
    id: node.id + "Edge", source: node.id, target: nodeId, sourceHandle: "image", targetHandle: "in",
  }));
  const { providerId, modelId, ...settings } = options;
  const clip = {
    id: nodeId, type: "remote-videoGenerationNode", position: { x: nodes.length ? 820 : 80, y: 210 },
    data: {
      label: "Harness 视频", ...settings, model: JSON.stringify([providerId, modelId]), mode: JSON.stringify(selected),
      mediaTask: { taskId, directory: cwd, canvasPath, nodeId, mediaType: "video", providerId, modelId, state: "running" },
    },
  };
  // 只在首次接单时落盘，重试直接使用原任务，保留画布回填和用户后续编辑。
  const task = await tasks.start(cwd, taskId, "video", request, { nodeId, canvasPath }, async () => {
    for (const frame of frames) await publish(cwd, frame.file.path, frame.bytes);
    const canvas = { toonflowCanvas: true, nodes: [...nodes, clip], edges, viewport: { x: 0, y: 0, zoom: 0.75 } };
    await publish(cwd, canvasPath, Buffer.from(JSON.stringify(canvas)));
  });
  return describe(taskId, task);
}

export async function status(taskId: string, resume = false, cancel = false) {
  const cwd = await workspace();
  if (cancel) await tasks.cancel(cwd, [taskId], owner(taskId));
  const [task] = await tasks.status(cwd, [taskId], resume, owner(taskId));
  return describe(taskId, task);
}

export async function video(taskId: string) {
  const cwd = await workspace();
  const file = await tasks.resultFile(cwd, taskId, owner(taskId));
  if (file?.mediaType !== "video") reject("视频尚未就绪", 409);
  const extension = videoExtensions.get(file.mimeType);
  if (!extension || file.path !== "assets/" + taskId + "/video" + taskId.replaceAll("-", "") + "0." + extension) reject("视频路径无效", 403);
  const { path } = await resolveWorkspacePath(cwd, file.path);
  const info = await lstat(path);
  if (!info.isFile() || !info.size || info.size > 100 * 1024 * 1024) reject("视频文件无效", 409);
  const bytes = await readFile(path);
  if (detectMimeType(bytes, "video/unknown") !== file.mimeType || sha256(bytes) !== file.hash) reject("视频内容与原任务不符", 409);
  return { bytes, mimeType: file.mimeType, hash: file.hash };
}
