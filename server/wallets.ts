import type { DatabaseSync } from 'node:sqlite';

/**
 * Money is stored as a whole number of cents, never as a floating point number.
 * Deposits are positive and withdrawals negative.
 */
export function walletData(db: DatabaseSync) {
  return {
    wallets: db
      .prepare(`
        SELECT w.id, w.name, COALESCE(SUM(t.amount_cents), 0) AS balance_cents
        FROM wallets w LEFT JOIN transactions t ON t.wallet_id = w.id
        GROUP BY w.id ORDER BY w.id`)
      .all(),
    // Newest first.
    transactions: db.prepare('SELECT * FROM transactions ORDER BY date DESC, id DESC').all(),
  };
}

// Large enough for any personal amount, small enough that sums stay exact.
export const MAX_CENTS = 100_000_000_000_000;
