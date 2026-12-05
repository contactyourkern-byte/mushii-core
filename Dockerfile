FROM node:24-bookworm-slim

WORKDIR /app

RUN npm install --global npm@11.17.0

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY src ./src

ENV NODE_ENV=production \
    MUSHII_API_HOST=0.0.0.0 \
    MUSHII_API_PORT=8787 \
    WHATSAPP_AUTH_DIR=/data/auth

RUN mkdir -p /data/auth && chown -R node:node /data
VOLUME ["/data"]

USER node

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "const p=process.env.PORT||process.env.MUSHII_API_PORT||8787;fetch('http://127.0.0.1:'+p+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "--env-file-if-exists=.env", "src/session-portal/index.js"]
