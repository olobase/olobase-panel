#!/bin/sh
# Writes src/app/core/api.gen.ts, the TypeScript types of the Olobase REST
# API, from the server's OpenAPI document. Run it when the API changes:
#
#   npm run api-types                                      # ../olobase checked out next to this one
#   npm run api-types -- http://localhost:8080/openapi.json  # a running server
#
# The generator runs through npx with a fixed version, not as a dependency:
# it needs its own TypeScript version.
set -eu
cd "$(dirname "$0")/.."
spec="${1:-../olobase/crates/olobase-server/openapi.json}"
out=src/app/core/api.gen.ts
npx --yes openapi-typescript@7.13.0 "$spec" --default-non-nullable=false --output "$out"
npx prettier --write "$out" >/dev/null
echo "$out written from $spec"
