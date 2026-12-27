#!/usr/bin/env tsx
// Dumps raw Google Health API responses to ./out, to check lib/googlehealth/*
// against a real account. Bypasses the response schemas on purpose, so
// anything they ignore is still visible. Read-only.
//
// The output is your real health data: ./out is gitignored, and it must never
// be committed or pasted into an issue.
//
// Usage (after `npm run google:oauth-setup`): npm run probe
import { mkdir, writeFile } from "node:fs/promises";
import { z } from "zod";
import { addDays, toCivilDate } from "../lib/googlehealth/date";
import { googleHealthRequest, type GoogleHealthRequest } from "../lib/googlehealth/request";
import { loadEnvLocal } from "./lib/envFile";

const OUT_DIR = new URL("../out/", import.meta.url);

async function dump(file: string, request: GoogleHealthRequest): Promise<unknown> {
  const data = await googleHealthRequest(request, z.unknown());
  await writeFile(new URL(file, OUT_DIR), JSON.stringify(data, null, 2), { mode: 0o600 });
  console.log(`wrote out/${file}`);
  return data;
}

async function main() {
  loadEnvLocal();
  await mkdir(OUT_DIR, { recursive: true });

  const sleep = (await dump("sleep_reconcile.json", {
    path: "users/me/dataTypes/sleep/dataPoints:reconcile",
    query: { pageSize: "5" },
  })) as { dataPoints?: { dataPointName?: string }[] };

  // Does the id from `reconcile` work with `get`? get_sleep_session relies on it.
  const id = sleep.dataPoints?.[0]?.dataPointName?.split("/").at(-1);
  if (id) {
    await dump("sleep_get.json", {
      path: `users/me/dataTypes/sleep/dataPoints/${encodeURIComponent(id)}`,
    });
  } else {
    console.log("no dataPointName in the reconcile response; skipped the single-session get");
  }

  const today = new Date().toISOString().slice(0, 10);
  await dump("steps_daily.json", {
    path: "users/me/dataTypes/steps/dataPoints:dailyRollUp",
    body: {
      range: {
        start: { date: toCivilDate(addDays(today, -6)) },
        end: { date: toCivilDate(addDays(today, 1)) },
      },
      windowSizeDays: 1,
    },
  });
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
