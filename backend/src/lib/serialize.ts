import { Prisma } from '@prisma/client';

/**
 * Money is DECIMAL in Postgres and a Prisma.Decimal in JS. JSON has no decimal
 * type, so we convert at the API boundary — and ONLY at the boundary. All
 * arithmetic upstream of this stays in Decimal so cents never drift.
 */
export function decimalToNumber(value: Prisma.Decimal | number | string): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return Number(value);
  return value.toNumber();
}

/** Recursively converts Prisma.Decimal values to numbers and Dates to ISO strings. */
export function serialize<T>(input: T): unknown {
  if (input === null || input === undefined) return input;

  if (Prisma.Decimal.isDecimal(input)) return (input as Prisma.Decimal).toNumber();
  if (input instanceof Date) return input.toISOString();
  if (Array.isArray(input)) return input.map((item) => serialize(item));

  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      // Never let a password hash escape, whatever the caller selected.
      if (key === 'passwordHash') continue;
      out[key] = serialize(value);
    }
    return out;
  }

  return input;
}
