# Olobase Panel

Control panel for [Olobase](https://github.com/olobase/olobase): a small,
wiki-like web client for browsing and editing an Olobase knowledge graph.
It uses only Olobase's public REST API.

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
`http://localhost:8080`), a write token (from `OLOBASE_TOKENS`) and the reading
language. Settings are kept in the browser's local storage. Without a token the
panel is read-only.

## Build

```sh
npx ng build            # output in dist/olobase-panel/browser
```

The output is static files; serve them from any web server.

## License

Apache-2.0, see [LICENSE](LICENSE).
