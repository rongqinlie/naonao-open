import type { Edge, Node, XYPosition } from "@vue-flow/core";
import type { NodeMediaModel } from "@toonflow/nodes-scaffold/nodeAi";

export type ScriptShot = { scene: string; text: string; duration: number; frame: string; motion: string };
export type ScriptBoard = { title: string; profiles: string; shots: ScriptShot[] };

const sceneHeading = /^(?:场景\s*[一二三四五六七八九十百零〇两\d]+|第\s*[一二三四五六七八九十百零〇两\d]+\s*[场幕]|场次\s*\d+|\d+[-－]\d+|(?:INT|EXT)\.)/i;
const profilesHeading = /^(?:人物档案|角色档案|人物小传|角色小传|人物设定|角色设定|人物介绍)(?:\s|[|｜:：]|$)/;
const speaker = /^([^【（(：:\n]{1,18}(?:[（(][^）)\n]{1,28}[）)])?[：:])\s*(.+)$/u;

// ACT: 本地估时只用于可编辑初稿。对白按每秒约四字，动作按每秒约八字，长句优先在停顿处拆开。
function splitLine(line: string) {
  const dialogue = line.match(speaker);
  const prefix = dialogue?.[1] ?? "";
  const body = dialogue?.[2] ?? line;
  const speed = dialogue && !/^[（(].+[）)]$/u.test(body) ? 4 : 8;
  const limit = Math.floor(speed * 14.5);
  const units = Array.from(body);
  const parts: { text: string; seconds: number }[] = [];
  for (let start = 0; start < units.length;) {
    let end = Math.min(start + limit, units.length);
    if (end < units.length) {
      const chunk = units.slice(start, end);
      const sentence = chunk.findLastIndex(char => /[。！？；.!?]/.test(char));
      const pause = sentence >= limit / 2 ? sentence : chunk.findLastIndex(char => /[，、,\s]/.test(char));
      if (pause >= limit / 2) end = start + pause + 1;
    }
    const text = units.slice(start, end).join("");
    const length = Array.from(text.replace(/^【[^】]+】/, "").replace(/\s/g, "")).length;
    parts.push({ text: prefix + text, seconds: Math.max(1, length / speed + 0.5) });
    start = end;
  }
  return parts;
}

