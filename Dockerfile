# syntax=docker/dockerfile:1

# ---- Build: Vite bundle (browser) + Node server ---------------------------
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .

# Microsoft Entra ID sign-in is baked into the bundle at build time (Vite).
# Defaults: the Catalyst App Registration "catalyst-nps-ie-workbench" (client
# and tenant ids are public identifiers, not secrets; no client secret is used).
ARG VITE_AZURE_AD_CLIENT_ID=ad3f3ec9-1c66-4adc-89aa-424e80d1c084
ARG VITE_AZURE_AD_TENANT_ID=21942f3d-edf7-4805-9a5b-e03d208249c5
ARG VITE_AZURE_AD_REDIRECT_URI=
ENV VITE_AZURE_AD_CLIENT_ID=$VITE_AZURE_AD_CLIENT_ID \
    VITE_AZURE_AD_TENANT_ID=$VITE_AZURE_AD_TENANT_ID \
    VITE_AZURE_AD_REDIRECT_URI=$VITE_AZURE_AD_REDIRECT_URI

# Unit tests gate the image build.
RUN npm test && npm run build && npm run build:server

# ---- Runtime: Node server (static app + /api on Azure SQL) -----------------
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=8080 STATIC_DIR=/app/dist

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-server ./dist-server

# Runtime settings (App Service / Catalyst environment variables):
#   SQL_USER, SQL_PASSWORD (secret)  — required
#   SQL_SERVER, SQL_DATABASE, AZURE_AD_CLIENT_ID, AZURE_AD_TENANT_ID — have defaults
USER node
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1

CMD ["node", "dist-server/index.mjs"]
