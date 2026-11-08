# Workspace libraries

`@andesine/sdk` (the typed API client) and `@andesine/converters` (document
converters) are MIT-licensed private workspace packages. They are not published to
npm; the Ro/Box apps depend on them with `workspace:*`.

```sh
pnpm build --filter=@andesine/sdk --filter=@andesine/converters
```

Rolldown reads each package's `rolldown.config.ts`, cleans `dist`, and bundles the
JavaScript and declarations. After a contract change, regenerate the SDK from the
repository root with `pnpm api:generate`, then commit `openapi.json` and
`src/generated/` together.
