# ---- build the React app ----
FROM node:24-alpine AS build
WORKDIR /web
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# ---- serve it with nginx (unprivileged: runs as non-root on port 8080) ----
FROM nginxinc/nginx-unprivileged:stable-alpine
COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY nginx/proxy.conf nginx/security-headers.conf /etc/nginx/snippets/
COPY --from=build /web/dist /usr/share/nginx/html
EXPOSE 8080
