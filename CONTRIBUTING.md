# Contributing to google-health-mcp

This is a small, personal-deploy MCP server: fork it, connect your own Google account, and deploy your own copy. It is not a hosted multi-user service.

## Before you start

- Read [AGENTS.md](./AGENTS.md). Its Google Health notes apply to people as well as agents.
- For anything beyond a small fix, open an issue first.
- This repository is public. Never include credentials or real health data in code, fixtures, issues or pull requests.

## Adding a data type or tool

1. Confirm the endpoint, fields, filter and limits in `lib/googlehealth/discovery-snapshot.json`.
2. Add response schemas to `lib/googlehealth/types.ts`, typing only what a tool returns, and a module next to `sleep.ts`/`steps.ts` that calls `googleHealthRequest()`.
3. If it needs a new scope, add the `.readonly` one to `GOOGLE_HEALTH_SCOPES` and note in the PR that existing users must redo the consent step.
4. Register the tool in `app/api/mcp/route.ts` with a description that says it is read-only.
5. Add tests at each layer you touched, extend `discovery.test.ts`, and update the README's tool table and tool counts.

## Checks

```bash
npm run lint && npx tsc --noEmit && npm run test && npm run build && npm run test:e2e
```

Branch off `main` and open a pull request. CI runs the same checks.
