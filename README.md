# naonao · DeepSeek Harness 开源视频生成插件

在对话里描述镜头，先看分镜，再生成视频。全程无需打开终端。

<a name="deepseek-harness"></a>

## 第一步　下载插件

[**下载 naonao v1.2.1 安装包**](https://raw.githubusercontent.com/rongqinlie/naonao-open/openSource/plugins/deepseekHarness.tgz?v=1.2.1)　·　[下载 DeepSeek Harness 桌面版](https://github.com/deepseek-ai/deepseek-harness/releases)

保留 `deepseekHarness.tgz`，**无需解压**。选中文件，macOS 按 `⌥⌘C` 复制路径，Windows 右击选择「复制为路径」。

## 第二步　安装并启用

1. 打开 Harness，确认能正常对话。点击左侧 **插件**，点 **添加插件** 旁的 ▾，选 **安装第三方插件**。
2. 在 **包名或地址** 粘贴文件路径，去掉首尾引号，点 **安装**。
3. 看到「已安装」后，进入 `dsh-plugin-naonao-video` 详情。若开关关闭，点击启用，确认显示 **运行中**。

<a name="ark-setup"></a>

## 第三步　配置火山方舟

1. 在方舟[开通模型](https://ark.volcengine.com/region:cn-beijing/openManagement)，[创建专用 API Key](https://ark.volcengine.com/region:cn-beijing/apiKey) 并授权下表中的两个模型。
2. 点击 Harness 左下角头像 → **设置 → naonao 视频**，粘贴 Key。**请勿把密钥发到对话中。**
3. 点击两张卡片，从下拉菜单选择已开通的模型，点 **验证并保存**。

| 生图模型（默认） | 视频模型（默认） |
| --- | --- |
| Seedream 5.0 Flash | Seedance 2.0 Fast |

<a name="first-video"></a>

## 第四步　通过对话生成视频

选择工作区，新建会话，将权限设为 **工作区内修改**，发送下面这句话。

> 用 naonao 画一张 16:9 的海边日出分镜，白鹭站在浅水里。等我确认后，用原图作首帧，生成 6 秒的 720p 视频，镜头跟随白鹭飞向灯塔。把 MP4 保存到当前工作区。

方舟对生图和视频分别计费。核对生图请求后点 **允许一次**。查看分镜，满意后回复 **「确认，继续生成视频」**。核对视频请求并允许，完成后在工作区打开 **MP4**。

<details>
<summary>升级、连接检查和断线取片</summary>

- **升级**　等任务完成后卸载旧插件，再按第二步安装。已有环境密钥可继续使用。
- **检测连接**　只查询模型列表，不生成素材。模型可见时仍需确认已开通并授权。
- **断线取片**　方舟成片单次下载最多等待 10 分钟。若中断，回到原工作区的原会话，发送「用原视频编号查询进度，完成后取回 MP4，不要重新下单」。
- **安装包 SHA-256**　`4e5d3aad3e712637957fb589c9af8eca987e89394f09a4a36774714b62bff078`

</details>

<details>
<summary>开发者选项 · 构建插件和自托管画布</summary>

在仓库根目录运行以下命令，生成 `plugins/deepseekHarness.tgz`。

```sh
bun install --frozen-lockfile --ignore-scripts
cd plugins/deepseekHarness
npm install --ignore-scripts --no-package-lock
bun run build
```

自托管画布时，在仓库根目录复制 [环境变量示例](./.env.example) 为 `.env`。用 `openssl rand -hex 24` 分别生成工作区密码 `NAONAO_LOCAL_PASSWORD` 和独立令牌 `NAONAO_HARNESS_TOKEN`，再运行 `docker compose up -d --build --wait`。

在 [本机画布](http://127.0.0.1:3100/) 登录，打开「设置 → 媒体模型」配置供应商。在 Harness 用户目录的 `.env` 设置相同的令牌及 `NAONAO_HARNESS_URL=http://127.0.0.1:3100`，重启后通过 `naonao_video_models` 查询。自托管任务按返回的 `canvas` 路径打开画布。

</details>

[插件源码](./plugins/deepseekHarness) · [反馈问题](https://github.com/rongqinlie/naonao-open/issues) · 基于 [Toonflow](https://github.com/HBAI-Ltd/Toonflow-app) · [MIT 许可证](./LICENSE)
