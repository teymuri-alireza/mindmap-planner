import type { Canvas } from './types.ts';

interface Props {
  canvases: Canvas[];
  current: number | null;
  onSelect: (id: number) => void;
  onAdd: () => void;
  onRename: (canvas: Canvas) => void;
  onDelete: (canvas: Canvas) => void;
}

export function CanvasTabs({ canvases, current, onSelect, onAdd, onRename, onDelete }: Props) {
  return (
    <div className="tabs">
      {canvases.map((canvas) => (
        <div key={canvas.id} className={`tab ${canvas.id === current ? 'active' : ''}`}>
          <button className="tab-name" onClick={() => onSelect(canvas.id)} onDoubleClick={() => onRename(canvas)}>
            {canvas.name}
          </button>
          {canvas.id === current && (
            <>
              <button className="icon" onClick={() => onRename(canvas)} aria-label="Rename canvas" title="Rename">✎</button>
              {canvases.length > 1 && (
                <button className="icon" onClick={() => onDelete(canvas)} aria-label="Delete canvas" title="Delete">✕</button>
              )}
            </>
          )}
        </div>
      ))}
      <button className="icon" onClick={onAdd} disabled={current === null}>+ New canvas</button>
    </div>
  );
}
