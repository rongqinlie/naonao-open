FROM oven/bun:1.4.3 AS builder

WORKDIR /app

# 先单独复制依赖清单：只改源码时依赖层可命中缓存，不必重新安装。
COPY package.json bun.lock ./
COPY patches ./patches
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/asr/package.json packages/asr/package.json
COPY packages/assets/package.json packages/assets/package.json
COPY packages/extScaffold/package.json packages/extScaffold/package.json
COPY packages/ffmpeg/package.json packages/ffmpeg/package.json
COPY packages/file/package.json packages/file/package.json
COPY packages/i18n/package.json packages/i18n/package.json
COPY packages/mcp/package.json packages/mcp/package.json
COPY packages/modelIcons/package.json packages/modelIcons/package.json
COPY packages/nodeScaffold/package.json packages/nodeScaffold/package.json
COPY packages/nodeShared/package.json packages/nodeShared/package.json
COPY packages/providers/package.json packages/providers/package.json
COPY packages/teamScaffold/package.json packages/teamScaffold/package.json
COPY packages/toolScaffold/package.json packages/toolScaffold/package.json
COPY packages/nodes/audioGenerationNode/package.json packages/nodes/audioGenerationNode/package.json
COPY packages/nodes/audioNode/package.json packages/nodes/audioNode/package.json
COPY packages/nodes/director3dNode/package.json packages/nodes/director3dNode/package.json
COPY packages/nodes/frameAnalysisNode/package.json packages/nodes/frameAnalysisNode/package.json
COPY packages/nodes/imageGenerationNode/package.json packages/nodes/imageGenerationNode/package.json
COPY packages/nodes/imageNode/package.json packages/nodes/imageNode/package.json
COPY packages/nodes/textNode/package.json packages/nodes/textNode/package.json
COPY packages/nodes/videoGenerationNode/package.json packages/nodes/videoGenerationNode/package.json
COPY packages/nodes/videoNode/package.json packages/nodes/videoNode/package.json
COPY packages/tools/askUser/package.json packages/tools/askUser/package.json
COPY packages/tools/assetOperator/package.json packages/tools/assetOperator/package.json
COPY packages/tools/browser/package.json packages/tools/browser/package.json
COPY packages/tools/canvas/package.json packages/tools/canvas/package.json
COPY packages/tools/ffmpeg/package.json packages/tools/ffmpeg/package.json
COPY packages/tools/sandbox/package.json packages/tools/sandbox/package.json
COPY packages/tools/skillOperator/package.json packages/tools/skillOperator/package.json
COPY packages/tools/webFetch/package.json packages/tools/webFetch/package.json
COPY packages/tools/webSearch/package.json packages/tools/webSearch/package.json
COPY packages/tools/workspace/package.json packages/tools/workspace/package.json
COPY packages/teams/storyboardTeam/package.json packages/teams/storyboardTeam/package.json
COPY packages/ext/canvasNode/package.json packages/ext/canvasNode/package.json
COPY packages/ext/image/package.json packages/ext/image/package.json
COPY packages/ext/md/package.json packages/ext/md/package.json
COPY packages/ext/media/package.json packages/ext/media/package.json
COPY packages/ext/txt/package.json packages/ext/txt/package.json

RUN bun install --frozen-lockfile --ignore-scripts

COPY . .

RUN bun run build:server

FROM oven/bun:1.4.3 AS runtime

WORKDIR /app

RUN apt-get -o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o APT::Update::Error-Mode=any update \
    && DEBIAN_FRONTEND=noninteractive apt-get -o Acquire::Retries=3 -o Acquire::http::Timeout=30 install -y --no-install-recommends ca-certificates ffmpeg \
    && rm -rf /var/lib/apt/lists/*

# 构建产物自包含：build/server 带有所需的 node_modules 外部包，无需源码与工作区依赖。
COPY --from=builder --chown=root:bun /app/build ./build

# 适配器构建时使用私有权限，运行用户只需读取构建产物。
RUN chmod -R g+rX,go-w build \
    && mkdir -p data \
    && chown -R bun:bun data

ENV NODE_ENV=production
ENV TOONFLOW_DATA_DIR=/app/data

USER bun
EXPOSE 3000

CMD ["bun", "--no-install", "build/server/index.js"]
