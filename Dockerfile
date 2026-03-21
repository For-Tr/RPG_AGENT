# ──────────────────────────────────────────────────────────
# 生产镜像：复用服务器已有的 gateway 基础镜像（含 node:20-alpine）
# 部署前本地需执行：
#   npm run build:prod        （生成 dist/）
#   npm install --omit=dev    （生成 prod node_modules/）
# ──────────────────────────────────────────────────────────
FROM xidian-data-platform-gateway:latest

# 清空 gateway 自带内容，使用独立工作目录
WORKDIR /rpg

# 复制本地预构建好的产物（不在容器内运行 npm install，避免网络依赖）
COPY node_modules  ./node_modules
COPY dist          ./dist
COPY stories       ./stories
COPY src/server.js ./src/server.js
COPY package.json  ./package.json

# 故事目录挂载点
VOLUME ["/rpg/stories"]

ENV NODE_ENV=production \
    PORT=3000

EXPOSE 3000

CMD ["node", "src/server.js"]
