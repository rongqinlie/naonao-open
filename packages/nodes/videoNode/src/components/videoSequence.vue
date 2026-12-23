<template>
  <el-dialog v-model="visible" appendToBody width="min(1000px, 94vw)" top="6vh" class="sequenceDialog"
    :title="node.data.label || '成片编排'" :closeOnClickModal="false" destroyOnClose @keydown.stop>
    <div class="sequencePanel">
      <div class="sequenceHeader">
        <strong>{{ ready }} / {{ clips.length }} 镜已就绪<template v-if="seconds"> · 预计 {{ seconds }} 秒</template></strong>
        <span>按下方顺序合成，画幅跟随第一镜。选择镜头可预览和定位。</span>
      </div>
      <div v-if="clips.length" class="sequenceBody">
        <div class="shotList">
          <div v-for="(clip, index) in clips" :key="clip.key" class="shotRow" :class="{ selected: clip.key === current?.key }">
            <button class="selectShot" :aria-pressed="clip.key === current?.key" @click="select(clip.key)">
              <span class="ordinal">{{ String(index + 1).padStart(2, '0') }}</span>
              <span class="shotInfo">
                <strong :title="clip.label">{{ clip.label }}</strong>
                <span>
                  <span v-if="clip.images.length">图 {{ clip.images.filter(image => image.value).length }}/{{ clip.images.length }} · </span>
                  <span :class="{ complete: clip.file }">{{ clip.stage }}</span>
                  <span v-if="clip.seconds"> · {{ clip.seconds }} 秒</span>
                </span>
              </span>
            </button>
            <el-button text :icon="IconArrowUp" :disabled="busy || !index" :aria-label="'上移第' + (index + 1) + '镜'" @click="move(index, -1)" />
            <el-button text :icon="IconArrowDown" :disabled="busy || index === clips.length - 1" :aria-label="'下移第' + (index + 1) + '镜'" @click="move(index, 1)" />
          </div>
        </div>
        <section v-if="current" class="shotDetail">
          <div class="preview">
            <videoPlayer v-if="previewUrl && previewFile?.mimeType.startsWith('video/')" :key="previewUrl" :src="previewUrl" readOnly />
            <img v-else-if="previewUrl" :src="previewUrl" :alt="current.label" />
            <span v-else>{{ previewFile ? "正在读取…" : current.stage }}</span>
          </div>
          <div class="shotControls">
            <el-button v-if="current.images.length" text :disabled="busy" @click="focus(current.images[0]!.source)">定位分镜图</el-button>
            <el-button text :disabled="busy" @click="focus(current.source)">定位视频</el-button>
            <el-button v-if="file" text @click="showResult = !showResult">{{ showResult ? "预览分镜" : "预览成片" }}</el-button>
          </div>
          <p v-if="current.stage === '需核对接单'" class="taskWarning">接单状态未知，已跳过此镜。请先向供应商核对订单和费用。</p>
          <p v-if="current.text" class="shotText">{{ current.text }}</p>
          <div v-if="current.canDraw || current.canFilm" class="singleActions">
            <el-button v-if="current.canDraw" :disabled="busy" @click="runBatch('image', current.source)">生成本镜分镜图</el-button>
            <el-button v-else :disabled="busy" @click="runBatch('video', current.source)">生成本镜视频</el-button>
          </div>
        </section>
      </div>
      <p v-else>从视频或视频生成节点连线到此节点，即可编排分镜。</p>
      <div v-if="outdated" class="outdated" role="status">分镜顺序或视频已变更。当前成片仍是上次合成的版本，请核对后重新合成。</div>
      <div v-if="message" class="operationStatus" role="status">{{ message }}</div>
      <el-progress v-if="composing" :percentage="progress" />
      <div class="sequenceActions">
        <el-button v-if="operation" type="warning" plain @click="stop">{{ composing ? "停止合成" : "停止排队" }}</el-button>
        <template v-else>
          <el-button v-if="canDraw" :disabled="busy" @click="runBatch('image')">生成缺少的分镜图</el-button>
          <el-button v-if="canFilm" :disabled="busy" @click="runBatch('video')">生成缺少的视频</el-button>
          <el-button type="primary" :icon="IconMovie" :disabled="busy || !ready || ready !== clips.length" @click="startCompose">合成 MP4</el-button>
        </template>
      </div>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, onScopeDispose, ref, shallowRef, watch } from "vue";
