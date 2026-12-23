# naonao

naonao 是基于 [Toonflow](https://github.com/HBAI-Ltd/Toonflow-app) 开发的 Web 画布和短剧创作工具。可以用节点组织文本、图片和视频，连接参考素材，在服务器保存项目并导出 ZIP。

这个版本面向个人自托管，使用工作区密码登录。项目、素材、密钥和插件由同一实例共享。需要隔离时请为每位用户分配独立的服务、端口和数据目录。本仓库提供 Web 和独立服务端，不包含桌面及移动端发行包。

**剧本 → 角色与分镜 → 分镜图 → 视频 → 成片**。导入、拆分、编辑和编排都可以离线完成。AI 设计、生图和生视频使用你配置的供应商，费用以所选服务为准。

## 第一次运行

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

## 创建第一个项目

1. 点击首页右上角的「登录」，输入工作区密码。访客也可以先浏览首页，点击创作入口时会弹出登录框。
2. 点击「新建画布创作」，在服务器工作区新建文件夹，进入文件夹后点击「选择此目录」。空目录会初始化一张画布。建议每个项目单独使用一个文件夹。
3. 打开「设置」，在「文本模型」中添加供应商、协议、接口地址、密钥和模型 ID。在「媒体模型」中配置图像和视频供应商。只安装可信的适配器和插件。暂时没有模型也可以继续建画布。

## 在画布上制作短片

1. **剧本**　在画布打开「短剧制作」，粘贴正文、选取已有的文本节点，或导入 DOCX、TXT、Markdown。每次最多 10 MB 和 10 万字。
2. **角色与分镜**　点击「拆分镜头」，确认场景、原文、人物、画幅、时长、构图和运镜。可手动修改或选择文本模型设计。每次最多创建 60 镜。创建节点会保留原剧本，图像、视频和成片节点之间的连线可继续调整。
3. **分镜图**　先用一镜核对人物和风格，再在「成片编排」中补齐需要的分镜图。使用角色参考时，将图片节点连接到目标节点。
4. **视频**　检查每个节点的引用、时长、模型能力与费用，再逐镜或按顺序提交。停止排队后，已提交的任务仍可能计费。断线后先复查原任务，缺少凭据时请向供应商核对接单情况。
5. **成片**　在「成片编排」中预览、调整顺序，全部视频就绪后选择「合成 MP4」。合成由服务端 FFmpeg 完成，画幅跟随第一镜。已有视频节点的画布可通过「短剧制作」直接编排，先选中视频节点可以限定范围。通过节点下载成片，或从首页「最近项目」导出项目 ZIP。

工作区会话在服务重启后失效。重新输入密码即可打开原项目。移除最近项目中的记录会保留工作区文件，目录选择器内的「删除」会操作磁盘，请谨慎使用。

## 数据与部署

- 将 `.env` 和完整数据目录单独备份。文件可能包含模型密钥、工作区文件、素材及私有配置，切勿提交到 Git。项目 ZIP 只包含所选项目的文件。
- 示例使用本机 HTTP。远程访问请在反向代理上配置 HTTPS，保留 Host 和流式响应，设置 `NAONAO_COOKIE_SECURE=true`。避免直接公开应用端口。
- 匿名使用统计默认关闭。设置和已安装的扩展可能使用其他网络服务。配置模型前请核对数据去向。

## 开发与许可

可运行 `bun run typecheck` 检查各工作区。需要反馈问题时请在[公开仓库](https://github.com/rongqinlie/naonao-open/issues)描述复现步骤、运行方式和脱敏后的错误信息。

项目沿用 [MIT 许可证](./LICENSE)，保留原作者 HBAI-Ltd 的版权声明。仓库中的 `@toonflow/*` 包名和文件格式来自上游。第三方素材、依赖、模型和服务各有自己的许可与使用条件。
