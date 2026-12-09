import { useEffect, useRef } from "react";
import type { Comment } from "@meridian/spec";
import type { OwnerCommentEvent } from "../api/client";
import { CommentCard } from "./CommentCard";
import { useAnchorPosition } from "./useAnchorPosition";

interface Props {
  anchorKey: string;
  title: string;
  comments: Comment[];
  lockedReason: string | null;
  onEvent: (commentId: string, event: OwnerCommentEvent) => Promise<boolean>;
  onClose: () => void;
}

/** The comment thread for one pin, floating next to the card, connection or top-bar pin it belongs to. */
export function CommentPopover({ anchorKey, title, comments, lockedReason, onEvent, onClose }: Props) {
  const panel = useRef<HTMLElement>(null);
  const position = useAnchorPosition(anchorKey, panel);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <section
      ref={panel}
      className={`thread ${position ? "" : "thread--unanchored"}`}
      style={position ?? undefined}
      role="dialog"
      aria-label={`Comments on ${title}`}
    >
      <header className="thread__header">
        <div>
          <span className="thread__eyebrow">Comments on</span>
          <h2>{title}</h2>
        </div>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close comments">
          ×
        </button>
      </header>
      <div className="thread__body">
        {comments.map((comment) => (
          <CommentCard key={comment.id} comment={comment} lockedReason={lockedReason} onEvent={onEvent} />
        ))}
      </div>
    </section>
  );
}
