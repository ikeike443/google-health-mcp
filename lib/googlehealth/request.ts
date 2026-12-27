import { z } from "zod";
import { dropAccessToken, getAccessToken } from "./auth";
import { GoogleHealthApiError } from "./errors";

const API_BASE = "https://health.googleapis.com/v4/";
const RETRY_DELAY_MS = 500;

export interface GoogleHealthRequest {
  /** Path below /v4/, e.g. "users/me/dataTypes/sleep/dataPoints:reconcile". */
  path: string;
  query?: Record<string, string | undefined>;
  /** When set, the request is a POST with this JSON body; otherwise a GET. */
  body?: unknown;
}

function buildUrl({ path, query }: GoogleHealthRequest): string {
  const url = new URL(API_BASE + path);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, value);
  }
  return url.toString();
}

async function send(request: GoogleHealthRequest, token: string): Promise<Response> {
  const hasBody = request.body !== undefined;
  try {
    return await fetch(buildUrl(request), {
      method: hasBody ? "POST" : "GET",
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json",
        ...(hasBody ? { "content-type": "application/json" } : {}),
      },
      body: hasBody ? JSON.stringify(request.body) : undefined,
      // Personal health data: never let Next's Data Cache store it.
      cache: "no-store",
    });
  } catch (err) {
    throw new GoogleHealthApiError(
      `Network error calling the Google Health API: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

/** Google's standard error body: { error: { code, message, status } }. */
async function toApiError(res: Response): Promise<GoogleHealthApiError> {
  const body = (await res.json().catch(() => null)) as {
    error?: { message?: string; status?: string };
  } | null;
  const status = body?.error?.status ? ` ${body.error.status}` : "";
  // Resource names in Google's messages can embed the numeric Health user id.
  const message = body?.error?.message
    ? `: ${body.error.message.replace(/users\/\d+/g, "users/me")}`
    : "";
  const hint =
    res.status === 403
      ? " (check that the Google Health API is enabled in your Google Cloud project, and that both scopes were granted — re-run `npm run google:oauth-setup` if not)"
      : "";
  return new GoogleHealthApiError(
    `Google Health API error: HTTP ${res.status}${status}${message}${hint}`,
    { httpStatus: res.status }
  );
}

/**
 * Makes one authenticated Google Health API call and validates the response.
 * The only place auth and retries live. At most one retry in total:
 *
 *  - 401 → drop the cached access token, refresh, retry.
 *  - 429 / 503 → wait briefly, retry.
 *  - Anything else fails immediately with Google's own message (user id redacted).
 */
export async function googleHealthRequest<S extends z.ZodType>(
  request: GoogleHealthRequest,
  schema: S
): Promise<z.output<S>> {
  let token = await getAccessToken();
  let res = await send(request, token);

  if (res.status === 401) {
    dropAccessToken(token);
    token = await getAccessToken();
    res = await send(request, token);
  } else if (res.status === 429 || res.status === 503) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    res = await send(request, token);
  }

  if (!res.ok) throw await toApiError(res);

  const parsed = schema.safeParse(await res.json().catch(() => undefined));
  if (!parsed.success) {
    throw new GoogleHealthApiError(
      `Unexpected Google Health API response shape: ${z.prettifyError(parsed.error)}`
    );
  }
  return parsed.data;
}
