FROM xidian-data-platform-gateway:latest

WORKDIR /rpg

COPY package.json package-lock.json ./

RUN npm_config_better_sqlite3_binary_host_mirror=https://registry.npmmirror.com/-/binary/better-sqlite3 \
    npm ci --omit=dev --registry=https://registry.npmmirror.com

COPY dist ./dist
COPY src  ./src

VOLUME ["/rpg/stories"]

ENV NODE_ENV=production \
    PORT=3000

EXPOSE 3000

CMD ["node", "src/server.js"]
