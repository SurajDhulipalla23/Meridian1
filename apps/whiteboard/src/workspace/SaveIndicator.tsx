import type { SaveStatus } from "../state/useBoard";

interface Props {
  status: SaveStatus;
  /** Saving is paused while a review runs; edits are kept and saved when it ends. */
  isPaused: boolean;
  onRetry: () => void;
  onReload: () => void;
}

export function SaveIndicator({ status, isPaused, onRetry, onReload }: Props) {
  if (status === "error") {
    return (
      <span className="save save--problem" role="status">
        Couldn't save
        <button type="button" className="link-button" onClick={onRetry}>
          Try again
        </button>
      </span>
    );
  }
  if (status === "conflict") {
    return (
      <span className="save save--problem" role="status">
        Couldn't save — this whiteboard was changed somewhere else
        <button type="button" className="link-button" onClick={onReload} title="Loads the latest version. Changes made here since the last save are dropped.">
          Load the latest
        </button>
      </span>
    );
  }
  if (status === "saved") {
    return (
      <span className="save save--ok" role="status">
        Saved
      </span>
    );
  }
  return (
    <span className="save" role="status">
      {status === "unsaved" && isPaused ? "Will save after the review" : "Saving…"}
    </span>
  );
}
