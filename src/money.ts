/**
 * Reads an amount such as "12", "12.5" or "1,250.00" as a number of cents.
 * Returns null for anything else, including zero. A comma is only accepted as a
 * thousands separator, so that "12,50" is never mistaken for 1250.
 */
export function parseAmount(text: string): number | null {
  const match = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const cents = Number(match[1].replaceAll(',', '')) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return cents > 0 && cents <= 100_000_000_000_000 ? cents : null;
}

const format = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const formatAmount = (cents: number) => format.format(cents / 100);
