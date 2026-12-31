import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';

interface Props {
  onExport: () => Promise<void>;
  /** Resolves to a summary of what was imported, or null if the user cancelled. */
  onImport: (file: File) => Promise<string | null>;
  onClose: () => void;
}

// Add an entry here, and a matching section below, for each new settings category.
const categories = [{ id: 'data', label: 'Data' }] as const;

export function SettingsDialog({ onExport, onImport, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<(typeof categories)[number]['id']>('data');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed?: boolean }>({ text: '' });

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  const run = async (action: () => Promise<string | null | void>) => {
    setBusy(true);
    setMessage({ text: '' });
    try {
      setMessage({ text: (await action()) ?? '' });
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : String(e), failed: true });
    }
    setBusy(false);
  };

  const chooseFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // Allows choosing the same file again.
    if (file) void run(() => onImport(file));
  };

  return (
    // "nokey" stops Delete and Backspace from reaching the canvas behind the dialog.
    <dialog ref={dialog} className="settings nokey" onClose={onClose} aria-labelledby="settings-title">
      <header>
        <h2 id="settings-title">Settings</h2>
        <button onClick={() => dialog.current?.close()} aria-label="Close settings">✕</button>
      </header>
      <div className="settings-body">
        <nav>
          {categories.map((c) => (
            <button key={c.id} className={c.id === category ? 'active' : ''} onClick={() => setCategory(c.id)}>
              {c.label}
            </button>
          ))}
        </nav>
        {category === 'data' && (
          <section>
            <h3>Export</h3>
            <p>Save all canvases, tasks, areas, links, wallets and money records to a JSON file.</p>
            <button disabled={busy} onClick={() => void run(onExport)}>Export data</button>

            <h3>Import</h3>
            <p>
              Add the tasks from a JSON file to their canvases. Missing canvases are created, and repeated titles
              are numbered (title-2). Existing tasks are not changed. Money records already present are skipped.
            </p>
            <button disabled={busy} onClick={() => fileInput.current?.click()}>Import from file…</button>
            <input ref={fileInput} type="file" accept=".json,application/json" onChange={chooseFile} hidden />

            <p role="status" className={message.failed ? 'failed' : 'result'}>
              {busy ? 'Working…' : message.text}
            </p>
          </section>
        )}
      </div>
    </dialog>
  );
}
