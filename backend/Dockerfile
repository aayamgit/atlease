# Atlease backend image (DigitalOcean App Platform or any Docker host).
# Build from the repository root, because the backend uses the shared/ package:
#   docker build -f backend/Dockerfile -t atlease-backend .

FROM node:24-alpine AS build
WORKDIR /app
# Every workspace's package.json is needed so the root lockfile matches; only the
# backend's dependencies are installed.
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY shared/package.json shared/
COPY frontend/package.json frontend/
COPY admin/package.json admin/
COPY mobile/package.json mobile/
RUN npm ci --workspace @atlease/backend --ignore-scripts
COPY shared shared
COPY backend backend
RUN npm run build --workspace @atlease/backend

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY shared/package.json shared/
COPY frontend/package.json frontend/
COPY admin/package.json admin/
COPY mobile/package.json mobile/
RUN npm ci --workspace @atlease/backend --omit=dev --ignore-scripts && npm cache clean --force
# The build bundles shared/ into dist, so only the compiled backend is copied.
COPY --from=build /app/backend/dist backend/dist
USER node
EXPOSE 4000
CMD ["node", "backend/dist/index.js"]
