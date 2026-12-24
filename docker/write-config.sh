#!/bin/sh
# Runs before nginx starts (nginx image: /docker-entrypoint.d/). Writes the
# API address of this installation for the panel.
set -eu
url=${OLOBASE_API_URL:-http://localhost:8080}
# JSON string: escape backslashes and quotes.
esc=$(printf '%s' "$url" | sed 's/\\/\\\\/g; s/"/\\"/g')
printf '{ "server": "%s" }\n' "$esc" > /usr/share/nginx/html/config.json
echo "olobase-panel: API at $url"
