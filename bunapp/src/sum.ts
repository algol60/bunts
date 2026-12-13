/**
 * Parsing and adding logic, kept separate from the CLI so it can be tested
 * without spawning a process.
 */

/** Thrown when the user passes something that is not a number. */
export class UsageError extends Error {}

/**
 * Turn command-line arguments into numbers.
 *
 * Accepts anything JavaScript's `Number()` understands: `42`, `-1.5`, `1e3`.
 * A bare `--` separator (which some package managers leave in `argv`) is skipped.
 *
 * @throws {UsageError} if an argument is not a finite number.
 */
export function parseNumbers(args: readonly string[]): number[] {
  const numbers: number[] = [];

  for (const arg of args) {
    if (arg === "--") continue;

    const value = arg.trim() === "" ? Number.NaN : Number(arg);
    if (!Number.isFinite(value)) {
      throw new UsageError(`not a number: ${JSON.stringify(arg)}`);
    }
    numbers.push(value);
  }

  return numbers;
}

/** Add up the numbers. */
export function sum(numbers: readonly number[]): number {
  return numbers.reduce((total, value) => total + value, 0);
}

/**
 * Format a sum for humans.
 *
 * Binary floating point means `0.1 + 0.2` is `0.30000000000000004`; that is
 * noise, not a result anybody asked for. For non-integers in the range where
 * 15 significant digits are still exact-ish, round the noise away. Integers
 * and huge values are printed as-is, and `String()` gives us the shortest
 * round-trippable representation of whatever is left.
 */
export function formatSum(total: number): string {
  if (!Number.isFinite(total)) {
    throw new UsageError("the sum is not a finite number");
  }

  if (Number.isInteger(total) || Math.abs(total) >= 1e15) {
    return String(total);
  }

  return String(Number(total.toPrecision(15)));
}
