# Olobase Panel

Control panel for [Olobase](https://github.com/olobase/olobase): a wiki-like
web client for browsing, editing and querying an Olobase knowledge graph.
It uses only Olobase's public REST API. Try it in the
[live demo](https://demo.olobase.org).

Built with Angular and Angular CDK, with plain CSS.

## Development

```sh
npm ci
npx ng serve            # http://localhost:4200
```

The panel talks to an Olobase server from the browser, so the server must allow
the panel's origin:

```sh
OLOBASE_CORS_ORIGINS=http://localhost:4200 olobase
```

Open **Settings** in the panel to set the server URL (default
`http://localhost:8080`) and the reading language; they are kept in the
browser's local storage. To edit, sign in or enter an API key as the token. Otherwise the
panel is read-only.

## API types

`src/app/core/api.gen.ts` holds the TypeScript types of the REST API. It is
generated from the server's OpenAPI document; do not edit it. When the API
changes, write it again and fix what no longer compiles:

```sh
npm run api-types                                         # from ../olobase
npm run api-types -- http://localhost:8080/openapi.json   # from a running server
```

`src/app/core/models.ts` gives the types the names the panel uses.

## Docker

The image builds the panel and serves it with
[static-web-server](https://static-web-server.net) on port 8080. The API
address is given at start and written to `config.json`:

```sh
docker run -p 8081:8080 -e OLOBASE_API_URL=https://data.example.org ghcr.io/olobase/olobase-panel
```

To build the image yourself: `docker build -t olobase-panel .`

Under a path of another site (`https://example.org/olobase/`), also set
`OLOBASE_PANEL_PATH=/olobase/` and let the reverse proxy take that path away.

The Olobase setup wizard (`setup.sh` in the olobase repository) installs
it for you. A server chosen in the panel's Settings overrides
`config.json` for that browser.

## Build

```sh
npx ng build            # output in dist/olobase-panel/browser
```

The output is static files; serve them from any web server.

## License

Apache-2.0, see [LICENSE](LICENSE).
