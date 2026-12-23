# Atlease backend (API) image.
# The build context must be the REPOSITORY ROOT (not backend/), because the backend uses the
# shared/ folder and the root package-lock.json. Only the backend and shared are built.
#
# DigitalOcean App Platform:  Source directory "/"   Dockerfile path "backend/Dockerfile"
#                             HTTP port 8080         Health check path "/health"
# Local build (from the repo root):  docker build -f backend/Dockerfile -t atlease-backend .

FROM node:24-alpine AS build
WORKDIR /app
# Every workspace's package.json is needed so the root lockfile matches; only the
# backend's dependencies are installed.
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY shared/package.json shared/
COPY frontend/package.json frontend/
COPY mobile/package.json mobile/
RUN npm ci --workspace @atlease/backend --ignore-scripts
COPY shared shared
COPY backend backend
RUN npm run build --workspace @atlease/backend

FROM node:24-alpine
ENV NODE_ENV=production
# App Platform routes traffic to 8080 by default; it can also pass PORT itself.
ENV PORT=8080
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY shared/package.json shared/
COPY frontend/package.json frontend/
COPY mobile/package.json mobile/
RUN npm ci --workspace @atlease/backend --omit=dev --ignore-scripts && npm cache clean --force
# The build bundles shared/ into dist, so only the compiled backend is copied.
COPY --from=build /app/backend/dist backend/dist
# Fonts for receipt PDFs (Inter has the rupee sign).
COPY backend/assets backend/assets
USER node
EXPOSE 8080
CMD ["node", "backend/dist/index.js"]
