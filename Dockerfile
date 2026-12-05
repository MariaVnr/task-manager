FROM node:24-slim
LABEL org.opencontainers.image.source="https://github.com/MariaVnr/task-manager"

ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

COPY src ./src
COPY migrations ./migrations
COPY scripts ./scripts
COPY docker-entrypoint.sh ./
RUN sed -i '1s/^\xEF\xBB\xBF//; s/\r$//' docker-entrypoint.sh && chmod +x docker-entrypoint.sh

ARG GIT_SHA=unknown
ENV GIT_SHA=$GIT_SHA

USER node
EXPOSE 3000
ENTRYPOINT ["sh", "docker-entrypoint.sh"]
COPY does-not-exist.txt ./
