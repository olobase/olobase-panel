# Olobase Panel: built with Node, served by static-web-server (unprivileged,
# port 8080).
# The API address comes from OLOBASE_API_URL at start (docker/start.sh).

FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx ng build --configuration production

# Pinned by digest; check for a newer version before every release. 3.0 is a
# beta, but 2.x never closes idle connections (GHSA-2fch-9x9r-mxmv).
FROM joseluisq/static-web-server:3.0.0-beta.6-alpine@sha256:d3c7be3a7398f072d2a01e356bb78659d56b5efeffbfa9688ee696f68aa762a6
COPY docker/sws.toml /etc/sws.toml
COPY docker/start.sh /usr/local/bin/olobase-panel
COPY --from=build /src/dist/olobase-panel/browser/ /srv/panel/
# The server may change only config.json, which start.sh writes.
USER root
RUN touch /srv/panel/config.json && chown sws:sws /srv/panel/config.json
USER sws
EXPOSE 8080
ENTRYPOINT ["sh", "/usr/local/bin/olobase-panel"]
