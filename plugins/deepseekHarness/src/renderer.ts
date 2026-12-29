import { parentPort, workerData } from "node:worker_threads";
import { readFile } from "@toonflow/file";
import CanvasKitInit, { type EmulatedCanvas2D } from "canvaskit-wasm";
import { createH264MP4Encoder } from "h264-mp4-encoder";

export type RenderInput = {
  width: number;
  height: number;
  scenes: { title: string; caption?: string; seconds: number; image?: Uint8Array }[];
};

const frameRate = 24;
const ease = (t: number) => t * t * (3 - 2 * t);

async function loadFonts(kit: Awaited<ReturnType<typeof CanvasKitInit>>, canvas: EmulatedCanvas2D, scenes: RenderInput["scenes"]) {
  const missing = new Set(Array.from(scenes.map(scene => scene.title + (scene.caption ?? "")).join("").replace(/\n/g, "")));
  const families = new Map<string, string>();
  for (const [index, subset] of ["latin", "chinese-simplified", "extra", "latin-ext", "vietnamese", "cyrillic"].entries()) {
    if (!missing.size) break;
    const path = "@fontsource-variable/noto-sans-sc/files/noto-sans-sc-" + subset + "-wght-normal.woff2";
    const bytes = await readFile(new URL(import.meta.resolve(path)));
    const face = kit.Typeface.MakeFreeTypeFaceFromData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    if (!face) throw new Error("无法载入字幕字体");
    const family = "noto" + index;
    try {
      const letters = [...missing];
      const ids = face.getGlyphIDs(letters.join(""));
      for (const [i, character] of letters.entries()) {
        if (!ids[i]) continue;
        families.set(character, family);
        missing.delete(character);
      }
      if (letters.length !== missing.size) canvas.loadFont(bytes, { family });
    } finally { face.delete(); }
  }
  if (missing.size) throw new Error("字幕中有字体不支持的字符，请改用常用汉字或拉丁字母");
  return families;
}

function layout(ctx: CanvasRenderingContext2D, families: Map<string, string>, text: string, size: number, maxWidth: number) {
  const rows: { width: number; glyphs: { font: string; character: string; x: number }[] }[] = [];
  for (const paragraph of text.split("\n")) {
    let row: typeof rows[number] = { width: 0, glyphs: [] };
    for (const character of paragraph.trim()) {
      const font = size + "px " + families.get(character);
      ctx.font = font;
      const width = ctx.measureText(character).width;
      if (row.width + width > maxWidth) {
        rows.push(row);
        row = { width: 0, glyphs: [] };
      }
      if (!row.width && character === " ") continue;
      row.glyphs.push({ font, character, x: row.width });
      row.width += width;
    }
    if (row.width) rows.push(row);
  }
  return {
    height: rows.length * size * 1.35,
    draw(x: number, y: number, color: string) {
      ctx.fillStyle = color;
      ctx.strokeStyle = color;
      ctx.lineWidth = size * 0.023;
      ctx.lineJoin = "round";
      for (const row of rows) {
        for (const glyph of row.glyphs) {
          ctx.font = glyph.font;
          const left = Math.round(x + glyph.x - row.width / 2);
          ctx.strokeText(glyph.character, left, Math.round(y + size));
          ctx.fillText(glyph.character, left, Math.round(y + size));
        }
        y += size * 1.35;
      }
    },
  };
}

function background(ctx: CanvasRenderingContext2D, width: number, height: number, scene: number) {
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  const palette = scene % 2 ? ["#100F30", "#513D75", "#E47B79", "#F9BB8A"] : ["#071B37", "#27648C", "#F08E74", "#FFDC9D"];
  for (const [index, stop] of [0, 0.25, 0.48, 0.61].entries()) sky.addColorStop(stop, palette[index]);
  sky.addColorStop(1, "#10192D");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);
  const radius = Math.min(width, height) * 0.105;
  const x = width * 0.49;
  const y = height * 0.40;
  const halo = ctx.createRadialGradient(x, y, radius, x, y, radius * 3.6);
  halo.addColorStop(0, "rgba(255,213,135,0.53)");
  halo.addColorStop(1, "rgba(255,180,110,0)");
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}

