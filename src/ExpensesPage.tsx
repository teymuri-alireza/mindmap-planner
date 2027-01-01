import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from './api.ts';
import { formatAmount, parseAmount } from './money.ts';
import type { Expenses, Transaction, Wallet } from './types.ts';

/** Today as YYYY-MM-DD in local time. */
const today = () => new Date().toLocaleDateString('en-CA');

export function ExpensesPage() {
  const [data, setData] = useState<Expenses | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [walletName, setWalletName] = useState('');
  /** Wallet whose history is shown; null shows all of them. */
  const [filter, setFilter] = useState<number | null>(null);

  // The form keeps the chosen wallet and date, to make entering several records quick.
  const [walletId, setWalletId] = useState<number | null>(null);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');

  /** Runs a change, then reloads so that balances always come from the database. */
  const run = useCallback(async (change?: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await change?.();
      setData(await api.expenses());
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    document.title = 'Expenses · Mindmap Planner';
    void run();
  }, [run]);

  const wallets = data?.wallets ?? [];
  const total = wallets.reduce((sum, w) => sum + w.balance_cents, 0);
  const target = wallets.find((w) => w.id === walletId) ?? wallets[0];
  const shownWallet = wallets.find((w) => w.id === filter);
  const history = (data?.transactions ?? []).filter((t) => !shownWallet || t.wallet_id === shownWallet.id);

  const addWallet = async (event: FormEvent) => {
    event.preventDefault();
    const name = walletName.trim();
    if (name && (await run(() => api.createWallet(name)))) setWalletName('');
  };

  const renameWallet = (wallet: Wallet) => {
    const name = window.prompt('Rename wallet', wallet.name)?.trim();
    if (name && name !== wallet.name) void run(() => api.renameWallet(wallet.id, name.slice(0, 60)));
  };

  const deleteWallet = (wallet: Wallet) => {
    if (window.confirm(`Delete the wallet "${wallet.name}" and its whole history? This cannot be undone.`)) {
      void run(() => api.deleteWallet(wallet.id));
    }
  };

  const addTransaction = async (sign: 1 | -1) => {
    if (!target) return;
    const cents = parseAmount(amount);
    if (cents === null) return setError('Enter an amount above zero, such as 25 or 1,250.50.');
    if (!date) return setError('Choose a date.');
    const added = await run(() =>
      api.createTransaction({ wallet_id: target.id, amount_cents: sign * cents, date, note: note.trim() }),
    );
    if (added) {
      setAmount('');
      setNote('');
    }
  };

  const deleteTransaction = (t: Transaction) => {
    if (window.confirm(`Delete the record of ${formatAmount(t.amount_cents)} on ${t.date}?`)) {
      void run(() => api.deleteTransaction(t.id));
    }
  };

  const money = (cents: number) => <span className={cents < 0 ? 'negative' : ''}>{formatAmount(cents)}</span>;

  return (
    <div className="expenses">
      <header className="topbar">
        <a href="/" className="button">← Back to planner</a>
        <h1>Expenses</h1>
      </header>
      {error && (
        <div className="error" role="alert">
          {error} <button onClick={() => setError('')}>Dismiss</button>
        </div>
      )}
      {data && (
        <main>
          <section className="card total">
            <h2>Total balance</h2>
            <output>{money(total)}</output>
          </section>

          <section>
            <h2>Wallets</h2>
            <div className="wallets">
              {wallets.map((wallet) => (
                <div key={wallet.id} className={`card wallet ${wallet.id === filter ? 'active' : ''}`}>
                  <button
                    className="wallet-main"
                    aria-pressed={wallet.id === filter}
                    onClick={() => {
                      setFilter(wallet.id === filter ? null : wallet.id);
                      setWalletId(wallet.id);
                    }}
                  >
                    <span>{wallet.name}</span>
                    <strong>{money(wallet.balance_cents)}</strong>
                  </button>
                  <button className="icon" onClick={() => renameWallet(wallet)} aria-label={`Rename ${wallet.name}`}>✎</button>
                  <button className="icon" onClick={() => deleteWallet(wallet)} aria-label={`Delete ${wallet.name}`}>✕</button>
                </div>
              ))}
              <form className="card new-wallet" onSubmit={addWallet}>
                <input
                  value={walletName}
                  maxLength={60}
                  placeholder="New wallet name"
                  onChange={(e) => setWalletName(e.target.value)}
                />
                <button type="submit" disabled={busy}>Add wallet</button>
              </form>
            </div>
          </section>

          {target ? (
            <section className="card">
              <h2>Deposit or withdraw</h2>
              {/* Pressing Enter must not guess between deposit and withdrawal. */}
              <form className="entry" onSubmit={(e) => e.preventDefault()}>
                <label>
                  Wallet
                  <select value={target.id} onChange={(e) => setWalletId(Number(e.target.value))}>
                    {wallets.map((w) => (
                      <option key={w.id} value={w.id}>{w.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Amount
                  <input inputMode="decimal" value={amount} placeholder="0.00" onChange={(e) => setAmount(e.target.value)} />
                </label>
                <label>
                  Date
                  <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </label>
                <label className="grow">
                  Note (optional)
                  <input value={note} maxLength={200} placeholder="What was it for?" onChange={(e) => setNote(e.target.value)} />
                </label>
                <div className="actions">
                  <button type="button" className="deposit" disabled={busy} onClick={() => void addTransaction(1)}>Deposit</button>
                  <button type="button" className="withdraw" disabled={busy} onClick={() => void addTransaction(-1)}>Withdraw</button>
                </div>
              </form>
            </section>
          ) : (
            <p className="muted">Add a wallet to start recording deposits and withdrawals.</p>
          )}

          <section className="card">
            <h2>History: {shownWallet ? shownWallet.name : 'all wallets'}</h2>
            {history.length ? (
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Wallet</th>
                    <th>Note</th>
                    <th className="number">Amount</th>
                    <th><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((t) => (
                    <tr key={t.id}>
                      <td>{t.date}</td>
                      <td>{wallets.find((w) => w.id === t.wallet_id)?.name}</td>
                      <td className="note">{t.note}</td>
                      <td className={`number ${t.amount_cents < 0 ? 'negative' : 'positive'}`}>
                        {t.amount_cents > 0 ? '+' : ''}
                        {formatAmount(t.amount_cents)}
                      </td>
                      <td>
                        <button className="icon" onClick={() => deleteTransaction(t)} aria-label="Delete record">✕</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="muted">No records yet.</p>
            )}
          </section>
        </main>
      )}
    </div>
  );
}
