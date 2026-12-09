import { useEffect, useState, type FormEvent } from "react";
import { api, type BoardListItem } from "../api/client";
import { formatDateTime } from "../format";

/** Home screen: open an existing whiteboard or start a new one. */
export function BoardPicker({ onOpen }: { onOpen: (boardId: string) => void }) {
  const [boards, setBoards] = useState<BoardListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    api.listBoards().then(setBoards, (cause: Error) => setError(cause.message));
  }, []);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setIsCreating(true);
    setError(null);
    try {
      const view = await api.createBoard({ name: name.trim(), description: description.trim() || undefined });
      onOpen(view.board.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't create the whiteboard.");
      setIsCreating(false);
    }
  };

  return (
    <main className="picker">
      <header className="picker__header">
        <h1>Whiteboards</h1>
        <p>Describe how a piece of work gets done. An AI reviewer will ask about anything that's unclear before it is handed over to be built.</p>
      </header>

      {error && (
        <p className="picker__error" role="alert">
          {error}
        </p>
      )}

      <section className="picker__panel">
        <h2>Start a new whiteboard</h2>
        <form className="picker__form" onSubmit={(event) => void create(event)}>
          <div className="field">
            <label htmlFor="new-board-name">What is the process called?</label>
            <input id="new-board-name" value={name} placeholder="e.g. Receiving imported goods" onChange={(event) => setName(event.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="new-board-description">What is it for? (optional)</label>
            <textarea id="new-board-description" rows={2} value={description} onChange={(event) => setDescription(event.target.value)} />
          </div>
          <button type="submit" className="button button--primary" disabled={!name.trim() || isCreating}>
            {isCreating ? "Creating…" : "Create whiteboard"}
          </button>
        </form>
      </section>

      <section className="picker__panel">
        <h2>Open a whiteboard</h2>
        {boards === null && !error && <p className="muted">Loading…</p>}
        {boards?.length === 0 && <p className="muted">No whiteboards yet.</p>}
        <ul className="picker__list">
          {boards?.map((board) => (
            <li key={board.id}>
              <button type="button" className="picker__board" onClick={() => onOpen(board.id)}>
                <span className="picker__board-name">{board.name}</span>
                <span className="muted">Last changed {formatDateTime(board.updatedAt)}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
