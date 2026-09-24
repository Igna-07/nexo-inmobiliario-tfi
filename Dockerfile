# Imagen de produccion de RENTA. Tres etapas: dependencias, build y runtime
# minimo con el build autonomo de Next (sin node_modules completos).
#
#   docker build -t renta .
#   docker run -p 3000:3000 --env-file .env.production renta
#
# Las migraciones NO corren al arrancar: se aplican antes de desplegar con
# `npx prisma migrate deploy` (ver docs/DEPLOY.md). Que cada replica migrara al
# arrancar haria que dos arranques simultaneos compitan por la misma migracion.

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npx prisma generate && npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN addgroup -S renta && adduser -S renta -G renta
COPY --from=build --chown=renta:renta /app/.next/standalone ./
COPY --from=build --chown=renta:renta /app/.next/static ./.next/static
COPY --from=build --chown=renta:renta /app/public ./public
USER renta
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "server.js"]
