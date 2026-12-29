# Olobase Panel: built with Node, served by static-web-server (unprivileged,
# port 8080).
# The API address (OLOBASE_API_URL) and the path of the panel's own address
# (OLOBASE_PANEL_PATH) are set at start (docker/start.sh).

FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx ng build --configuration production

# Pinned by digest; check for a newer version before every release. 3.0 is a
# beta, but 2.x never closes idle connections (GHSA-2fch-9x9r-mxmv).
FROM joseluisq/static-web-server:3.0.0-beta.7-alpine@sha256:67a4da14783b1b8b707bb08eac31c1e741f10e76ff4b4109a5590b234817e9ad
COPY docker/sws.toml /etc/sws.toml
COPY docker/start.sh /usr/local/bin/olobase-panel
COPY --from=build /src/dist/olobase-panel/browser/ /srv/panel/
# The server may change only the two files that start.sh writes.
USER root
RUN touch /srv/panel/config.json && chown sws:sws /srv/panel/config.json /srv/panel/index.html
USER sws
EXPOSE 8080
ENTRYPOINT ["sh", "/usr/local/bin/olobase-panel"]
