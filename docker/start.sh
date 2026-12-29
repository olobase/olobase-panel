#!/bin/sh
# Starts the panel. First writes the settings of this installation to
# config.json: the API address, and the map
# tiles of the coordinate picker (OLOBASE_MAP_TILES: a {z}/{x}/{y} URL
# template, or "off"; OpenStreetMap when unset), and where the Feedback button
# sends messages (OLOBASE_FEEDBACK_URL: an address, or "off").
# Then the path of the panel's address (OLOBASE_PANEL_PATH: "/olobase/" for
# https://example.org/olobase/; empty when it has its own address) goes into
# the <base> of index.html.
set -eu
url=${OLOBASE_API_URL:-http://localhost:8080}
tiles=${OLOBASE_MAP_TILES:-}
attribution=${OLOBASE_MAP_ATTRIBUTION:-}
feedback=${OLOBASE_FEEDBACK_URL:-}

# "olobase", "/olobase" and "/olobase/" are all "/olobase/".
path=$(printf '%s' "${OLOBASE_PANEL_PATH:-}" | sed 's|^/*||; s|/*$||')
case "/$path/" in
  *[!A-Za-z0-9._~/-]* | */./* | */../* | ?*//?*)
    echo "olobase-panel: OLOBASE_PANEL_PATH must be a path like /olobase/, not \"$OLOBASE_PANEL_PATH\"" >&2
    exit 1 ;;
esac
base=/${path:+$path/}
index=/srv/panel/index.html
html=$(sed "s|<base href=\"[^\"]*\">|<base href=\"$base\">|" "$index")
printf '%s\n' "$html" > "$index"

# JSON string: escape backslashes and quotes.
json() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
printf '{ "server": "%s", "map_tiles": "%s", "map_attribution": "%s", "feedback": "%s" }\n' \
  "$(json "$url")" "$(json "$tiles")" "$(json "$attribution")" "$(json "$feedback")" > /srv/panel/config.json
echo "olobase-panel: at $base, API at $url"
exec static-web-server --config-file /etc/sws.toml
