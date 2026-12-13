#!/usr/bin/env bun
/**
 * bunapp — print the sum of the numbers given on the command line.
 *
 *   bunx bunapp 1 2 3  ->  6
 */

import { formatSum, parseNumbers, sum, UsageError } from "./sum.ts";

const USAGE = `Usage: bunapp <number...>

Print the sum of the numbers given on the command line.

Examples:
  bunx bunapp 1 2 3        # 6
  bunx bunapp -2.5 0.5     # -2
  bunx bunapp 1e3 0.1 0.2  # 1000.3

Options:
  -h, --help               Show this help and exit`;

function main(argv: readonly string[]): number {
  const args = argv.slice(2);

  if (args.includes("-h") || args.includes("--help")) {
    console.log(USAGE);
    return 0;
  }

  if (args.length === 0) {
    console.error(USAGE);
    return 2;
  }

  try {
    const total = sum(parseNumbers(args));
    console.log(formatSum(total));
    return 0;
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(`bunapp: ${error.message}`);
      console.error(`Try 'bunapp --help' for usage.`);
      return 1;
    }
    throw error;
  }
}

// Set the exit code instead of calling process.exit() so pending stdout writes
// are flushed on every platform.
process.exitCode = main(process.argv);
