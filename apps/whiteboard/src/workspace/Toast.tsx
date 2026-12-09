import { useEffect } from "react";
import type { Notice } from "../state/useBoard";

const INFO_VISIBLE_MS = 10_000;

/** A short message at the bottom of the screen. Informational ones go away on their own; errors stay until dismissed. */
export function Toast({ notice, onDismiss }: { notice: Notice; onDismiss: () => void }) {
  useEffect(() => {
    if (notice.tone !== "info") return;
    const timer = window.setTimeout(onDismiss, INFO_VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [notice, onDismiss]);

  return (
    <div className={`toast toast--${notice.tone}`} role={notice.tone === "error" ? "alert" : "status"}>
      <span>{notice.text}</span>
      <button type="button" className="icon-button" onClick={onDismiss} aria-label="Dismiss">
        ×
      </button>
    </div>
  );
}
