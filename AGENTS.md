<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Repository instructions

These instructions apply to the primary agent and every subagent. `CLAUDE.md` references this file; keep the shared workflow and repository-specific guidance here as the single source of truth. Keep this content outside the Next.js managed block above.

## Workflow

Use a feature branch and a pull request for changes. Do not commit directly to `main` or merge a PR unless the user explicitly asks.

Every time you open a PR as part of the current task, automatically run the following subagent cycle without waiting to be asked:

1. Spawn a review subagent to read this file, inspect the PR diff and CI, and post a GitHub PR review with findings first. Use inline comments for actionable findings with the correct diff path and line. The reviewer must not edit code. Do not invent findings or create repetitive comments merely to fill a review.
2. After the reviewer finishes, spawn a separate fix subagent to read this file and the review, assess each finding, make necessary fixes on the same PR branch, run relevant checks, and push the changes. If no fixes are needed, report that result without making unnecessary changes or rerunning unchanged checks.
3. Repeat with a new review subagent and a separate fix subagent for a second cycle. Recheck the current diff and CI; address any remaining findings. Reuse valid check results when the code has not changed.
4. Stop after at most two cycles, summarize findings, fixes, checks, and unresolved issues, and ask the user how to proceed. Do not start a third cycle or merge automatically. If a required credential, permission, or external service blocks progress, complete independent work and report the blocker rather than retrying indefinitely.

Explicit user instructions override this default for the relevant PR, including requests to review only, hold off on fixes, or use a different cycle limit.

For a review-only request about a PR that already existed before the current task, post findings first and wait for the user's instruction before fixing or pushing. Do not apply the automatic fix cycle unless the user asks for it.

## Google Health-specific notes

- **Source of truth**: `lib/googlehealth/discovery-snapshot.json` is a checked-in copy of Google's official discovery document. Confirm paths, field names, filter syntax and limits there before changing `lib/googlehealth/*`; don't rely on memory of the old Fitbit Web API, which differs. README's "Refreshing the API snapshot" has the command. `discovery.test.ts` checks this server's assumptions against it.
- **Read-only by design.** Only the two `.readonly` scopes in `lib/googlehealth/auth.ts` are requested. A new data type may need another scope; adding one means the user must redo the consent step, so say so in the PR.
- **Two unrelated OAuth layers.** `lib/auth.ts`/`lib/oauth.ts` with `MCP_BEARER_TOKEN`/`OAUTH_CLIENT_*` authenticate Claude to this server. `lib/googlehealth/auth.ts` with `GOOGLE_HEALTH_*` authenticates this server to Google. Don't conflate them.
- Token refresh and retries live only in `lib/googlehealth/auth.ts` and `request.ts`; tools and data-type modules must go through `googleHealthRequest()`.
- **Sleep dates are wake-up dates**, because the API can filter sleep only by end time. Use `reconcile`, not `list`, for sleep, and `dailyRollUp` for steps: summing raw records from several sources double-counts.
- Never turn a missing value into `0` or `false` by default. Return `null`, meaning unknown: Google leaves out `false`, and stages with no time, so a missing field can be either "no data" or a real zero/false. The only exceptions are the two cases in `present.ts` where the rest of the record settles it (`toSleepFlags`, `toMinutesByStage`).
- **This repository is public.** Never commit credentials, `out/` (raw probe output), or real health data, including in fixtures, PR descriptions and review comments. Fixtures in `test/fixtures/` are synthetic. Tool output must not include the numeric Health user id that Google embeds in resource names.
- Never run `npm run probe` or the README's manual verification in CI.
- Keep this server separate from hevy-fitness-mcp, fatsecret-mcp and inbody-read-mcp: one MCP server per product.
