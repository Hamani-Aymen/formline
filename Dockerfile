# syntax=docker/dockerfile:1

FROM node:26.15.1-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS client-build

WORKDIR /client

COPY client/package.json client/package-lock.json ./
RUN npm ci

COPY client/ ./
RUN npm run build

FROM node:26.15.1-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS build

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY server/package.json server/package-lock.json ./
RUN npm ci

COPY server/ ./
ENV DATABASE_URL="postgresql://formline:formline@127.0.0.1:5432/formline"
RUN npx prisma generate && npm run build && npm prune --omit=dev

FROM node:26.15.1-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS runtime

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# The built Angular app; the server serves it from ./client (see server/src/index.ts).
COPY --from=client-build /client/dist/formline/browser ./client
# The Prisma CLI is present in this image only because `prisma` is an optional peer of
# `@prisma/client`, so `npm prune --omit=dev` keeps it. That is accidental, not a deliberate
# migration path. Observed in this image: `prisma migrate status` fails because OpenSSL is not
# installed and the non-root user cannot write the engine files under node_modules. Production
# migration delivery is decided separately.
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/prisma7.config.ts ./prisma7.config.ts

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then((response) => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/src/index.js"]
