import { chmod, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export const ENV_LOCAL_PATH = path.resolve(import.meta.dirname, "..", "..", ".env.local");

/** Loads .env.local if it exists; already-exported variables win. */
export function loadEnvLocal(): void {
  try {
    process.loadEnvFile(ENV_LOCAL_PATH);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
}

/** Returns `content` with KEY=value set, replacing an existing line in place. */
export function setEnvLine(content: string, key: string, value: string): string {
  const lines = content.trimEnd() === "" ? [] : content.trimEnd().split("\n");
  const index = lines.findIndex((line) => line.trimStart().startsWith(`${key}=`));
  if (index >= 0) lines[index] = `${key}=${value}`;
  else lines.push(`${key}=${value}`);
  return lines.join("\n") + "\n";
}

export async function saveToEnvLocal(
  key: string,
  value: string,
  file = ENV_LOCAL_PATH
): Promise<void> {
  let content = "";
  try {
    // writeFile's `mode` only applies to a new file, so restrict an existing one first.
    await chmod(file, 0o600);
    content = await readFile(file, "utf-8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  await writeFile(file, setEnvLine(content, key, value), { mode: 0o600 });
}
