<template>
  <span ref="element" class="projectCover" aria-hidden="true">
    <img v-if="coverUrl && !failed" :src="coverUrl" alt="" draggable="false" decoding="async" @error="failed = true" />
    <span v-else class="coverPlaceholder" :data-tone="tone">
      <span class="coverInitial">{{ initial }}</span>
    </span>
  </span>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { IconFolder } from "@tabler/icons-vue";
import useWorkspaceFiles from "@/lib/workspaceFiles";

const props = defineProps<{ directory: string; name?: string }>();
const element = ref<HTMLElement>();
const visible = ref(false);
const coverUrl = ref("");
const failed = ref(false);
const initial = computed(() => (props.name || "n").trim().slice(0, 1).toUpperCase());
const tone = computed(() => {
  let hash = 0;
  for (const char of props.name || props.directory) hash = (hash * 31 + char.charCodeAt(0)) % 6;
  return hash;
});
let observer: IntersectionObserver | undefined;

onMounted(() => {
  observer = new IntersectionObserver(([entry]) => {
    if (!entry?.isIntersecting) return;
    visible.value = true;
    observer?.disconnect();
  }, { rootMargin: "200px" });
  if (element.value) observer.observe(element.value);
});
onBeforeUnmount(() => observer?.disconnect());

watch([visible, () => props.directory], async ([visible, directory], _previous, onCleanup) => {
  coverUrl.value = "";
  failed.value = false;
  if (!visible || !directory) return;
  const controller = new AbortController();
  let release = () => {};
  onCleanup(() => { controller.abort(); release(); });
  const files = useWorkspaceFiles(directory);
  try {
    // ACT: 先列项目根，确认 assets 目录存在再读取，避免新项目每次产生 404。
    const { entries: rootEntries } = await files.list("", controller.signal);
    if (controller.signal.aborted) return;
    const assets = rootEntries.find(entry => entry.type === "directory" && entry.name === "assets");
    if (!assets) return;
    const { entries } = await files.list(assets.path, controller.signal);
    if (controller.signal.aborted) return;
    const image = entries.find(entry => entry.type === "file" && /\.(avif|apng|bmp|gif|ico|jpe?g|png|svg|webp)$/i.test(entry.name));
    if (!image) return;
    const preview = files.acquireUrl(image.path);
    release = preview.release;
    const url = await preview.url;
    if (!controller.signal.aborted) coverUrl.value = url;
  } catch {
    // 封面读取失败不影响打开项目，继续显示文件夹图标。
  }
});
</script>

<style lang="scss" scoped>
.projectCover {
  position: relative;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  width: 100%;
  aspect-ratio: 16 / 10;
  overflow: hidden;
  color: var(--el-text-color-secondary);

  .coverPlaceholder {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: linear-gradient(135deg, #1d2734 0%, #27394f 55%, #1b2a3c 100%);

    &[data-tone="1"] { background: linear-gradient(135deg, #2b2237 0%, #45305a 55%, #241a34 100%); }
    &[data-tone="2"] { background: linear-gradient(135deg, #1f332d 0%, #2c4d41 55%, #18291f 100%); }
    &[data-tone="3"] { background: linear-gradient(135deg, #3a2a1f 0%, #57402a 55%, #2b1f16 100%); }
    &[data-tone="4"] { background: linear-gradient(135deg, #26303f 0%, #35486b 55%, #1c2430 100%); }
    &[data-tone="5"] { background: linear-gradient(135deg, #35262b 0%, #553a45 55%, #291c22 100%); }

    .coverInitial {
      color: rgba(255, 255, 255, 0.86);
      font-size: 40px;
      font-weight: 700;
      letter-spacing: 1px;
    }
  }

  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    pointer-events: none;
  }
}
</style>