import { useNode, useVueFlow } from "@vue-flow/core";
import { ElButton, ElDialog, ElMessage, ElProgress } from "element-plus";
import { IconArrowDown, IconArrowUp, IconMovie } from "@tabler/icons-vue";
import { nodeTools, useNodeFfmpeg, useNodeFiles, useNodeInputs, z, type NodeMediaValue } from "@toonflow/nodes-scaffold/runtime";
import { useNodePersistence } from "@toonflow/nodes-scaffold/nodeDocument";
import { useNodeReferences } from "@toonflow/node-shared/useNodeReferences";
import { showNodeError } from "@toonflow/node-shared/showNodeError";
import { useSequenceGeneration } from "../sequenceGeneration";
import { composeVideo } from "../videoProcessing";
import videoPlayer from "./videoPlayer.vue";

const props = defineProps<{ file?: NodeMediaValue; disabled: boolean }>();
const emit = defineEmits<{ result: [file: NodeMediaValue] }>();
const { id, node } = useNode();
const flow = useVueFlow();
const files = useNodeFiles();
const loadFfmpeg = useNodeFfmpeg();
const getPersistence = useNodePersistence();
const { refList } = useNodeReferences();
const { getTargetValues } = useNodeInputs(flow);
const { imagesOf, stageOf, canGenerate, generate } = useSequenceGeneration();

const visible = ref(false);
const active = ref("");
const showResult = ref(false);
const message = ref("");
const operation = shallowRef<AbortController>();
const composing = ref(false);
const progress = ref(0);
const busy = computed(() => props.disabled || !!operation.value);
const clips = computed(() => refList.value.map(item => {
  const source = flow.findNode(item.source);
  const generated = source?.type === "remote-videoGenerationNode";
  const file = item.dataType === "VIDEO" ? item.value : undefined;
  const images = generated ? imagesOf(item.source) : [];
  const eligible = generated && canGenerate(item.source, "video");
  return {
    canDraw: eligible && images.some(image => canGenerate(image.source, "image")),
    canFilm: eligible && images.every(image => !!image.value),
    key: JSON.stringify([item.source, item.sourceHandle]), source: item.source, generated, file, images,
    label: String(source?.data.label || "视频"), seconds: generated ? Number(source.data.duration) : 0,
    stage: generated ? stageOf(item.source, "video") : file ? "已就绪" : "待补充视频",
    text: generated ? getTargetValues(item.source, "in").flatMap(value =>
      value.dataType === "STRING" && value.value?.trim() ? [value.value] : []).join("\n") || source.data.prompt?.trim() : "",
  };
}));
const count = computed(() => clips.value.length);
const seconds = computed(() => clips.value.every(clip => clip.seconds > 0) ? clips.value.reduce((sum, clip) => sum + clip.seconds, 0) : 0);
const ready = computed(() => clips.value.filter(clip => clip.file).length);
const current = computed(() => clips.value.find(clip => clip.key === active.value) ?? clips.value[0]);
const canFilm = computed(() => clips.value.some(clip => clip.canFilm));
const canDraw = computed(() => clips.value.some(clip => clip.canDraw));
const composition = computed(() => {
  const result = node.data.sequenceResult;
  if (props.file && result?.url === props.file.url && Array.isArray(result.sources)) return result;
});
const outdated = computed(() => {
  const result = composition.value;
  return !!result && (result.sources.length !== clips.value.length || clips.value.some((clip, i) => clip.file?.url !== result.sources[i]));
});
watch(outdated, value => { if (value && !operation.value) message.value = ""; });
const previewFile = computed(() => {
  if (!visible.value) return;
  if (showResult.value) return props.file;
  const image = current.value?.images.find(item => item.value);
  return current.value?.file ?? (image?.dataType === "IMAGE" ? image.value : undefined);
});
const previewUrl = files.useFileUrl(previewFile, error => showNodeError(error, "预览读取失败"));

function select(key: string) {
  showResult.value = false;
  active.value = key;
}

