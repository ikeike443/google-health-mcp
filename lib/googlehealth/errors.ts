/**
 * Thrown by anything in lib/googlehealth/* on an API-level or
 * transport-level failure. Messages are shown to the MCP caller as-is, so
 * they must never contain a token or client secret.
 */
export class GoogleHealthApiError extends Error {
  readonly httpStatus?: number;

  constructor(message: string, opts?: { httpStatus?: number }) {
    super(message);
    this.name = "GoogleHealthApiError";
    this.httpStatus = opts?.httpStatus;
  }
}