export function splitScript(source: string): ScriptBoard {
  if (source.length > 100000) throw new Error("单次导入请控制在 10 万字内，长剧本可按集拆分");
  const lines = source.split(/\r\n?|\n|\u2028|\u2029/).map(line => line.trim().replace(/^\\(?=#)/, "")).filter(Boolean);
  const first = lines[0] ?? "";
  const headingText = first.replace(/^#\s+/, "");
  const title = headingText !== first && !sceneHeading.test(headingText) && !profilesHeading.test(headingText) ? lines.shift()!.replace(/^#\s+/, "") : "";
  const shots: ScriptShot[] = [];
  let scene = "";
  const profiles: string[] = [];
  let readingProfiles = false;
  let seconds = 0;
  let parts: string[] = [];
  function finish() {
    if (parts.length) shots.push({ scene, text: parts.join("\n"), duration: Math.max(4, Math.ceil(seconds)), frame: "", motion: "" });
    parts = [];
    seconds = 0;
  }
  for (const line of lines) {
    const heading = line.replace(/^#{1,6}\s*/, "").replace(/^\*\*(.+)\*\*$/, "$1");
    if (sceneHeading.test(heading)) {
      finish();
      readingProfiles = false;
      scene = heading;
      continue;
    }
    if (profilesHeading.test(heading)) {
      finish();
      readingProfiles = true;
    }
    if (readingProfiles) {
      profiles.push(line);
      continue;
    }
    for (const part of splitLine(line)) {
      if (seconds + part.seconds > 15 || (seconds >= 8 && /^【(?:画面|镜头|环境)】/.test(part.text))) finish();
      parts.push(part.text);
      seconds += part.seconds;
    }
  }
  finish();
  if (!shots.length) throw new Error("没有找到可拍摄的正文，请补充场景内容或对白。");
  return { title, profiles: profiles.join("\n"), shots };
}

export function applyShotDesign(shots: ScriptShot[], reply: string) {
  const raw = reply.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, "");
  let designs: unknown;
  try { designs = JSON.parse(raw); }
  catch { throw new Error("模型返回的分镜格式有误，已保留原稿。"); }
  if (!Array.isArray(designs) || designs.length !== shots.length) throw new Error("返回的镜头数量与原稿不一致，已保留原稿。");
  return shots.map((shot, index) => {
    const design = designs[index];
    if (design?.number !== index + 1 || ![design.frame, design.motion].every(value =>
      typeof value === "string" && value.trim() && value.length <= 3000 && !/\{\{ref \d+\}\}/.test(value))) {
      throw new Error("第 " + (index + 1) + " 镜的设计不完整或顺序有误，已保留原稿。");
    }
    return { ...shot, frame: design.frame.trim(), motion: design.motion.trim() };
  });
}

export function modelKey(model: Pick<NodeMediaModel, "providerId" | "modelId">) {
  return JSON.stringify([model.providerId, model.modelId]);
}

export function createSequenceNodes(sources: string[], position: XYPosition) {
  if (!sources.length || sources.length > 60 || new Set(sources).size !== sources.length) {
    throw new Error("请选择 1 至 60 个不同的视频节点进行编排。");
  }
  const result = crypto.randomUUID();
  const nodes: Node[] = [{ id: result, type: "remote-videoNode", position, data: { label: "成片编排" } }];
  const edges: Edge[] = sources.map(source => ({
    id: crypto.randomUUID(), source, sourceHandle: "video", target: result, targetHandle: "in",
  }));
  return { nodes, edges, result };
}

export function createScriptNodes(board: ScriptBoard, options: {
  source: string; style: string; ratio: string; image?: NodeMediaModel; video?: NodeMediaModel;
  origin: XYPosition; references: { source: string; sourceHandle: string }[];
}) {
  const { source, style, ratio, image, video, origin, references } = options;
  if (!source.trim() || !board.shots.length || board.shots.length > 60) throw new Error("每次可创建 1 至 60 镜，长剧本请分段制作。");
  if (image?.imageRatios?.length && !image.imageRatios.includes(ratio)) throw new Error("图片模型不支持该画幅，请调整画幅或更换模型。");
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  function add(type: string, x: number, y: number, label: string, data: Record<string, unknown> = {}) {
    const id = crypto.randomUUID();
    nodes.push({ id, type: "remote-" + type, position: { x: origin.x + x, y: origin.y + y }, data: { label, ...data } });
    return id;
  }
  function connect(source: string, sourceHandle: string, target: string) {
    edges.push({ id: crypto.randomUUID(), source, sourceHandle, target, targetHandle: "in" });
  }
  const title = board.title || "短剧";
  const script = add("textNode", 0, 0, "剧本 · " + title, { textSnapshot: source });
  const settings = [style.trim(), board.profiles.trim()].filter(Boolean).join("\n\n");
  const design = settings ? add("textNode", 0, 520, "角色与美术设定", { textSnapshot: settings }) : undefined;
  const result = add("videoNode", 2240, Math.min(3, board.shots.length - 1) * 260, "成片 · " + title);
  for (const [index, shot] of board.shots.entries()) {
    if (!shot.text.trim() || !Number.isInteger(shot.duration) || shot.duration < 1 || shot.duration > 60) {
      throw new Error("请核对第 " + (index + 1) + " 镜的正文和时长。");
    }
    if (video?.durationResolutionMap?.length && !video.durationResolutionMap.some(item => item.duration.includes(shot.duration))) {
      throw new Error("视频模型不支持第 " + (index + 1) + " 镜的 " + shot.duration + " 秒，请调整时长。");
    }
    const number = String(index + 1).padStart(2, "0");
    const y = index * 520;
    const text = add("textNode", 520, y, "分镜 " + number, { textSnapshot: [shot.scene.trim(), shot.text.trim()].filter(Boolean).join("\n") });
    const still = add("imageGenerationNode", 1040, y, "画面 " + number, {
      prompt: ["绘制本镜开始时的一幅电影画面。以分镜为准，只呈现在场人物，沿用角色设定、服装、光线和场景空间。不要拼图、文字、水印或字幕。", shot.frame.trim()].filter(Boolean).join("\n"),
      ratio, model: image ? modelKey(image) : "", requireModelSelection: !image,
    });
    const clip = add("videoGenerationNode", 1640, y, "镜头 " + number + (shot.scene ? " · " + shot.scene : ""), {
      prompt: ["以分镜图为视觉参考，按原文顺序呈现动作和对白。保持人物、服装和空间连续，只有发言者做对应口型，保留环境声与音效，不生成字幕。", shot.motion.trim()].filter(Boolean).join("\n"),
      ratio, duration: shot.duration, model: video ? modelKey(video) : "", requireModelSelection: !video,
    });
    connect(script, "text", text);
    connect(text, "text", still);
    if (design) connect(design, "text", still);
    for (const ref of references) connect(ref.source, ref.sourceHandle, still);
    connect(still, "image", clip);
    connect(text, "text", clip);
    connect(clip, "video", result);
  }
  return { nodes, edges, result };
}
