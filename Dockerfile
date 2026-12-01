# Web preview of Hive Atlas (the game itself runs on Reddit via Devvit).
FROM node:22-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund --loglevel=error
COPY . .
RUN npm run build:web

FROM node:22-slim
WORKDIR /app
COPY --from=build /src/web ./
ENV PORT=8080 NODE_ENV=production
EXPOSE 8080
CMD ["node", "server.mjs"]
