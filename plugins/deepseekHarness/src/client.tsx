import { Menu } from "@deepseek-ai/dsh-client-ui-primitives";
import type { ClientConnectionRpc } from "@deepseek-ai/dsh-client-connection/client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { arkKeyPattern, imageModels, settingsEndpoint, videoModels, type ArkSettings, type SettingsResponse } from "./arkModels";
import { modelArt } from "./modelArt";

export const inject = ["slots", "connection"];

type ClientContext = {
  connection: { rpc: ClientConnectionRpc };
  slots: {
    inject(name: string, setup: () => unknown): void;
    register<Props>(entry: { name: string; id: string; order?: number; label?: () => string }, view: (props: Props) => ReactNode): unknown;
  };
};
type Action = "load" | "check" | "save" | "clear";
type Notice = { text: string; error?: boolean; byKey?: boolean };

const paths = {
  picture: "M5 3.5h14A1.5 1.5 0 0 1 20.5 5v14a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5ZM4 17l4-4 3 3 5-6 4 5M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z",
  chevron: "m7 10 5 5 5-5",
  key: "M20 9a6 6 0 1 0-11 3.3L3 18v3h4v-2h3v-3l1.7-1.6A6 6 0 0 0 20 9ZM16 8h.1",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  external: "M6 18 18 6M7 6h11v11",
  shield: "M12 3 4.5 6v5c0 4.5 3.1 8.3 7.5 10 4.4-1.7 7.5-5.5 7.5-10V6ZM9 11.7l2 2 4-4",
  check: "m4.5 12.5 5 5L20 6.8",
  bolt: "M14 2 4 14h7l-1 8 10-12h-7Z",
  pulse: "M2 12h5l3-8 4 16 3-8h5",
  spinner: "M21 12a9 9 0 1 1-9-9",
  info: "M12 8v5m0 3h.1M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Z",
  sparkle: "M10 3.5C11 10 12 11 18.5 12 12 13 11 14 10 20.5 9 14 8 13 1.5 12 8 11 9 10 10 3.5ZM19 3v5m-2.5-2.5h5",
};

