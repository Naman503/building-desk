# syntax=docker/dockerfile:1
# Build from the repository root: docker build -f apps/portal/Dockerfile .
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/portal/package.json apps/portal/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --filter @building-desk/portal...
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/portal apps/portal
RUN pnpm --filter @building-desk/portal build
# Compressed once here at the highest level, so nginx serves the stored .gz instead of
# compressing the same files for every visitor.
RUN find apps/portal/dist -type f \( -name '*.js' -o -name '*.css' -o -name '*.svg' -o -name '*.html' \) \
      -size +1k -exec gzip -9 -k {} \;

FROM nginx:1.30-alpine
# A template: nginx's entrypoint fills in ${API_UPSTREAM} (only variables that are set).
COPY apps/portal/nginx.conf /etc/nginx/templates/default.conf.template
ENV API_UPSTREAM=api:3000
COPY --from=build /repo/apps/portal/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1/healthz || exit 1
