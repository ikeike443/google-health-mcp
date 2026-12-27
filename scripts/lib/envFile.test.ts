import { chmod, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { saveToEnvLocal, setEnvLine } from "./envFile";

describe("setEnvLine", () => {
  it("replaces an existing value in place and leaves the rest alone", () => {
    expect(setEnvLine("# note\nA=1\nTOKEN=old\nTOKEN_2=x\n", "TOKEN", "new")).toBe(
      "# note\nA=1\nTOKEN=new\nTOKEN_2=x\n"
    );
  });

  it("appends when missing, including to an empty file", () => {
    expect(setEnvLine("A=1\n\n", "TOKEN", "t")).toBe("A=1\nTOKEN=t\n");
    expect(setEnvLine("", "TOKEN", "t")).toBe("TOKEN=t\n");
  });
});

describe("saveToEnvLocal", () => {
  let dir: string;
  let file: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "env-file-test-"));
    file = path.join(dir, ".env.local");
  });
  afterEach(() => rm(dir, { recursive: true }));

  const mode = async () => (await stat(file)).mode & 0o777;

  it("makes an existing file readable only by its owner", async () => {
    await writeFile(file, "A=1\n");
    await chmod(file, 0o644);
    await saveToEnvLocal("TOKEN", "t", file);
    expect(await readFile(file, "utf-8")).toBe("A=1\nTOKEN=t\n");
    expect(await mode()).toBe(0o600);
  });

  it("creates a missing file readable only by its owner", async () => {
    await saveToEnvLocal("TOKEN", "t", file);
    expect(await readFile(file, "utf-8")).toBe("TOKEN=t\n");
    expect(await mode()).toBe(0o600);
  });
});