function icon(name: keyof typeof paths, size = 16) {
  return <svg width={size} height={size} data-icon={name} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

function videoIcon({ size = 18 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
    <rect x="2.75" y="5.5" width="13.5" height="13" rx="3.2" />
    <path d="m16.25 10 4.1-2.75a.65.65 0 0 1 1 .55v8.4a.65.65 0 0 1-1 .55L16.25 14" strokeLinejoin="round" />
  </svg>;
}

function settingsPage(rpc: ClientConnectionRpc) {
  const prefix = useId();
  const [openMenu, setOpenMenu] = useState<"image" | "video">();
  const imageTrigger = useRef<HTMLButtonElement>(null);
  const videoTrigger = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [saved, setSaved] = useState<ArkSettings>();
  const [imageId, setImageId] = useState<string>(imageModels[0].id);
  const [videoId, setVideoId] = useState<string>(videoModels[0].id);
  const [visible, setVisible] = useState<string[]>();
  const [notice, setNotice] = useState<Notice>();
  const [busy, setBusy] = useState<Action>();
  const [hasDraft, setHasDraft] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const configured = saved && saved.source !== "none";
  const dirty = hasDraft || imageId !== saved?.imageId || videoId !== saved?.videoId;
  const missing = visible && (!visible.includes(imageId) || !visible.includes(videoId));

  async function request(action: Action) {
    if (pending.current) return;
    const usesKey = action === "save" || action === "check";
    const rawKey = usesKey ? field.current?.value ?? "" : "";
    const key = rawKey.trim();
    if (usesKey && (rawKey ? !arkKeyPattern.test(key) : !configured)) {
      setNotice({ byKey: true, error: true, text: "请输入完整的方舟 API Key，密钥中不能有空格或换行。" });
      field.current?.focus();
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setOpenMenu(undefined);
    setBusy(action);
    setNotice(undefined);
    setConfirmClear(false);
    try {
      const result = await rpc.call("/api", settingsEndpoint, {
        action, ...(key ? { key } : {}),
        ...(action === "save" || action === "clear" ? { revision: saved?.revision } : {}),
        ...(action === "save" ? { imageId, videoId } : {}),
      }, controller.signal);
      if (controller.signal.aborted) return;
      if (!result.ok) {
        setNotice({ byKey: action === "check", error: true, text: result.error.code === "naonao/config" ? result.error.message : "无法连接到 naonao 插件，请重新打开设置。" });
        return;
      }
      const { settings, visible: catalog } = result.value as SettingsResponse;
      setVisible(catalog);
      if (action === "check") {
        if (catalog?.includes(imageId) && catalog.includes(videoId)) {
          setNotice({ byKey: true, text: dirty ? "连接成功，两个模型均可见。点击「验证并保存」后生效。" : "连接成功，已选的两个模型均可见。" });
        }
        return;
      }
      setSaved(settings);
      setImageId(settings.imageId);
      setVideoId(settings.videoId);
      if (field.current) field.current.value = "";
      setHasDraft(false);
      if (action === "save") setNotice({ text: "已保存，当前对话可直接使用新配置。" });
      if (action === "clear") setNotice({ text: settings.hasEnvironment ? "已清除保存的 Key，已恢复使用原环境配置。" : "已清除保存的 Key，模型已恢复默认选项。" });
    } catch {
      if (!controller.signal.aborted) setNotice({ byKey: action === "check", error: true, text: "连接中断，请重新打开设置确认当前配置。" });
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(undefined);
      }
    }
  }

  useEffect(() => {
    void request("load");
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, []);

  function modelPicker(kind: "image" | "video") {
    const video = kind === "video";
    const title = video ? "视频模型" : "生图模型";
    const models = video ? videoModels : imageModels;
    const selected = video ? videoId : imageId;
    const trigger = video ? videoTrigger : imageTrigger;
    const open = openMenu === kind && !busy;
    const items = models.map((model, index) => {
      const disabled = !!visible && !visible.includes(model.id);
      return {
        id: model.id, disabled,
        icon: icon(index === 0 ? "bolt" : "sparkle"),
        label: <span className="naonaoMenuItem" title={model.id}>
          {model.label}
          {disabled ? <small>不可见</small> : index === 0 && <small>默认</small>}
        </span>,
      };
    });

    const anchor = <button ref={trigger} type="button" className="naonaoModel" title={selected}
      data-invalid={!!visible && !visible.includes(selected)} aria-expanded={open} aria-haspopup="menu"
      disabled={!!busy} onClick={() => setOpenMenu(open ? undefined : kind)}
      onKeyDown={event => {
        if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
          event.preventDefault();
          setOpenMenu(kind);
        }
      }}>
      <span className="naonaoScene">
        {modelArt(video, prefix + kind)}
        <span className="naonaoModelLabel">{video ? videoIcon({ size: 15 }) : icon("picture", 15)}{title}</span>
      </span>
      <span className="naonaoChoice">
        <span>{models.find(model => model.id === selected)?.label}</span>
        {icon("chevron")}
      </span>
    </button>;
    return <Menu className="naonaoMenu" listClassName="naonaoMenuList" anchor={anchor} open={open}
      portal autoFocus minWidthFromAnchor items={items} selectedId={selected}
      onClose={() => setOpenMenu(value => value === kind ? undefined : value)}
      onSelect={id => {
        setOpenMenu(undefined);
        trigger.current?.focus({ preventScroll: true });
        if (id === selected) return;
        if (video) setVideoId(id);
        else setImageId(id);
        setNotice(undefined);
        setConfirmClear(false);
      }} />;
  }

  const error = !!(notice?.error || missing);
  const feedback = (notice || missing) && <div className="naonaoNotice" role={error ? "alert" : "status"} data-error={error}>
    {icon(error ? "info" : "check", 16)}{notice?.text ?? "当前账号无法看到所选模型，请更换模型或检查授权。"}
    {!saved && !busy && <button type="button" onClick={() => void request("load")}>重新加载</button>}
  </div>;
  return <section className="naonaoSettings" aria-label="naonao 视频" aria-busy={!!busy}>
    <div className="naonaoHeading">
      <span className="naonaoLogo" aria-hidden="true">
        <svg width="30" height="30" viewBox="0 0 32 32" fill="none">
          <path d="M7 8.5 22 5.4M6 12l19-2" stroke="white" strokeWidth="2.1" strokeLinecap="round" opacity=".76" />
          <path fill="white" fillRule="evenodd" d="M4 16.5A3.5 3.5 0 0 1 7.5 13h17a3.5 3.5 0 0 1 3.5 3.5v7a3.5 3.5 0 0 1-3.5 3.5h-17A3.5 3.5 0 0 1 4 23.5zm10-.2v7.4l6.6-3.7Z" />
        </svg>
      </span>
      <div>
        <h2>naonao 视频</h2>
        <p>用火山方舟生成分镜，再把分镜变成视频。</p>
      </div>
      {saved && <span className="naonaoStatus" data-ready={!!configured && !dirty}>
        {dirty ? "待保存" : configured ? "已配置" : "未配置"}
      </span>}
    </div>
    {saved && <fieldset disabled={!!busy} aria-label="火山方舟模型配置">
      <div className="naonaoLine">
        <label htmlFor={prefix + "key"}>火山方舟 API Key</label>
        <a href="https://ark.volcengine.com/region:cn-beijing/apiKey" target="_blank" rel="noreferrer">获取 API Key {icon("external", 14)}</a>
      </div>
      <div className="naonaoKey">
        <div className="naonaoInput">
          {icon("key", 17)}
          <input ref={field} id={prefix + "key"} type="password" autoComplete="off" spellCheck={false} maxLength={513}
            autoCorrect="off" autoCapitalize="off" aria-describedby={prefix + "help"}
            placeholder={configured ? "已配置，留空沿用原密钥" : "粘贴你的方舟 API Key"}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing && !confirmClear && !missing) {
                event.preventDefault();
                void request("save");
              }
            }}
            onChange={event => {
              setHasDraft(!!event.currentTarget.value);
              setVisible(undefined);
              setNotice(undefined);
              setConfirmClear(false);
            }} />
        </div>
        <button type="button" onClick={() => void request("check")}>
          {icon(busy === "check" ? "spinner" : "pulse")}{busy === "check" ? "检测中…" : "检测连接"}
        </button>
      </div>
      <p className="naonaoHint" id={prefix + "help"}>
        {icon("shield", 14)}
        {saved.source === "environment" && !hasDraft ? "正在使用已有环境密钥，无需重复填写。" : "密钥由 Harness 保存在本机，不会发到对话。"}
      </p>
      {notice?.byKey && feedback}
      <div className="naonaoLine">
        <span>生成模型</span>
        <a href="https://ark.volcengine.com/region:cn-beijing/openManagement" target="_blank" rel="noreferrer">开通模型 {icon("external", 14)}</a>
      </div>
      <div className="naonaoModels">
        {modelPicker("image")}
        <span className="naonaoArrow">{icon("arrow", 15)}</span>
        {modelPicker("video")}
      </div>
      <p className="naonaoHint">检测只查询模型列表。生成前请确认已开通并授权，实际生成由方舟计费。</p>
      <div className="naonaoActions">
        {saved.source === "saved" && !confirmClear &&
          <button type="button" className="naonaoRemove" onClick={() => setConfirmClear(true)}>清除密钥</button>}
        {confirmClear ? <div className="naonaoConfirm" role="group" aria-label="确认清除密钥">
          <p>{saved.hasEnvironment ? "清除后将恢复使用原环境密钥和默认模型。" : "清除本机保存的 Key 并恢复默认模型？已生成的文件会保留。"}</p>
          <button type="button" onClick={() => setConfirmClear(false)}>取消</button>
          <button type="button" className="naonaoDanger" onClick={() => void request("clear")}>确认清除</button>
        </div> : <button className="naonaoSave" type="button" disabled={!!missing} onClick={() => void request("save")}>
          {icon(busy === "save" ? "spinner" : "check")}{busy === "save" ? "验证中…" : "验证并保存"}
        </button>}
      </div>
    </fieldset>}
    {busy === "load" && <p role="status">正在读取配置…</p>}
    {!notice?.byKey && feedback}
    {configured && !dirty && !confirmClear && <div className="naonaoExample">
      <strong>{icon("sparkle", 16)}回到对话，试着说</strong>
      <p>用 naonao 画一张海边日出分镜。等我确认后，用它生成一段 6 秒的 720p 视频，镜头缓缓向海面推进。</p>
    </div>}
  </section>;
}

export function apply(ctx: ClientContext) {
  const id = "naonaoVideo";
  const rpc = ctx.connection.rpc;
  ctx.slots.inject("settings.section", () => ctx.slots.register({
    name: "settings.section", id, order: 12, label: () => "naonao 视频",
  }, () => settingsPage(rpc)));
  ctx.slots.inject("settings.section.icon", () => ctx.slots.register({ name: "settings.section.icon", id }, videoIcon));
}
