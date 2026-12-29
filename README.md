# naonao · DeepSeek Harness 视频生成插件

naonao 是一款开源的 DeepSeek Harness 视频生成插件。在对话里描述镜头、指定图片和字幕，插件就能把视频保存到当前工作区。

**[下载插件 deepseekHarness.tgz](https://raw.githubusercontent.com/rongqinlie/naonao-open/openSource/plugins/deepseekHarness.tgz)** · [插件源码](./plugins/deepseekHarness) · [工具列表](#插件工具) · [MIT 许可证](./LICENSE)

- **本地渲染**　用文字和已有图片制作带字幕和运镜的无声 MP4。只需安装插件，无需部署 naonao 服务或提供视频模型密钥。
- **AI 视频生成**　[连接自托管服务](#接入视频模型和画布)后，可调用已配置的视频模型生成新画面，取回成片，并在配套画布上继续编辑。

<a name="deepseek-harness"></a>

## 安装插件

先安装 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)。下载上方的插件包，保留原文件，在它所在目录打开终端。按使用的版本选择一条命令。首次安装会联网下载依赖。

- **macOS 桌面版**　先打开一次 DeepSeek Harness 并完全退出，使用应用自带的命令安装，然后重新打开应用。

  ```sh
  "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh" plugin --profile desktop add "$PWD/deepseekHarness.tgz"
  ```

- **Web 版**　使用已安装的 `dsh`，安装后重启对应的配置。使用其他配置时，将 `web` 换成实际名称。

  ```sh
  dsh plugin --profile web add "$PWD/deepseekHarness.tgz"
  ```

安装后，插件列表中应出现 `dsh-plugin-naonao-video`。要卸载插件，使用原来的命令和配置，将 `add` 及其后面的路径换成 `remove dsh-plugin-naonao-video`，然后重启 Harness。详见 [Harness 官方插件安装说明](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.zh.md)。

## 在对话中生成第一条视频

在 Harness 中打开一个可写的本地工作区，新建对话，发送下面这段话。这个示例不需要准备图片。

> 用 naonao_render_video 做一条 6 秒的 9:16 竖屏短片。第一镜 3 秒，标题「破晓」，副标题「第一道光越过山脊」。第二镜 3 秒，标题「出发」，副标题「沿着晨光向前」。使用内置山景，完成后给我 MP4 的文件路径。

完成后，工作区根目录会出现一条 720 × 1280 的 MP4。工具返回文件路径 `file`、字节数 `bytes` 和文件摘要 `sha256`。

| 本地渲染 | 支持范围 |
| --- | --- |
| 画面 | 使用工作区内的 PNG、JPEG、WebP，未指定图片时绘制动态山景 |
| 视频 | H.264、24 帧每秒、短边 720 像素，支持 16:9、9:16、1:1 |
| 镜头 | 每条 1 至 12 镜，每镜 1 至 15 秒，总长不超过 60 秒 |
| 图片 | 单图最多 8 MB、1600 万像素，合计最多 32 MB |

要使用自己的分镜图，请在对话中指定相对于工作区的路径，例如 `images/scene.png`。路径使用正斜杠，不能引用隐藏目录、外部网址或上级目录。本地渲染工具不会外发素材。Harness 对话模型的配置和费用由 Harness 管理。

## 插件工具

只在本机制作图文短片时，调用 `naonao_render_video` 即可。需要 AI 生成时，先查询模型能力，再提交镜头，最后用原编号查询并取片。

| 工具 | 用途 |
| --- | --- |
| `naonao_render_video` | 在 Harness 本机渲染图文分镜，不连接 naonao 服务 |
| `naonao_video_models` | 查询连接状态及服务端可用模型、模式、时长和分辨率 |
| `naonao_generate_video` | 按模型能力提交文生视频、单图、首尾帧或多图参考任务，最多 4 张图 |
| `naonao_video_status` | 在原工作区按 `requestId` 复查，完成后校验并保存视频。仅在 `interrupted` 且 `resumable` 为真时使用 `resume` |
| `naonao_cancel_video` | 停止本地任务，已接单的供应商仍可能计费 |

## 接入视频模型和画布

这一步可选。连接后，Harness 负责发起和跟踪任务，naonao 服务负责调用视频供应商，并将分镜图、提示词和视频节点保存在画布里。

1. [部署配套服务](#部署配套服务)。另用 `openssl rand -hex 24` 生成专用令牌，填入服务端 `.env` 的 `NAONAO_HARNESS_TOKEN`。令牌必须与工作区密码不同，留空时所有 Harness 接口关闭。修改后重启服务，使用 Compose 时重新创建容器。
2. 在 Harness 的用户配置 `$DSH_HOME/.env`（通常是 `~/.dsh/.env`）中设置同一个 `NAONAO_HARNESS_TOKEN` 和服务地址 `NAONAO_HARNESS_URL`，重启 Harness。Compose 默认地址为 `http://127.0.0.1:3100`，直接启动 Bun 时为 `http://127.0.0.1:3000`。远程地址只接受 HTTPS 站点根地址。插件只从进程环境和用户配置读取这两个值，不从对话工作区的 `.env` 读取。
3. 在 naonao 的「设置 → 媒体模型」添加并配置视频供应商。回到 Harness，让它调用 `naonao_video_models`。当 `connected` 为 `true` 且 `models` 包含目标模型时，即可使用该模型。

**用 AI 生成新画面**　如果已有支持文生视频的供应商，可以直接在 Harness 中描述想要的镜头。

> 先用 naonao_video_models 查找支持文生视频的模型。我要拍一段清晨的海岸，镜头贴着浪花缓慢向前，远处的灯塔逐渐清晰。列出可用的模型、时长和分辨率，等我确认后再用 naonao_generate_video 提交，镜头编号 coast01。用 naonao_video_status 取回成片，告诉我视频和画布的位置。

**用已有图片验证画布流程**　可在服务端选择「本地运镜」。它用 FFmpeg 将单张图缓慢推进或拉远，无需外部供应商。将一张分镜图放到 Harness 工作区，命名为 `scene.png`，然后发送下面这段话。

> 先用 naonao_video_models 查询模型。用 localMotion 的 slowZoom 做镜头 sunrise01，使用 singleImage 模式，图片为 scene.png，画幅 16:9，720p，4 秒，提示词「缓慢拉远」。提交后用原编号查询直到完成，给我成片和画布的路径。

视频令牌允许调用已配置的付费视频模型。请仅在可信的个人实例中使用，勿将它发送到对话、提交到仓库或填入共享项目。提交、主动恢复和取消会请求 Harness 授权。提交前请核对目标供应商、提示词、素材和费用。模型密钥保存在 naonao 服务端。

每个新镜头指定一个独立的 `requestId`，使用 1 至 64 位字母、数字、下划线或连字符，首字符为字母或数字。连接中断时保留原工作区和原编号，先复查，避免重复计费。成片最大 100 MB，同名异内容的文件不会被覆盖。需要修改镜头时，可[打开插件画布](#打开插件画布或新建项目)继续编辑。

## 部署配套服务

仅在需要调用视频模型或编辑画布时部署。配套服务基于 [Toonflow](https://github.com/HBAI-Ltd/Toonflow-app) 开发，包含 Web 画布和独立服务端，使用工作区密码登录。同一实例共享项目、素材、密钥和插件，需要隔离时请为每位用户分配独立的服务、端口和数据目录。

在新目录克隆仓库。已下载源码时直接进入仓库根目录。

```sh
git clone --branch openSource https://github.com/rongqinlie/naonao-open.git
cd naonao-open
```

准备 `.env`，工作区密码长度为 16 到 256 个字符。下面的命令仅在文件不存在时创建配置。用密码管理器保存打印出的随机密码，再将它填到 `.env` 的 `NAONAO_LOCAL_PASSWORD=` 后面。请勿将密码、完整配置或日志截图发到公开讨论区。

```sh
(umask 077 && cp -n .env.example .env)
openssl rand -hex 24
```

下面两种方式选择一种，不要让两个服务同时写入同一个数据目录。

### 使用 Docker Compose

需要 Docker 和 Compose v2。镜像包含 Bun 和 FFmpeg。命令默认将本机 `127.0.0.1:3100` 映射到容器的 `3000`。如有冲突，先修改 `.env` 中的 `NAONAO_HTTP_PORT`。默认使用名为 `studioData` 的项目卷。需要绑定本机目录时，请设置 `NAONAO_DATA_DIR` 并确保容器内的 bun 用户有写权限。

```sh
docker compose config -q
docker compose up -d --build --wait
docker compose ps
curl -fsS http://127.0.0.1:3100/healthz
```

打开 [本机首页](http://127.0.0.1:3100/)。如果启动失败，查看 `docker compose logs --tail=60 toonflow`。停止本项目可执行 `docker compose stop toonflow`。多实例请使用不同的 Compose 项目名，例如每次执行 `docker compose` 时都带上 `-p naonao2`。

### 使用 Bun

安装 [Bun](https://bun.sh/) 1.4.3。视频处理需要系统可执行的 `ffmpeg` 和 `ffprobe`。如果终端提示找不到 Bun，可先检查 `~/.bun/bin/bun --version`。已安装到该目录时执行 `export PATH="$HOME/.bun/bin:$PATH"`。

```sh
bun install --frozen-lockfile --ignore-scripts
bun run build:server
NODE_ENV=production bun --env-file=.env --no-install build/server/index.js
```

打开 [本机首页](http://127.0.0.1:3000/)。按 Ctrl+C 停止。此模式的端口由 `TOONFLOW_SERVER_PORT` 控制，数据目录由 `TOONFLOW_DATA_DIR` 控制，默认使用仓库根目录的 `data/`。Compose 专用的 `NAONAO_HTTP_PORT` 和 `NAONAO_DATA_DIR` 不影响直接运行的 Bun 进程。

### 打开插件画布或新建项目

1. 点击首页右上角的「登录」，输入工作区密码。访客也可以先浏览首页，点击创作入口时会弹出登录框。
2. 点击「新建画布创作」。要继续编辑插件生成的镜头，选择已有的 `deepseekHarness` 目录，按工具返回的 `canvas` 文件名切换画布。要独立新建项目，进入空文件夹后点击「选择此目录」。
3. 打开「设置」，在「文本模型」中添加供应商、协议、接口地址、密钥和模型 ID。在「媒体模型」中配置图像和视频供应商。只安装可信的适配器和插件。暂时没有模型也可以继续建画布。

### 在画布上制作短片

1. **剧本**　在画布打开「短剧制作」，粘贴正文、选取已有的文本节点，或导入 DOCX、TXT、Markdown。每次最多 10 MB 和 10 万字。
2. **角色与分镜**　点击「拆分镜头」，确认场景、原文、人物、画幅、时长、构图和运镜。可手动修改或选择文本模型设计。每次最多创建 60 镜。创建节点会保留原剧本，图像、视频和成片节点之间的连线可继续调整。
3. **分镜图**　先用一镜核对人物和风格，再在「成片编排」中补齐需要的分镜图。使用角色参考时，将图片节点连接到目标节点。
4. **视频**　检查每个节点的引用、时长、模型能力与费用，再逐镜或按顺序提交。停止排队后，已提交的任务仍可能计费。断线后先复查原任务，缺少凭据时请向供应商核对接单情况。
5. **成片**　在「成片编排」中预览、调整顺序，全部视频就绪后选择「合成 MP4」。合成由服务端 FFmpeg 完成，画幅跟随第一镜。已有视频节点的画布可通过「短剧制作」直接编排，先选中视频节点可以限定范围。通过节点下载成片，或从首页「最近项目」导出项目 ZIP。

工作区会话在服务重启后失效。重新输入密码即可打开原项目。移除最近项目中的记录会保留工作区文件，目录选择器内的「删除」会操作磁盘，请谨慎使用。

### 数据与部署

- 将 `.env` 和完整数据目录单独备份。文件可能包含模型密钥、工作区文件、素材及私有配置，切勿提交到 Git。项目 ZIP 只包含所选项目的文件。
- 示例使用本机 HTTP。远程访问请在反向代理上配置 HTTPS，保留 Host 和流式响应，设置 `NAONAO_COOKIE_SECURE=true`。避免直接公开应用端口。
- 匿名使用统计默认关闭。设置和已安装的扩展可能使用其他网络服务。配置模型前请核对数据去向。

## 开发与许可

要从源码构建插件，请在仓库根目录执行以下命令。输出文件为 `plugins/deepseekHarness.tgz`。

```sh
bun install --frozen-lockfile --ignore-scripts
cd plugins/deepseekHarness
npm install --ignore-scripts --no-package-lock
bun run build
```

可运行 `bun run typecheck` 检查各工作区。需要反馈问题时请在[公开仓库](https://github.com/rongqinlie/naonao-open/issues)描述复现步骤、运行方式和脱敏后的错误信息。

项目沿用 [MIT 许可证](./LICENSE)，保留原作者 HBAI-Ltd 的版权声明。仓库中的 `@toonflow/*` 包名和文件格式来自上游。第三方素材、依赖、模型和服务各有自己的许可与使用条件。
