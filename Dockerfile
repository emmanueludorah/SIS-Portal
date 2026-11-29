# SIS: one container runs the server and serves the built screens.
FROM node:22-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/server ./server
COPY --from=build /app/dist ./dist
# Keep the database and uploaded photos on a persistent volume mounted at /data
ENV SIS_DB=/data/sis.db
EXPOSE 8080
CMD ["node", "server/server.js"]
