# Frontend: React build served by nginx; /api is proxied to the backend container.
FROM node:20-bookworm-slim AS build
ARG NPM_REGISTRY=https://registry.npmjs.org
WORKDIR /app
COPY TestTools-admin/package.json TestTools-admin/package-lock.json ./
RUN npm config set registry "$NPM_REGISTRY" && npm ci --no-audit --no-fund
COPY TestTools-admin/ ./
# Same-origin API: the browser calls /api/..., nginx forwards it to the api container.
ENV REACT_APP_API_URL=/api \
    GENERATE_SOURCEMAP=false \
    NODE_OPTIONS=--max-old-space-size=4096
RUN npm run build

FROM nginx:1.27-alpine
LABEL project=testtools
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/build /usr/share/nginx/html
EXPOSE 80
