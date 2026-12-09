import { useEffect, useRef, useState } from "react";

interface Props {
  /** Why the board can't be submitted yet; empty when it can. */
  blockers: string[];
  isSubmitting: boolean;
  disabled: boolean;
  onSubmit: () => void;
}

/** Submit, or — when the board isn't ready — an explanation of what is still needed. */
export function SubmitButton({ blockers, isSubmitting, disabled, onSubmit }: Props) {
  const [showBlockers, setShowBlockers] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const isBlocked = blockers.length > 0;

  useEffect(() => {
    if (!showBlockers) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (event.target instanceof Node && !host.current?.contains(event.target)) setShowBlockers(false);
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    return () => document.removeEventListener("mousedown", closeOnOutsideClick);
  }, [showBlockers]);

  if (!isBlocked) {
    return (
      <button type="button" className="button button--primary" disabled={disabled || isSubmitting} onClick={onSubmit}>
        {isSubmitting ? "Submitting…" : "Submit"}
      </button>
    );
  }

  return (
    <div className="popover-host" ref={host}>
      <button
        type="button"
        className="button button--blocked"
        aria-expanded={showBlockers}
        title="Not ready to submit yet — click to see why"
        onClick={() => setShowBlockers((shown) => !shown)}
      >
        Submit
      </button>
      {showBlockers && (
        <div className="popover" role="dialog" aria-label="Why Submit is unavailable">
          <h2>Not ready to submit yet</h2>
          <ul>
            {blockers.map((blocker) => (
              <li key={blocker}>{blocker}</li>
            ))}
          </ul>
          <button type="button" className="button button--small" onClick={() => setShowBlockers(false)}>
            Got it
          </button>
        </div>
      )}
    </div>
  );
}
