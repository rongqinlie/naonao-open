# naonao · DeepSeek Harness 开源视频生成插件

在 DeepSeek Harness 桌面版里描述一个镜头，先让 **Seedream 5.0 Flash** 画出分镜，确认画面后，再让 **Seedance 2.0 Fast** 用这张图作为首帧生成视频。插件把一张 JPG 和一条 MP4 保存到你选的本地文件夹。

**[下载插件 v1.1.0](https://raw.githubusercontent.com/rongqinlie/naonao-open/openSource/plugins/deepseekHarness.tgz)** · [已安装，开始配置方舟](#ark-setup) · [已配置，直接复制对话](#first-video) · [中断后取片](#recover-video) · [插件源码](./plugins/deepseekHarness) · [MIT 许可证](./LICENSE)

| 你想做什么 | 需要准备什么 |
| --- | --- |
| 用 AI 生成分镜图和视频 | 能正常对话的 Harness 桌面版、已开通的两个火山方舟模型和一个专用 API Key。按下方步骤操作即可，无需部署服务 |
| [在本机预演分镜](#本地分镜预演) | 文字或已有图片。输出无声图文短片，不调用生图或视频模型 |
| [使用其他视频供应商或编辑画布](#接入视频模型和画布) | 可选的 naonao 自托管服务。方舟直连的结果保存在本地，不会自动创建画布 |

<a name="deepseek-harness"></a>

## 安装插件

已安装 `dsh-plugin-naonao-video` **1.1.0** 的用户可直接跳到[配置方舟](#ark-setup)。

1. 安装 [DeepSeek Harness 桌面版](https://github.com/deepseek-ai/deepseek-harness/releases)，打开一次，按应用引导配置对话模型，确认能正常聊天。然后**完全退出应用**，macOS 按 `⌘Q`。
2. [下载 deepseekHarness.tgz](https://raw.githubusercontent.com/rongqinlie/naonao-open/openSource/plugins/deepseekHarness.tgz) 到「下载」文件夹，保留原包，无需解压。也可以在 GitHub 打开 [插件包](./plugins/deepseekHarness.tgz)，点击 **Download raw file**。请使用这个 `.tgz` 文件，仓库的 ZIP 包用于查看源码。
3. 按系统选择下面一组命令。首次安装需要联网获取依赖。命令使用桌面版自带的工具，安装目标是 `desktop`。若文件名或位置不同，请相应调整路径。

**macOS**　将应用放在「应用程序」目录，打开「终端」，复制执行以下命令。

```sh
dsh="/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh"
"$dsh" plugin --profile desktop add "$HOME/Downloads/deepseekHarness.tgz" --ignore-scripts
"$dsh" plugin --profile desktop list
```

<details>
<summary>Windows 桌面版安装命令</summary>

在包含 DeepSeek Harness 可执行文件的安装目录打开 PowerShell。按[官方桌面版目录结构](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/desktop/README.zh.md)使用随附的 `dsh.cmd`。

```powershell
$dsh = ".\resources\runtime\cli\bin\dsh.cmd"
& $dsh plugin --profile desktop add "$HOME\Downloads\deepseekHarness.tgz" --ignore-scripts
& $dsh plugin --profile desktop list
```

</details>

列表中应有 `dsh-plugin-naonao-video`。安装后请保留下载的包，完成下方密钥配置再启动应用。本版已在 macOS 的 DeepSeek Harness 桌面版 `0.2.3-alpha.2` 上通过真实对话生成分镜图和视频。

<details>
<summary>升级、卸载、校验安装包和 Web 版安装</summary>

- **升级**　如果之前从同一路径安装过旧包，先完全退出桌面版，在原命令中把 `add` 和后面的全部参数替换为 `remove dsh-plugin-naonao-video`，再执行上面的安装和列表命令，避免继续加载旧代码。仅卸载时执行移除命令即可。重新打开应用后生效。
- **校验**　在 macOS 运行 `shasum -a 256 "$HOME/Downloads/deepseekHarness.tgz"`。v1.1.0 安装包的 SHA-256 为 `dc7bd932c04e77af06c102b24eefd668f8343b90fc78bd5359b530162bcfbf7f`。
- **Web 版**　在下载目录使用已安装的 `dsh` 执行 `dsh plugin --profile web add "$PWD/deepseekHarness.tgz" --ignore-scripts`，随后重启对应的配置。使用其他配置时把 `web` 换成实际名称。参见 [Harness 插件文档](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.zh.md)。

</details>

<a name="ark-setup"></a>

## 一次性配置火山引擎方舟

Harness 的对话模型负责理解你的要求和调用插件。图片和视频由你的火山方舟账号生成并分别计费。已有 DeepSeek 对话权限的用户仍需配置方舟。

### 1. 开通两个模型

登录[火山方舟控制台](https://console.volcengine.com/ark)，选择北京区域（`cn-beijing`）和本次使用的资源项目，打开「[开通管理](https://console.volcengine.com/ark/region%3Acn-beijing/docs/activation-management) → 模型 → 视觉模型」。按下表搜索，逐个确认状态为「已开通」。

| 用途 | 模型 | 插件 v1.1.0 使用的 Model ID |
| --- | --- | --- |
| 文字生成一张分镜图 | [Seedream 5.0 Flash](https://console.volcengine.com/ark/region%3Acn-beijing/docs/image-generation-api) | `doubao-seedream-5-0-flash-260915` |
| 用分镜图作为首帧生成视频 | [Seedance 2.0 Fast](https://console.volcengine.com/ark/region%3Acn-beijing/docs/create-video-generation-task-api) | `doubao-seedance-2-0-fast-260128` |

开通前请核对[模型价格](https://console.volcengine.com/ark/region%3Acn-beijing/docs/model-pricing)和 [Seedance 开通条件](https://docs.volcengine.com/docs/ark/seedance-model-activation-usage-and-refund?lang=zh)。按方舟当前规则，开通期间余额中最多 200 元可能暂不可提现。首次体验建议先做一张图、一个短镜头，并在方舟设置用量上限。

### 2. 创建一个专用 API Key

在同一资源项目进入「[API Key 管理](https://console.volcengine.com/ark/region%3Acn-beijing/docs/manage-api-keys) → 创建 API Key」。建议命名为 `naonao`，选择「自定义权限 → Model ID」，只勾选表中两个模型。创建后复制这一个 Key，下一步把它保存在本机。

### 3. 把 Key 写入 Harness 用户配置

完全退出 Harness。插件从启动进程的环境变量或 Harness 用户目录的 `.env` 读取密钥。macOS 默认路径为 `~/.dsh/.env`，Windows 为 `%USERPROFILE%\.dsh\.env`。若已自定义 `DSH_HOME`，请打开该目录下的 `.env`。

**macOS**　在终端执行以下命令。它会保留已有配置，并用文本编辑器打开文件。

```sh
mkdir -p "$HOME/.dsh"
(umask 077 && touch "$HOME/.dsh/.env")
chmod 600 "$HOME/.dsh/.env"
nano "$HOME/.dsh/.env"
```

**Windows**　在 PowerShell 执行 `notepad "$HOME\.dsh\.env"`。若提示新建，确认文件名为 `.env`，保存时不要附加 `.txt`。

在文件中新增下面一行，把等号右侧全部替换为刚复制的方舟 API Key。如果变量已存在，直接修改原行，保留其他配置。无需填模型 ID、接入点或服务地址。

```dotenv
NAONAO_ARK_API_KEY=替换为你的方舟专用密钥
```

使用 nano 时按 `Control+O`、回车保存，再按 `Control+X` 退出。**重新打开 DeepSeek Harness**，修改密钥后也要完全退出再启动。

> 请勿把 Key 发进对话、写到项目目录、提交到 Git 或展示在截图里。插件会向方舟发送生图提示词，生成视频时还会发送视频提示词和你选中的首帧。请先确认素材可以上传。

<a name="first-video"></a>

## 在对话中生成第一条视频

在桌面版点击「添加工作区」，选择一个可写的本地文件夹，例如 `coastDemo`。点击「新建会话」，选择支持工具调用的对话模型，把权限设为「工作区内修改」。下面三段话**在同一个会话里依次发送**，每次等上一轮完成。示例会生成一条带环境声的 6 秒横屏视频。

### 第 1 轮　只查模型

```text
请只调用 naonao_video_models，列出火山方舟的生图模型和视频模型。
核对能否看到 Seedream 5.0 Flash 和 Seedance 2.0 Fast，告诉我各自的模型 ID。
不要读取配置文件，不要生成图片或视频。
```

检查结果里的 `imageModels` 是否包含 Seedream、`models` 是否包含 Seedance，二者的 `providerId` 都应为 `volcengineArk`。列表表示账号可见的模型，实际生成还需要模型已开通且 Key 已获授权。若缺少任意一个，先看[常见问题](#ark-help)。

### 第 2 轮　生成一张分镜图，停下来选画面

```text
用 naonao_generate_image 调用火山方舟的 Seedream 5.0 Flash。
请求编号 requestId 用 coast01Frame，画幅 16:9，只生成一张分镜图。
清晨的海滩，一只白鹭立在浅水里，翅膀微张。低机位，逆光勾亮羽毛，
远处右侧有一座红白灯塔。写实电影摄影，画面中不要文字。
把 JPG 保存到当前工作区，告诉我 file、尺寸和 sha256。等我确认，先不要生成视频。
```

核对授权框里的模型、画幅和请求编号，再点「允许一次」。成功后按 `file` 打开工作区里的 `.jpg`，检查主体、构图和光线。若要重画，明确要求再生成一张，并用新编号，例如 `coast02Frame`。每次重画都可能产生费用。

### 第 3 轮　让分镜动起来，直至取回 MP4

```text
我确认使用 coast01Frame 的分镜原图。用 naonao_generate_video 调用火山方舟的
Seedance 2.0 Fast，requestId 用 coast01Video。只提交一次，使用 singleImage 模式，
把上一轮返回的 file 作为 images 里唯一的首帧。16:9，720p，6 秒，generateAudio=true。
白鹭迎风起飞，脚尖掠过水面，带起几滴水。镜头平稳跟随它飞向灯塔，
保留海浪声和扇动翅膀的声音，无配乐。不要使用本地渲染。
提交后只用 naonao_video_status 查询 coast01Video，每次 waitSeconds 设为 40。
运行中就继续查询，成功后告诉我 MP4 的 file 和 taskId，并比对首帧与分镜图的摘要。
如果失败或接单状态不明，停下来告诉我原因，不要再次提交。
```

1. 再次核对授权框，确认模型为 Seedance 2.0 Fast、上传 **1 张图**、时长 **6 秒**、分辨率 **720p**，再点「允许一次」。
2. `state=running` 表示任务已提交。记下 `requestId` 和方舟返回的 `taskId`。取片由 `naonao_video_status` 完成。
3. 看到 `state=succeeded` 和 `file` 后，在工作区按 `file` 给出的文件名打开 MP4 即可播放。视频回执的 `firstFrameSha256` 应与分镜图的 `sha256` 一致，这可以确认提交的是选中的原图。视频文件本身另有一个 `sha256`。

**已有首帧时**，把图片放到工作区，例如 `images/scene.jpg`。跳过第 2 轮，把第 3 轮的图片来源改为「只用工作区的 `images/scene.jpg` 作首帧」，选用相同画幅和新的请求编号即可。

<details>
<summary>熟悉流程后，怎样用一句话发起新镜头？</summary>

下面是一条独立的新镜头，会另行计费。平时只需描述画面和动作，让 Harness 处理工具参数，保留看图确认和分次授权。

> 用 naonao 直连火山方舟做一条 6 秒、720p 的竖屏视频。先查模型，用 Seedream 5.0 Flash 画一张 9:16 的分镜，雨后巷口，一只橘猫蹲在蓝色屋檐下。等我确认图片后，用这张原图作为首帧，让 Seedance 2.0 Fast 生成橘猫伸懒腰、抖落水珠的镜头。每步只提交一次，用原视频编号查到完成，把 MP4 保存到工作区。遇到错误就停下来。

</details>

<a name="recover-video"></a>

### 断线或重启后继续取片

回到**原工作区和原目录**，保留原文件和 Harness 配置。重开会话也可以。将下面的编号换成提交视频时使用的 `requestId`，不要填生图编号或平台的 `taskId`。

```text
只调用 naonao_video_status 查询原视频 coast01Video，waitSeconds 设为 40。
如果仍在运行就继续查，成功后把 MP4 保存到原工作区，告诉我文件位置。
如果找不到回执或任务失败就停下，禁止再调用生成工具。
```

方舟[视频下载链接有效期为 24 小时](https://console.volcengine.com/ark/region%3Acn-beijing/docs/get-video-generation-task-api)，请及时取片。已保存在本地的文件可继续播放。如果生图没有返回结果，或视频没有拿到回执，先去方舟核对用量和任务记录。关闭对话不会自动撤销已提交的任务。

<a name="ark-help"></a>

## 方舟直连常见问题

| 现象 | 如何处理 |
| --- | --- |
| 对话找不到 `naonao_generate_image` | 确认安装在 `desktop`、插件版本是 1.1.0。完全退出应用再重开并新建会话。旧包可按上方升级步骤重装 |
| 只看到 `local: true`，或没有方舟模型 | `local` 表示可在本机预演。核对用户目录中的 `.env`、变量拼写和启动环境，项目目录里的 `.env` 不生效。修改后重启 |
| 返回 HTTP 401、403 或 404 | 401 先检查 Key 是否有效。403 或 404 先核对资源项目、模型开通状态、两个 Model ID 的授权以及 Key 的访问限制 |
| 找不到图片，或首帧尺寸不符 | 使用当前工作区内的相对路径和正斜杠。仅限单张 JPG、PNG 或 WebP，最大 8 MB、1600 万像素，每边 300 至 6000 像素，画幅与视频一致 |
| 想做竖屏、无声或更长的视频 | 生图和视频同时选 `9:16`，也支持 `16:9`、`1:1`。时长可选 4 至 15 秒的整数，支持 480p、720p。无声时用 `generateAudio=false`，这也是默认值 |
| 相同编号对应的参数或图片已变 | 复查原任务用原编号。确认要另做一版时才用新编号。`requestId` 长 1 至 64 个字符，仅限英文字母、数字、下划线和连字符，首字符为字母或数字 |
| 想停止正在生成的方舟视频 | 到方舟控制台核对原任务。插件的取消和主动恢复功能仅适用于自托管服务 |

## 本地分镜预演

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
| `naonao_video_models` | 查询分镜模型 `imageModels`、视频模型 `models`、模式、时长和分辨率 |
| `naonao_generate_image` | 使用方舟 Seedream 生成一张 JPEG 分镜图，将返回的 `file` 放入视频工具的 `images` |
| `naonao_generate_video` | 方舟直连使用一张首帧图。自托管服务按模型能力支持文生视频、单图、首尾帧或多图参考，最多 4 张图 |
| `naonao_video_status` | 在原工作区按 `requestId` 复查，完成后校验并保存视频。仅在 `interrupted` 且 `resumable` 为真时使用 `resume` |
| `naonao_cancel_video` | 仅停止自托管任务，已接单的供应商仍可能计费。方舟直连任务请到方舟控制台管理 |

## 接入视频模型和画布

这一步可选。连接后，Harness 负责发起和跟踪任务，naonao 服务负责调用视频供应商，并将分镜图、提示词和视频节点保存在画布里。

1. [部署配套服务](#部署配套服务)。另用 `openssl rand -hex 24` 生成专用令牌，填入服务端 `.env` 的 `NAONAO_HARNESS_TOKEN`。令牌必须与工作区密码不同，留空时所有 Harness 接口关闭。修改后重启服务，使用 Compose 时重新创建容器。
2. 在 Harness 的用户配置 `$DSH_HOME/.env`（通常是 `~/.dsh/.env`）中设置同一个 `NAONAO_HARNESS_TOKEN` 和服务地址 `NAONAO_HARNESS_URL`，重启 Harness。Compose 默认地址为 `http://127.0.0.1:3100`，直接启动 Bun 时为 `http://127.0.0.1:3000`。远程地址只接受 HTTPS 站点根地址。插件只从进程环境和用户配置读取这两个值，不从对话工作区的 `.env` 读取。
3. 在 naonao 的「设置 → 媒体模型」添加并配置视频供应商。回到 Harness，让它调用 `naonao_video_models`。当 `connected` 为 `true` 且 `models` 包含目标模型时，即可使用该模型。

**用 AI 生成新画面**　如果已有支持文生视频的供应商，可以直接在 Harness 中描述想要的镜头。

> 先用 naonao_video_models 查找支持文生视频的模型。我要拍一段清晨的海岸，镜头贴着浪花缓慢向前，远处的灯塔逐渐清晰。列出可用的模型、时长和分辨率，等我确认后再用 naonao_generate_video 提交，镜头编号 coastStudio01。用 naonao_video_status 取回成片，告诉我视频和画布的位置。

**用已有图片验证画布流程**　可在服务端选择「本地运镜」。它用 FFmpeg 将单张图缓慢推进或拉远，无需外部供应商。将一张分镜图放到 Harness 工作区，命名为 `scene.png`，然后发送下面这段话。

> 先用 naonao_video_models 查询模型。用 localMotion 的 slowZoom 做镜头 sunrise01，使用 singleImage 模式，图片为 scene.png，画幅 16:9，720p，4 秒，提示词「缓慢拉远」。提交后用原编号查询直到完成，给我成片和画布的路径。

视频令牌允许调用已配置的付费视频模型。请仅在可信的个人实例中使用，勿将它发送到对话、提交到仓库或填入共享项目。提交、主动恢复和取消会请求 Harness 授权。提交前请核对目标供应商、提示词、素材和费用。模型密钥保存在 naonao 服务端。

每个新镜头指定一个独立的 `requestId`，使用 1 至 64 位字母、数字、下划线或连字符，首字符为字母或数字。连接中断时保留原工作区和原编号，先复查，避免重复计费。成片最大 100 MB，同名异内容的文件不会被覆盖。需要修改镜头时，可[打开插件画布](#打开插件画布或新建项目)继续编辑。

## 部署配套服务

仅在需要自托管视频服务或编辑画布时部署。使用方舟直连或本地预演时可以跳过本节。配套服务基于 [Toonflow](https://github.com/HBAI-Ltd/Toonflow-app) 开发，包含 Web 画布和独立服务端，使用工作区密码登录。同一实例共享项目、素材、密钥和插件，需要隔离时请为每位用户分配独立的服务、端口和数据目录。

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
