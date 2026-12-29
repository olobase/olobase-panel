#!/bin/sh
# Starts the panel. First writes the settings of this installation to
# config.json: the API address, and the map
# tiles of the coordinate picker (OLOBASE_MAP_TILES: a {z}/{x}/{y} URL
# template, or "off"; OpenStreetMap when unset), and where the Feedback button
# sends messages (OLOBASE_FEEDBACK_URL: an address, or "off").
set -eu
url=${OLOBASE_API_URL:-http://localhost:8080}
tiles=${OLOBASE_MAP_TILES:-}
attribution=${OLOBASE_MAP_ATTRIBUTION:-}
feedback=${OLOBASE_FEEDBACK_URL:-}
# JSON string: escape backslashes and quotes.
json() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
printf '{ "server": "%s", "map_tiles": "%s", "map_attribution": "%s", "feedback": "%s" }\n' \
  "$(json "$url")" "$(json "$tiles")" "$(json "$attribution")" "$(json "$feedback")" > /srv/panel/config.json
echo "olobase-panel: API at $url"
exec static-web-server --config-file /etc/sws.toml