function open() {
  visible.value = true;
  if (!operation.value) message.value = "";
  void flow.fitView({ nodes: [id], maxZoom: 1, padding: 0.25, duration: 0 });
}

function focus(source: string) {
  visible.value = false;
  flow.removeSelectedElements();
  const target = flow.findNode(source);
  if (target) flow.addSelectedNodes([target]);
  void flow.fitView({ nodes: [source], maxZoom: 1, padding: 0.3, duration: 200 });
}

function move(index: number, delta: number) {
  if (busy.value) return;
  const ordered = [...refList.value];
  const next = index + delta;
  if (!ordered[index] || !ordered[next]) return;
  select(clips.value[index]!.key);
  [ordered[index], ordered[next]] = [ordered[next]!, ordered[index]!];
  refList.value = ordered;
}

function stop() {
  operation.value?.abort();
}

watch(() => [getPersistence?.()?.directory, getPersistence?.()?.canvasPath], (value, before) => {
  if (value[0] !== before[0] || value[1] !== before[1]) stop();
});
onScopeDispose(stop);

async function runBatch(kind: "image" | "video", source?: string) {
  if (busy.value) return;
  const controller = operation.value = new AbortController();
  message.value = "正在核对分镜配置…";
  try {
    const targets = () => clips.value.filter(clip => (kind === "video" ? clip.canFilm : clip.canDraw) && (!source || source === clip.source))
      .flatMap(clip => kind === "video" ? [clip.source] : clip.images.flatMap(image =>
        canGenerate(image.source, "image") ? [image.source] : []));
    const total = await generate(kind, targets, controller.signal, text => { message.value = text; });
    message.value = total ? `已完成 ${total} 项，请核对画面和声音。` : "";
  } catch (error) {
    message.value = controller.signal.aborted ? "已停止排队，已提交的任务仍可在原节点查看。" : "排队已停止，请核对出错的节点。";
    if (!controller.signal.aborted) showNodeError(error, "分镜生成已停止");
  } finally { operation.value = undefined; }
}

async function compose() {
  if (busy.value) throw new Error("视频处理中，请稍后重试");
  const context = getPersistence?.();
  if (!context) throw new Error("当前画布不可保存");
  const sources = clips.value.map((clip, index) => {
    if (!clip.file) throw new Error(`第 ${index + 1} 镜还没有视频`);
    return clip.file.url;
  });
  if (!sources.length || sources.length > 60) throw new Error("请连接 1 至 60 段视频");
  const controller = operation.value = new AbortController();
  const { signal } = controller;
  composing.value = true;
  progress.value = 0;
  message.value = "正在核对分镜、统一画幅和音轨…";
  const directory = "assets/" + crypto.randomUUID();
  const url = directory + "/sequence.mp4";
  try {
    const workspace = files.getWorkspaceFiles();
    const ffmpeg = await loadFfmpeg(signal);
    signal.throwIfAborted();
    await workspace.mkdir("assets").catch(error => { if (error?.response?.data?.data?.code !== "EEXIST") throw error; });
    signal.throwIfAborted();
    await workspace.mkdir(directory);
    signal.throwIfAborted();
    const media = await composeVideo(ffmpeg, sources, url, signal, value => { progress.value = value; });
    signal.throwIfAborted();
    if (flow.findNode(id) !== node || clips.value.length !== sources.length || clips.value.some((clip, index) => clip.file?.url !== sources[index])) {
      throw new Error("分镜已变化，未替换原输出，生成文件位于 " + url);
    }
    node.data.sequenceResult = { ...media, url, sources };
    emit("result", { url, mimeType: "video/mp4" });
    await nextTick();
    await context.save(signal);
    showResult.value = true;
    message.value = `合成完成 · ${sources.length} 镜 · ${media.duration.toFixed(2)} 秒 · ${media.width} × ${media.height}`;
    ElMessage.success(message.value);
    return { ...media, url };
  } catch (error) {
    if (!signal.aborted) throw error;
    message.value = "已停止合成。";
  } finally {
    composing.value = false;
    operation.value = undefined;
  }
}

function startCompose() {
  void compose().catch(error => {
    message.value = "合成或保存失败，请核对提示。";
    showNodeError(error, "成片处理失败");
  });
}

