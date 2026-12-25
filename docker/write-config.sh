#!/bin/sh
# Runs before nginx starts (nginx image: /docker-entrypoint.d/). Writes the
# settings of this installation for the panel: the API address, and the map
# tiles of the coordinate picker (OLOBASE_MAP_TILES: a {z}/{x}/{y} URL
# template, or "off"; OpenStreetMap when unset).
set -eu
url=${OLOBASE_API_URL:-http://localhost:8080}
tiles=${OLOBASE_MAP_TILES:-}
attribution=${OLOBASE_MAP_ATTRIBUTION:-}
# JSON string: escape backslashes and quotes.
json() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
printf '{ "server": "%s", "map_tiles": "%s", "map_attribution": "%s" }\n' \
  "$(json "$url")" "$(json "$tiles")" "$(json "$attribution")" > /usr/share/nginx/html/config.json
echo "olobase-panel: API at $url"
