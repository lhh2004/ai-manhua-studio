# AI 漫剧全流程 —— 生产镜像
# 本项目零第三方依赖（只用 Node 内置模块），所以不需要 npm install，构建极快。
FROM node:22-bookworm-slim

# 成片合成/字幕烧制依赖 ffmpeg 与中文字体
RUN apt-get update && apt-get install -y --no-install-recommends \
      ffmpeg \
      fonts-noto-cjk \
      fonts-noto-color-emoji \
      ca-certificates \
      tzdata \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# 只拷运行必需内容（不带 node.exe / bin 里的 Windows 版 ffmpeg / 调试脚本）
COPY package.json ./
COPY server.js ./
COPY lib ./lib
COPY public ./public

ENV NODE_ENV=production \
    NO_OPEN=1 \
    PORT=8848 \
    HOST=0.0.0.0 \
    TZ=Asia/Shanghai \
    FFMPEG_PATH=/usr/bin/ffmpeg \
    FFPROBE_PATH=/usr/bin/ffprobe \
    MANJU_DATA_DIR=/app/data \
    MANJU_WORK_DIR=/app/workspace

RUN mkdir -p /app/data /app/workspace /app/data/logs \
    && useradd -m -u 10001 manju \
    && chown -R manju:manju /app/data /app/workspace
USER manju

VOLUME ["/app/data", "/app/workspace"]
EXPOSE 8848

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8848/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