function landscape(ctx: CanvasRenderingContext2D, width: number, height: number, t: number, scene: number) {
  const radius = Math.min(width, height) * 0.105;
  ctx.fillStyle = "#FFE9BB";
  ctx.beginPath();
  ctx.arc(width * (0.46 + 0.06 * t), height * (0.445 - 0.088 * t), radius, 0, 2 * Math.PI);
  ctx.fill();
  for (let i = 1; i < 85; i++) {
    const sparkle = (1 + Math.sin(i * 3.1 + t * 5)) * 0.8;
    ctx.fillRect((width * (i * 0.618 + 0.01 * t)) % width, (height * i * 0.317) % (height * 0.33), sparkle, sparkle);
  }
  for (const [layer, color] of ["#573C54", "#322C49", "#172742", "#051125"].entries()) {
    ctx.beginPath();
    ctx.moveTo(0, height);
    for (let px = 0; px <= width + 4; px += 4) {
      const u = px / width;
      const angle = (u + (layer + 1) * t * 0.025) * 8 + layer * 5.1 + scene * 4;
      const ridge = Math.sin(angle) * 0.036 + Math.cos(angle * 2.4) * 0.019 + Math.sin(angle * 5) * 0.006 + Math.sin(angle * 19) * 0.002;
      ctx.lineTo(px, height * (0.56 + layer * 0.067 - Math.abs(u - 0.5) * 0.25 + ridge));
    }
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }
}

function imageBackground(kit: Awaited<ReturnType<typeof CanvasKitInit>>, width: number, height: number, bytes: Uint8Array) {
  const wide = Math.ceil(width * 1.12);
  const canvas = kit.MakeCanvas(wide, height);
  try {
    // CanvasKit 的仿 DOM 画布返回带自然尺寸的图像，和底层 SkImage 的方法签名不同。
    const image = canvas.decodeImage(bytes) as unknown as HTMLImageElement;
    if (!image?.naturalWidth || !image.naturalHeight) throw new Error("无法解码分镜图");
    const ctx = canvas.getContext("2d")!;
    const scale = Math.max(wide / image.naturalWidth, height / image.naturalHeight);
    const w = image.naturalWidth * scale;
    const h = image.naturalHeight * scale;
    ctx.fillStyle = "#0B1828";
    ctx.fillRect(0, 0, wide, height);
    ctx.drawImage(image, (wide - w) / 2, (height - h) / 2, w, h);
    const shade = ctx.createLinearGradient(0, 0, 0, height);
    shade.addColorStop(0.23, "rgba(2,10,26,0)");
    shade.addColorStop(0.72, "rgba(2,10,26,0.70)");
    shade.addColorStop(1, "rgba(2,10,26,0.94)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, wide, height);
    return ctx.getImageData(0, 0, wide, height);
  } finally { canvas.dispose(); }
}

async function render({ width, height, scenes }: RenderInput) {
  const kit = await CanvasKitInit();
  const canvas = kit.MakeCanvas(width, height);
  const ctx = canvas.getContext("2d")!;
  const encoder = await createH264MP4Encoder();
  try {
    const families = await loadFonts(kit, canvas, scenes);
    Object.assign(encoder, { width, height, frameRate, speed: 5, quantizationParameter: 23, groupOfPictures: frameRate * 2 });
    encoder.initialize();
    for (const [index, scene] of scenes.entries()) {
      const backdrop = scene.image ? imageBackground(kit, width, height, scene.image) : background(ctx, width, height, index);
      const size = Math.min(width, height);
      const title = layout(ctx, families, scene.title, Math.round(size * 0.065), width * 0.86);
      const caption = layout(ctx, families, scene.caption ?? "", Math.round(size * 0.038), width * 0.84);
      if (title.height + caption.height > height * 0.49) throw new Error("本镜文字过长，请拆为多个分镜");
      const frames = scene.seconds * frameRate;
      for (let frame = 0; frame < frames; frame++) {
        const t = frame / (frames - 1);
        ctx.putImageData(backdrop, Math.round((width - backdrop.width) * ease(index % 2 ? 1 - t : t)), 0);
        if (!scene.image) landscape(ctx, width, height, t, index);
        const enter = ease(Math.min(1, frame / 10));
        const y = height * 0.84 - caption.height - title.height + (1 - enter) * 16;
        ctx.fillStyle = "#FCD493";
        ctx.fillRect(width / 2 - size * 0.046 * enter, y - 16, size * 0.092 * enter, 3);
        title.draw(width / 2, y, "#FFFFFF");
        caption.draw(width / 2, y + title.height + 8, "#DAE7F2");
        const fade = Math.min(1, (frame + 1) / 6, (frames - frame) / 6);
        if (fade < 1) {
          ctx.fillStyle = "rgba(4,12,28," + (1 - ease(fade)) + ")";
          ctx.fillRect(0, 0, width, height);
        }
        encoder.addFrameRgba(ctx.getImageData(0, 0, width, height).data);
      }
    }
    encoder.finalize();
    return encoder.FS.readFile(encoder.outputFilename);
  } finally {
    encoder.delete();
    canvas.dispose();
  }
}

try {
  const bytes = await render(workerData);
  parentPort!.postMessage({ bytes }, bytes.buffer instanceof ArrayBuffer ? [bytes.buffer] : []);
} catch (cause) {
  const message = cause instanceof Error && /^(?:字幕中|本镜文字|无法解码|无法载入)/.test(cause.message) ? cause.message : "渲染失败，请检查安装包和可用内存";
  parentPort!.postMessage({ message });
}
