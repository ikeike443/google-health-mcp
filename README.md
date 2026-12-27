# google-health-mcp

![CI](https://github.com/ikeike443/google-health-mcp/actions/workflows/ci.yml/badge.svg)

A personal, **read-only** remote MCP (Model Context Protocol) server that lets Claude read your sleep and step data from the [Google Health API](https://developers.google.com/health), the successor to the Fitbit Web API. Runs on Vercel. Sibling project to [hevy-fitness-mcp](https://github.com/ikeike443/hevy-fitness-mcp) and [fatsecret-mcp](https://github.com/ikeike443/fatsecret-mcp): one MCP server per product, sharing the same Claude-facing auth pattern.

## License

[MIT](./LICENSE)

## Status

Implemented against Google's official discovery document, but **not yet verified against a real account**. Tests use synthetic data only. See "Manual verification" for what to check first.

## Tools exposed

All read-only.

| Tool | Description |
|---|---|
| `list_sleep_sessions` | Sleep sessions, newest first, optionally within a date range: start/end, minutes asleep/awake, minutes per stage, sleep type, main sleep or nap. Paginated (`limit`/`cursor`, up to 25 per page). |
| `get_latest_sleep` | Full detail for the most recent main sleep, including the stage timeline. The recording device is available only from `get_sleep_session`. |
| `get_sleep_session` | Full detail for one session by `sessionId`, including the recording device. |
| `get_daily_steps` | Total steps per day for a date range of up to 90 days. |

How to read the results:

- A sleep session's `date` is the day you **woke up**. The API can filter sleep only by end time.
- Times are in your local time when they were recorded.
- `null` or a missing day means Google's response had no value. That can mean no data, but Google also leaves out values that are false and may leave out 0, so treat `null` as unknown.
- Two gaps are filled in because the rest of the session settles them: when only one of `isMainSleep` and `isNap` was sent and it is true, the other is `false`; and in `minutesByStage` of a processed `STAGES` session with at least one stage listed, a stage Google left out is `0`. An empty `minutesByStage` means the stages are unknown. `stagesSummary` stays as Google sent it.
- `type` decides which stages a session has: `STAGES` has DEEP/LIGHT/REM/AWAKE, `CLASSIC` (often naps) has ASLEEP/RESTLESS/AWAKE.
- Data from several sources is already merged by Google (`reconcile` for sleep, `dailyRollUp` for steps), so nothing is double-counted.

There is no cache: every call reads live data, and nothing is stored on the server.

## Two authentication layers

```
Claude  <──①── this server  ──②──>  Google Health API
```

**① Claude ↔ this server.** Claude sends `Authorization: Bearer <MCP_BEARER_TOKEN>` on every request. Because custom request headers aren't available on every Claude account, the server also runs a minimal OAuth 2.1 authorization server (`/api/oauth/authorize`, `/api/oauth/token`), so Claude's standard OAuth Client ID/Secret fields work too. See `lib/oauth.ts` for the reasoning and trade-offs.

**② This server ↔ Google.** You approve access once in a browser. The server keeps the resulting refresh token in an environment variable and exchanges it for short-lived access tokens (`lib/googlehealth/auth.ts`). It requests two scopes:

- `https://www.googleapis.com/auth/googlehealth.sleep.readonly`
- `https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly` (steps)

The second scope covers other activity data as well; Google has no steps-only scope. This server reads only steps with it.

## Setup

### 1. Google Cloud

Google's own guide: [Set up Google Cloud and OAuth](https://developers.google.com/health/setup). Console labels may change.

1. Create a project in the [Google Cloud console](https://console.cloud.google.com/) and enable the **Google Health API**.
2. Configure the OAuth consent screen (user type **External** for a personal Gmail account). Add the two scopes above, and add the Google account that holds your Fitbit data as a test user.
3. Create an OAuth client of type **Web application**, with the authorized redirect URI `http://localhost:8787/callback`.
4. Put the client ID and secret in `.env.local`:
   ```bash
   npm install
   cp .env.example .env.local   # fill in GOOGLE_HEALTH_CLIENT_ID / GOOGLE_HEALTH_CLIENT_SECRET
   ```

### 2. One-time consent

```bash
npm run google:oauth-setup
```

Open the printed URL on the same machine, sign in, and leave **every** permission ticked. The script writes `GOOGLE_HEALTH_REFRESH_TOKEN` to `.env.local`.

### Avoiding the 7-day expiry

While the OAuth app's publishing status is **Testing**, Google expires refresh tokens after 7 days, and every tool then fails with `invalid_grant`. To avoid repeating the consent step every week, change the status to **In production**, then run the script again.

Health scopes may be subject to Google's app verification. An unverified app shows a warning screen during consent. Whether a single-user app can stay unverified in production has not been confirmed for this project; check what the console tells you before relying on it.

### 3. Claude-facing secrets

`MCP_BEARER_TOKEN`, `OAUTH_CLIENT_ID` and `OAUTH_CLIENT_SECRET` can all be derived from one master passphrase, so losing the stored values isn't a disaster:

```bash
derive() {
  if [ -z "$MASTER_PASSPHRASE" ]; then
    printf "Master passphrase: "
    read -rs MASTER_PASSPHRASE
    echo
  fi
  echo -n "$1" | openssl dgst -sha256 -hmac "$MASTER_PASSPHRASE" -hex | awk '{print $2}'
}

derive "google-health-mcp:bearer-token"        # → MCP_BEARER_TOKEN
derive "google-health-mcp:oauth-client-id"     # → OAUTH_CLIENT_ID
derive "google-health-mcp:oauth-client-secret" # → OAUTH_CLIENT_SECRET
```

The labels aren't secret; the passphrase is. This doesn't apply to the `GOOGLE_HEALTH_*` values, which come from Google.

## Local development

```bash
npm run dev
```

Smoke test:

```bash
curl -X POST http://localhost:3000/api/mcp \
  -H "Authorization: Bearer $MCP_BEARER_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

This should return the 4 tools above. A missing or wrong token should get `401`.

## Testing

Three layers, all run in CI, none needing real credentials:

```bash
npm run test        # unit + integration (vitest), with fetch mocked
npm run build
npm run test:e2e    # starts a real `next start` server and calls it over HTTP
```

- **Unit** (`lib/**/*.test.ts`, `scripts/lib/*.test.ts`): Claude-facing auth and security logging, Google token refresh, the retry rules, date handling, each data type, the consent flow, and a check of this server's assumptions against the API snapshot.
- **Integration** (`test/integration/`): the real route handlers and Google Health client together, with only `fetch` mocked.
- **E2E** (`test/e2e/`): the production build over real HTTP: auth, `tools/list`, OAuth metadata, and a full authorization-code + PKCE round trip.

### Refreshing the API snapshot

`lib/googlehealth/discovery-snapshot.json` is Google's discovery document with sorted keys:

```bash
curl -s 'https://health.googleapis.com/$discovery/rest?version=v4' \
  | python3 -c 'import json,sys; print(json.dumps(json.load(sys.stdin), indent=2, sort_keys=True, ensure_ascii=False))' \
  > lib/googlehealth/discovery-snapshot.json
npm run test
```

## Manual verification

Run once against your own account after setup, and again after changing `lib/googlehealth/*`. `npm run probe` writes raw API responses to `./out/` (gitignored). That is your real health data, so never commit or share it.

1. `npm run probe` finishes, and writes `sleep_get.json`. This confirms that an id from the sleep list also works for fetching one session.
2. `sleep_reconcile.json` is ordered newest first. `get_latest_sleep` relies on this if you have more than 25 sessions.
3. `list_sleep_sessions` for a known week matches the Fitbit / Google Health app, including the first and last day of the range.
4. `get_latest_sleep` returns last night's sleep with matching stage totals, not a nap.
5. `get_daily_steps` for the past week matches the app. Check how a day without data is returned.
6. Check whether Google leaves out zeros in step counts. Find a day the app shows as 0 steps and check whether the raw response contains `"0"` or leaves the value out. Then update the `get_daily_steps` description and "How to read the results" to match. (Already confirmed for sleep: false flags and stages with no time are left out.)

## Environment variables

| Variable | Purpose |
|---|---|
| `GOOGLE_HEALTH_CLIENT_ID` / `GOOGLE_HEALTH_CLIENT_SECRET` | OAuth client from your Google Cloud project |
| `GOOGLE_HEALTH_REFRESH_TOKEN` | Written by `npm run google:oauth-setup` |
| `MCP_BEARER_TOKEN` | Shared secret required on every request; also the access token this server's OAuth flow issues |
| `OAUTH_CLIENT_ID` / `OAUTH_CLIENT_SECRET` | Credentials for this server's own OAuth authorization server |
| `OAUTH_ALLOWED_REDIRECT_HOSTS` | Optional. Hosts `/api/oauth/authorize` may redirect to. Defaults to `claude.ai,claude.com` |
| `SECURITY_ALERT_WEBHOOK_URL` | Optional. Slack or Discord webhook for authentication failures |

## Security logging and alerting

Every authentication failure on layer ① is logged as one line of JSON to `stderr` (visible in Vercel's function logs), and also sent to `SECURITY_ALERT_WEBHOOK_URL` if set. Events never include the token, secret or code being checked. See `lib/securityAlert.ts`.

## Deploy

1. `vercel link`
2. `vercel env add` for each required variable above (Production and Preview).
3. Connect this repository in the Vercel dashboard to deploy on push to `main`, or run `vercel --prod`.

After replacing `GOOGLE_HEALTH_REFRESH_TOKEN`, redeploy so the running server picks it up.

## Connect to Claude

Add the connector from claude.ai or the desktop app; it then works on mobile too.

1. Settings → Connectors → Add custom connector.
2. Name: `Google Health`. URL: `https://<your-deployment>/api/mcp`.
3. If your account offers request headers, add `Authorization: Bearer <MCP_BEARER_TOKEN>`. Otherwise open Advanced settings and enter `OAUTH_CLIENT_ID` / `OAUTH_CLIENT_SECRET`.
4. Save. Claude should list the 4 tools above.

Try: 「昨日の睡眠はどうだった？」 or 「先週の歩数を教えて」.
