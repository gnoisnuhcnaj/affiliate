# Build untuk deploy openship. Node 22 mengikuti image build bawaan
# openship ("Install & build in node:22").
#
# Multi-stage: dependensi produksi saja yang ikut ke image final, supaya
# image tidak membawa devDependencies dan cache pnpm.

FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@latest --activate
WORKDIR /app

# --- deps -----------------------------------------------------------------
# Salin hanya file manifest dulu agar layer ini ke-cache saat kode berubah.
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

# --- build ----------------------------------------------------------------
FROM base AS build
ARG NEXT_DEPLOYMENT_ID=""
ENV NEXT_DEPLOYMENT_ID=${NEXT_DEPLOYMENT_ID}
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN node scripts/build-connector-release-bundle.mjs && pnpm build

# --- runtime --------------------------------------------------------------
FROM base AS runtime
ARG NEXT_DEPLOYMENT_ID=""
ENV NEXT_DEPLOYMENT_ID=${NEXT_DEPLOYMENT_ID}
RUN apk add --no-cache ffmpeg
ENV NODE_ENV=production

COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/connector-release ./connector-release
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml next.config.ts ./

# Drizzle butuh folder migrasi saat runtime — app menjalankan migration
# otomatis setiap start (lihat db/index.ts).
COPY drizzle ./drizzle
COPY db ./db

EXPOSE 3000
CMD ["pnpm", "start"]
