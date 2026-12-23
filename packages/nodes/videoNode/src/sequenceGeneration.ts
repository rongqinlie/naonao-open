import { nextTick } from "vue";
import { useVueFlow } from "@vue-flow/core";
import { ElMessageBox } from "element-plus";
import { useNodeInputs, useNodeToolsContext, type NodeMediaModel } from "@toonflow/nodes-scaffold/runtime";
import type { NodeGenerationTask } from "@toonflow/node-shared/useNodeGeneration";

type MediaKind = "image" | "video";
type Config = { providerId: string; modelId: string; duration?: number; mode?: string | string[] };
type GenerationStatus = { status: string; error?: string; task?: Pick<NodeGenerationTask, "state" | "taskId"> };

export function useSequenceGeneration() {
  const flow = useVueFlow();
  const tools = useNodeToolsContext();
  const { getTargetValues, getSourceValue } = useNodeInputs(flow);

  function imagesOf(id: string) {
    return getTargetValues(id, "in").filter(item => item.dataType === "IMAGE");
  }

  function stageOf(id: string, kind: MediaKind) {
    const node = flow.findNode(id);
    const task = node?.data.mediaTask as NodeGenerationTask | undefined;
    if (task?.state === "running" || task?.state === "submitting") return "生成中";
    if (task?.state === "interrupted" && task.resumable === false) return "需核对接单";
    if (task?.state === "interrupted" || task?.state === "succeeded" && !task.applied) return "待复查";
    if (getSourceValue(id, kind)?.value) return "已就绪";
    if (task?.state === "failed") return "已失败";
    if (task?.state === "cancelled") return "已取消";
    return node?.type === "remote-" + kind + "GenerationNode" ? "待生成" : "待补充";
  }

  function canGenerate(id: string, kind: MediaKind) {
    const node = flow.findNode(id);
    if (node?.type !== "remote-" + kind + "GenerationNode" || getSourceValue(id, kind)?.value) return false;
    const task = node.data.mediaTask as NodeGenerationTask | undefined;
    return !task || task.state === "failed" || task.state === "cancelled";
  }

  async function inspect(nodeId: string, kind: MediaKind, signal: AbortSignal) {
    const node = flow.findNode(nodeId);
    const name = node?.data.label || nodeId;
    if (!node || node.type !== "remote-" + kind + "GenerationNode") throw new Error(name + " 不能批量生成，请手动补充素材。");
    const result = await tools().call({ nodeId, name: "node:getConfig", args: {} }, signal) as { config: Config; models: NodeMediaModel[]; matchingModes?: NodeMediaModel["mode"] };
    const { config } = result;
    const model = result.models.find(item => item.modelId === config.modelId && item.providerId === config.providerId);
    if (!model) throw new Error(name + " 尚未选择可用模型。");
    const inputs = getTargetValues(nodeId, "in");
    if (inputs.some(item => item.value === undefined)) throw new Error(name + " 缺少引用内容，请先补齐上游素材。");
    if (!node.data.prompt?.trim() && !inputs.some(item => item.dataType === "STRING" && item.value?.trim())) {
      throw new Error(name + " 缺少生成提示词，请先填写。");
    }
    if (kind === "video" && model.mode?.length && !result.matchingModes?.some(mode => JSON.stringify(mode) === JSON.stringify(config.mode))) {
      throw new Error(name + " 的参考素材与生成模式不匹配，请核对模型和连线。");
    }
    const status = await tools().call({ nodeId, name: "node:getGenerationStatus", args: {} }, signal) as GenerationStatus;
    if (status.status === "running" || status.task && !["failed", "cancelled"].includes(status.task.state)) {
      throw new Error(name + " 有待核对的任务，请在原节点复查。");
    }
    return {
      nodeId, name, model: model.providerLabel + " · " + (model.label || model.modelId), seconds: config.duration,
      cancelled: status.task?.state === "cancelled",
      snapshot: JSON.stringify([config, inputs, node.data.prompt, node.data.promptModel, node.data.referenceOrder, status.task]),
    };
  }

  async function generate(kind: MediaKind, targets: () => string[], signal: AbortSignal, update: (text: string) => void) {
    const pending = [];
    const ids = [...new Set(targets())];
    if (ids.length > 60) throw new Error("每次最多生成 60 个节点，请分段制作。");
    for (const id of ids) {
      if (!canGenerate(id, kind)) continue;
      pending.push(await inspect(id, kind, signal));
    }
    if (!pending.length) throw new Error("没有可新提交的节点。已有结果和待复查的任务不会重复提交。");
    const models = [...new Set(pending.map(item => item.model))].join("、");
    const seconds = pending.every(item => item.seconds) ? pending.reduce((sum, item) => sum + item.seconds!, 0) : 0;
    const amount = kind === "image" ? pending.length + " 张分镜图"
      : pending.length + " 段视频" + (seconds ? "，共 " + seconds + " 秒" : "，部分时长由模型决定");
    const retry = pending.filter(item => item.cancelled).length;
    const summary = `将使用 ${models} 按顺序提交 ${amount}，可能产生费用。已有结果或待复查任务会跳过。停止排队不会撤销已提交的任务。`
      + (retry ? `其中 ${retry} 项先前已取消，请确认已核对原订单和费用。` : "");
    if (!await ElMessageBox.confirm(summary, "确认生成", { confirmButtonText: "开始生成", cancelButtonText: "取消" }).then(() => true, () => false)) return;
    for (const [index, item] of pending.entries()) {
      signal.throwIfAborted();
      const { nodeId, name } = item;
      if (!targets().includes(nodeId) || !canGenerate(nodeId, kind) || item.snapshot !== (await inspect(nodeId, kind, signal)).snapshot) {
        throw new Error(name + " 的连线、配置或任务已变化，已停止排队，请重新核对。");
      }
      update(`${index + 1} / ${pending.length} · 正在生成 ${name}`);
      await tools().call({ nodeId, name: kind === "image" ? "node:generateImage" : "node:generateVideo", args: {} }, signal);
      while (true) {
        const status = await tools().call({ nodeId, name: "node:getGenerationStatus", args: {} }, signal) as GenerationStatus;
        if (status.status !== "running") {
          await nextTick();
          if (status.status === "succeeded" && getSourceValue(nodeId, kind)?.value) break;
          throw new Error(name + " 已停止，" + (status.error || "请在原节点核对任务状态。"));
        }
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => { signal.removeEventListener("abort", stop); resolve(); }, 1000);
          function stop() { clearTimeout(timer); reject(signal.reason); }
          signal.addEventListener("abort", stop, { once: true });
          if (signal.aborted) stop();
        });
      }
    }
    return pending.length;
  }

  return { imagesOf, stageOf, canGenerate, generate };
}
