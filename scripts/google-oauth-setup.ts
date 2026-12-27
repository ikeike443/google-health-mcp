#!/usr/bin/env tsx
// One-time interactive consent for the Google Health API (see README's
// "Setup"). Run on your own machine with `npm run google:oauth-setup` after
// setting GOOGLE_HEALTH_CLIENT_ID/GOOGLE_HEALTH_CLIENT_SECRET in .env.local.
// Prints a Google consent URL, receives the redirect on localhost, and writes
// GOOGLE_HEALTH_REFRESH_TOKEN to .env.local. Never prints the token itself,
// and never runs as part of the deployed server or CI.
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { ENV_LOCAL_PATH, loadEnvLocal, saveToEnvLocal } from "./lib/envFile";
import { buildConsentUrl, exchangeCode, readCallback } from "./lib/googleConsent";

const PORT = 8787;
const REDIRECT_URI = `http://localhost:${PORT}/callback`;

/** Resolves with the authorization code from the first request to /callback. */
function waitForCode(state: string, onListening: () => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", REDIRECT_URI);
      if (url.pathname !== "/callback") {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8", connection: "close" });
      res.end("Received. You can close this tab and go back to the terminal.");
      server.close();
      try {
        resolve(readCallback(url, state));
      } catch (err) {
        reject(err);
      }
    });
    server.on("error", reject);
    server.listen(PORT, "localhost", onListening);
  });
}

async function main() {
  loadEnvLocal();
  const clientId = process.env.GOOGLE_HEALTH_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_HEALTH_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error(
      "Set GOOGLE_HEALTH_CLIENT_ID and GOOGLE_HEALTH_CLIENT_SECRET in .env.local first (see README's \"Setup\")."
    );
  }

  const params = {
    clientId,
    redirectUri: REDIRECT_URI,
    state: randomBytes(16).toString("hex"),
    codeVerifier: randomBytes(32).toString("base64url"),
  };
  const code = await waitForCode(params.state, () => {
    console.log("Open this URL in a browser on this machine, and sign in with the Google account");
    console.log(`that holds your Fitbit data:\n\n  ${buildConsentUrl(params)}\n`);
    console.log(`Waiting for the redirect to ${REDIRECT_URI} ...`);
  });

  const refreshToken = await exchangeCode(code, { ...params, clientSecret });
  await saveToEnvLocal("GOOGLE_HEALTH_REFRESH_TOKEN", refreshToken);
  console.log(`\nDone. Wrote GOOGLE_HEALTH_REFRESH_TOKEN to ${ENV_LOCAL_PATH}.`);
  console.log("Set the same value in Vercel (`vercel env add GOOGLE_HEALTH_REFRESH_TOKEN`), then redeploy.");
}

main().catch((err) => {
  console.error("\nSetup failed:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
