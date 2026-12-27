import { describe, expect, it } from "vitest";
import { setEnvLine } from "./envFile";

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
