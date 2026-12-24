# Olobase Panel: built with Node, served by nginx (unprivileged, port 8080).
# The API address comes from OLOBASE_API_URL at start (docker/write-config.sh).

FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx ng build --configuration production

FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/write-config.sh /docker-entrypoint.d/40-olobase-config.sh
COPY --from=build /src/dist/olobase-panel/browser/ /usr/share/nginx/html/
# write-config.sh writes config.json here as the nginx user.
USER root
RUN chown -R nginx:nginx /usr/share/nginx/html
USER nginx
EXPOSE 8080
