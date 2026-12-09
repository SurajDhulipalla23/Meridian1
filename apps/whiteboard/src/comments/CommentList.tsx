import { useState } from "react";
import type { Card, Comment, CommentStatus, Connection } from "@meridian/spec";
import { COMMENT_STATUSES } from "@meridian/spec";
import { STATUS_LABEL, anchorTitle, byUrgency } from "./commentModel";

type Filter = CommentStatus | "all";

interface Props {
  comments: Comment[];
  canvas: { cards: Card[]; connections: Connection[] };
  onPick: (comment: Comment) => void;
  onClose: () => void;
}

/** Every comment on the board in one compact list; picking one jumps to where it is pinned. */
export function CommentList({ comments, canvas, onPick, onClose }: Props) {
  const [filter, setFilter] = useState<Filter>("all");
  const countOf = (status: Filter) => (status === "all" ? comments.length : comments.filter((c) => c.status === status).length);
  const visible = comments.filter((comment) => filter === "all" || comment.status === filter).sort(byUrgency);
  const filters: Filter[] = ["all", ...COMMENT_STATUSES];

  return (
    <aside className="comment-list" aria-label="All comments">
      <header className="comment-list__header">
        <h2>All comments</h2>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Hide all comments">
          ×
        </button>
      </header>

      <div className="comment-list__filters" role="group" aria-label="Show">
        {filters.map((option) => (
          <button
            key={option}
            type="button"
            className={`filter ${filter === option ? "filter--on" : ""}`}
            aria-pressed={filter === option}
            onClick={() => setFilter(option)}
          >
            {option === "all" ? "All" : STATUS_LABEL[option]} <span className="filter__count">{countOf(option)}</span>
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="comment-list__empty">
          {comments.length === 0 ? "No comments yet. Ask the AI to review your whiteboard and its questions will show up here." : "Nothing in this group."}
        </p>
      ) : (
        <ul className="comment-list__items">
          {visible.map((comment) => (
            <li key={comment.id}>
              <button type="button" className="comment-row" onClick={() => onPick(comment)}>
                <span className={`status-dot status-dot--${comment.status}`} title={STATUS_LABEL[comment.status]} />
                <span className="comment-row__text">
                  <span className="comment-row__anchor">{anchorTitle(comment.anchor, canvas)}</span>
                  <span className="comment-row__question">{comment.question}</span>
                  <span className={`chip chip--status-${comment.status}`}>{STATUS_LABEL[comment.status]}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
