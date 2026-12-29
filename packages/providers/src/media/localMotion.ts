const sizes: Record<string, [number, number]> = {
  "16:9": [1280, 720], "9:16": [720, 1280], "1:1": [720, 720],
  "4:3": [960, 720], "3:4": [720, 960], "21:9": [1680, 720],
};

async function render(context: ProviderContext, data: ProviderTaskData): Promise<MediaAsset[]> {
  const { path, format, duration, ratio, pullBack } = data;
  if (typeof path !== "string" || !path || typeof format !== "string" || !["png_pipe", "jpeg_pipe", "webp_pipe"].includes(format) ||
    typeof duration !== "number" || !Number.isInteger(duration) || duration < 1 || duration > 10 ||
    typeof ratio !== "string" || !Object.hasOwn(sizes, ratio) || typeof pullBack !== "boolean") {
    throw new Error("请检查镜头的画幅、时长和分镜图");
  }
  const [width, height] = sizes[ratio];
  const ffmpeg = await context.tool.ffmpeg();
  const frames = duration * 24;
  const progress = "(1-cos(PI*on/" + (frames - 1) + "))/2";
  const zoom = (pullBack ? "1.12-0.12*" : "1+0.12*") + progress;
  const filter = [
    "crop=w='min(iw,ih*" + width + "/" + height + ")':h='min(ih,iw*" + height + "/" + width + ")'",
    "scale=" + width * 2 + ":" + height * 2 + ":flags=lanczos",
    "zoompan=z='" + zoom + "':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=" + frames + ":s=" + width + "x" + height + ":fps=24",
    "setsar=1",
  ].join(",");
  const { signal } = context;
  signal?.throwIfAborted();
  const command = ffmpeg(path).inputFormat(format).inputOptions(["-protocol_whitelist file"])
    .noAudio().videoFilters(filter).videoCodec("libx264").format("mp4")
    .outputOptions(["-frames:v " + frames, "-threads 2", "-pix_fmt yuv420p", "-preset veryfast", "-crf 19", "-g 48",
      "-movflags frag_keyframe+empty_moov+default_base_moof"]);
  const stop = () => command.kill("SIGKILL");
  const chunks: Buffer[] = [];
  try {
    await new Promise<void>((resolve, reject) => {
      command.once("start", () => {
        if (signal?.aborted) stop();
        else signal?.addEventListener("abort", stop, { once: true });
      });
      command.once("error", reject).once("end", () => resolve());
      command.pipe().on("data", chunk => chunks.push(chunk)).once("error", reject);
    });
    signal?.throwIfAborted();
    return [{ type: "binary", data: Buffer.concat(chunks), mimeType: "video/mp4", mediaType: "video" }];
  } finally { signal?.removeEventListener("abort", stop); }
}

export default {
  id: "localMotion",
  label: "本地运镜",
  icon: "",
  version: "1.0.0",
  readme: "在自托管 naonao 上用 FFmpeg 将一张分镜图制作成无声 MP4，无需模型密钥。默认缓慢推进，提示词包含「拉远」「后退」或 pull back 时拉远。只处理已有画面，不生成新物体。恢复任务需保留原始图片。",
  rules: [],
  models: [{
    id: "slowZoom", type: "video", label: "缓慢推拉 · FFmpeg", mode: ["singleImage"], audio: false,
    durationResolutionMap: [{ duration: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], resolution: ["720p"] }],
  }],
  async getPrice() {
    return { price: "0", tips: "本地 FFmpeg 处理，不调用付费模型" };
  },
  async generateVideo(request) {
    const image = request.images?.[0];
    if (request.model !== "slowZoom" || request.images?.length !== 1 || !image?.name || image.type !== "base64" ||
      request.firstFrame || request.lastFrame || request.generateAudio || (request.resolution && request.resolution !== "720p")) {
      throw new Error("本地运镜需要一张工作区分镜图，仅支持 720p 无声视频");
    }
    const info = await this.tool.media.inspectImage(image);
    const format = new Map([["png", "png_pipe"], ["jpeg", "jpeg_pipe"], ["webp", "webp_pipe"]]).get(info.format);
    if (!format || info.width * info.height > 16000000) throw new Error("请选择 1600 万像素以内的 PNG、JPEG 或 WebP");
    const data = {
      path: image.name, format, duration: request.duration ?? 4, ratio: request.ratio ?? "16:9",
      pullBack: /拉远|后退|zoom\s*out|pull\s*back/i.test(request.prompt),
    };
    await this.saveTaskData?.(data);
    return render(this, data);
  },
  resumeTask(data) {
    return render(this, data);
  },
} satisfies ProviderDefinition;
