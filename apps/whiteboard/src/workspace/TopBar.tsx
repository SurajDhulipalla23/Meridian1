import type { ReactNode } from "react";
import { CommentPin } from "../comments/CommentPin";

interface Props {
  boardId: string;
  name: string;
  onRename: (name: string) => void;
  onExit: () => void;
  saveIndicator: ReactNode;
  activeCommentCount: number;
  isCommentListOpen: boolean;
  onToggleCommentList: () => void;
  isReviewing: boolean;
  onReview: () => void;
  /** Number of submitted versions; the versions button is hidden when zero. */
  versionCount: number;
  onShowVersions: () => void;
  submitButton: ReactNode;
}

export function TopBar(props: Props) {
  return (
    <header className="topbar">
      <button type="button" className="button button--quiet" onClick={props.onExit}>
        ← All whiteboards
      </button>
      <input className="topbar__name" value={props.name} onChange={(event) => props.onRename(event.target.value)} aria-label="Process name" />
      {/* Comments about the process as a whole have no card to sit on, so their pin lives here. */}
      <CommentPin anchor={{ kind: "board", id: props.boardId }} />
      {props.saveIndicator}

      <div className="topbar__actions">
        <button type="button" className="button" aria-pressed={props.isCommentListOpen} onClick={props.onToggleCommentList}>
          All comments{props.activeCommentCount > 0 && <span className="count">{props.activeCommentCount}</span>}
        </button>
        {props.versionCount > 0 && (
          <button type="button" className="button" onClick={props.onShowVersions}>
            Submitted versions
          </button>
        )}
        <button type="button" className="button button--accent" disabled={props.isReviewing} onClick={props.onReview}>
          {props.isReviewing && <span className="spinner" aria-hidden />}
          {props.isReviewing ? "AI is reviewing…" : "Review with AI"}
        </button>
        {props.submitButton}
      </div>
    </header>
  );
}
