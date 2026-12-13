import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { formatSum, parseNumbers, sum, UsageError } from "../src/sum.ts";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

function run(...args: string[]) {
  const result = Bun.spawnSync({
    cmd: [process.execPath, CLI, ...args],
    stdout: "pipe",
    stderr: "pipe",
  });

  return {
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
}

describe("parseNumbers", () => {
  test("parses integers, decimals, negatives and exponents", () => {
    expect(parseNumbers(["1", "-2", "3.5", "1e3", "-2.5e-2"])).toEqual([
      1, -2, 3.5, 1000, -0.025,
    ]);
  });

  test("ignores a bare -- separator", () => {
    expect(parseNumbers(["--", "1", "2"])).toEqual([1, 2]);
  });

  test("rejects text, empty strings and non-finite values", () => {
    for (const bad of ["one", "", " ", "Infinity", "NaN", "1px", "0x"]) {
      expect(() => parseNumbers([bad])).toThrow(UsageError);
    }
  });
});

describe("sum", () => {
  test("adds numbers", () => {
    expect(sum([1, 2, 3])).toBe(6);
    expect(sum([])).toBe(0);
  });

  test("keeps floating point noise out of the output", () => {
    expect(sum([0.1, 0.2])).toBe(0.30000000000000004);
    expect(formatSum(sum([0.1, 0.2]))).toBe("0.3");
  });

  test("prints integers and large values unchanged", () => {
    expect(formatSum(sum([1, 2, 3]))).toBe("6");
    expect(formatSum(-0.5)).toBe("-0.5");
    expect(formatSum(1e21)).toBe("1e+21");
    expect(formatSum(123456789012345)).toBe("123456789012345");
  });
});

describe("cli", () => {
  test("prints the sum", () => {
    const result = run("1", "2", "3");
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe("6\n");
    expect(result.stderr).toBe("");
  });

  test("handles decimals and negative numbers", () => {
    const result = run("-2.5", "0.5");
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe("-2\n");
  });

  test("accepts everything after -- (npm passes it through)", () => {
    const result = run("--", "4", "5");
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe("9\n");
  });

  test("explains usage errors on stderr and exits non-zero", () => {
    const result = run("1", "two");
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain('bunapp: not a number: "two"');
  });

  test("prints usage when given no numbers", () => {
    const result = run();
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("Usage: bunapp <number...>");
  });

  test("--help succeeds", () => {
    const result = run("--help");
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Usage: bunapp <number...>");
  });
});

describe("packaging", () => {
  // A CRLF in the shebang ("#!/usr/bin/env bun\r") breaks execution on Linux
  // and macOS, and npm/bun publish the working tree exactly as it is on disk.
  test("entrypoint has a LF-only bun shebang", () => {
    const source = readFileSync(CLI, "utf8");
    expect(source.startsWith("#!/usr/bin/env bun\n")).toBe(true);
    expect(source.includes("\r\n")).toBe(false);
  });
});