nodeTools.register({
  name: "openSequence", description: "打开成片编排，可核对分镜、逐镜生成与排序。不会自动提交模型任务。",
  parameters: z.strictObject({}),
  execute() { open(); return { count: count.value, ready: ready.value }; },
});
nodeTools.register({
  name: "getSequence", description: "按编排顺序查询各分镜节点、视频文件与成片合成进度。",
  parameters: z.strictObject({}),
  execute: () => ({
    clips: clips.value.map(({ source, label, stage, seconds, file }) => ({ source, label, stage, seconds, file })),
    ready: ready.value, outdated: outdated.value, duration: composition.value?.duration,
    composing: composing.value, progress: progress.value, message: message.value, output: props.file,
  }),
});
nodeTools.register({
  name: "composeVideo", description: "将此节点所有已就绪的输入视频按编排顺序合成 MP4，不调用生成模型。后台执行，使用 getSequence 查看结果。",
  parameters: z.strictObject({}),
  execute() {
    if (busy.value || !count.value || count.value > 60 || ready.value !== count.value || !getPersistence?.()) throw new Error("请先确认节点空闲、画布可保存且 1 至 60 镜全部就绪");
    startCompose();
    return { composing: composing.value };
  },
});

defineExpose({ open, count, ready, processing: computed(() => !!operation.value), message });
</script>

<style scoped lang="scss">
.sequencePanel {
  display: grid;
  gap: 16px;
  color: var(--el-text-color-primary);

  .sequenceHeader, .sequenceActions, .shotControls {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 12px;
    :deep(.el-button + .el-button) { margin-left: 0; }
  }
  .sequenceHeader {
    span { color: var(--el-text-color-secondary); font-size: 13px; }
  }
  .sequenceBody {
    display: grid;
    grid-template-columns: minmax(240px, 2fr) minmax(0, 3fr);
    gap: 18px;
    .shotList {
      height: 55vh;
      overflow: auto;
      padding-right: 4px;
      .shotRow {
        display: flex;
        align-items: center;
        border-radius: 10px;
        padding: 6px;
        border: 1px solid var(--el-border-color-lighter);
        margin-bottom: 6px;
        &.selected { border-color: var(--el-color-primary); background: var(--el-color-primary-light-9); }
        :deep(.el-button) { margin: 0; padding-inline: 7px; }
        .selectShot {
          flex: 1;
          min-width: 0;
          border: 0;
          padding: 5px;
          color: inherit;
          font: inherit;
          background: transparent;
          text-align: left;
          display: flex;
          align-items: center;
          cursor: pointer;
          gap: 10px;
          .ordinal { color: var(--el-text-color-secondary); font-variant-numeric: tabular-nums; }
          .shotInfo {
            min-width: 0;
            display: grid;
            gap: 5px;
            strong { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
            > span { font-size: 12px; color: var(--el-text-color-regular); }
            .complete { color: var(--el-color-success); }
          }
        }
      }
    }
    .shotDetail {
      display: flex;
      flex-direction: column;
      height: 55vh;
      .preview {
        display: grid;
        place-items: center;
        grid-template: minmax(0, 1fr) / minmax(0, 1fr);
        color: #d4d8e2;
        background: #12151b;
        overflow: hidden;
        border-radius: 10px;
        height: 34vh;
        --nodeMediaHeight: 34vh;
        img { width: 100%; height: 100%; object-fit: contain; }
      }
      .shotControls { padding-block: 4px; }
      .taskWarning { margin: 0; color: var(--el-color-warning); line-height: 1.5; }
      .shotText { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.6; overflow: auto; }
      .singleActions { margin-top: 10px; }
    }
  }
  .outdated { color: var(--el-color-warning); }
  .operationStatus { color: var(--el-text-color-regular); font-size: 13px; overflow-wrap: anywhere; }
  .sequenceActions { justify-content: flex-end; }
  @media (max-width: 700px) {
    .sequenceBody {
      grid-template-columns: minmax(0, 1fr);
      .shotList { height: 21vh; }
      .shotDetail {
        height: auto;
        .preview { height: 24vh; --nodeMediaHeight: 24vh; }
        .shotText { max-height: 15vh; }
      }
    }
  }
}
</style>
