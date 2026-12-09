import { useState, type FormEvent } from "react";
import type { Actor, Comment } from "@meridian/spec";
import type { OwnerCommentEvent } from "../api/client";
import { CATEGORY_LABEL, SEVERITY_LABEL, STATUS_LABEL, isActive } from "./commentModel";

const AUTHOR_LABEL: Record<Actor, string> = {
  ai: "AI reviewer",
  owner: "You",
  implementer: "Meridian team",
};

interface Props {
  comment: Comment;
  /** Why actions are unavailable right now (e.g. a review is running), or null when they are available. */
  lockedReason: string | null;
  onEvent: (commentId: string, event: OwnerCommentEvent) => Promise<boolean>;
}

/** One review comment: the question, why it matters, the conversation and what the owner can do about it. */
export function CommentCard({ comment, lockedReason, onEvent }: Props) {
  const [reply, setReply] = useState("");
  const [rejectReason, setRejectReason] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const disabled = isSending || lockedReason !== null;

  const send = async (event: OwnerCommentEvent) => {
    setIsSending(true);
    const sent = await onEvent(comment.id, event);
    setIsSending(false);
    return sent;
  };

  const submitReply = async (event: FormEvent) => {
    event.preventDefault();
    if (reply.trim() && (await send({ type: "reply", text: reply.trim() }))) setReply("");
  };

  const submitReject = async (event: FormEvent) => {
    event.preventDefault();
    if (rejectReason?.trim() && (await send({ type: "reject", reason: rejectReason.trim() }))) setRejectReason(null);
  };

  return (
    <article className={`comment comment--${comment.status}`}>
      <header className="comment__chips">
        <span className={`chip chip--status-${comment.status}`}>{STATUS_LABEL[comment.status]}</span>
        <span className={`chip chip--severity-${comment.severity}`}>{SEVERITY_LABEL[comment.severity]}</span>
        <span className="chip">{CATEGORY_LABEL[comment.category]}</span>
      </header>

      <p className="comment__question">{comment.question}</p>
      {comment.why && (
        <p className="comment__why">
          <strong>Why it matters:</strong> {comment.why}
        </p>
      )}

      {comment.suggestion && isActive(comment) && (
        <div className="comment__suggestion">
          <span className="comment__label">Suggested answer</span>
          <p>{comment.suggestion}</p>
          <button type="button" className="button button--small" disabled={disabled} onClick={() => void send({ type: "reply", text: comment.suggestion })}>
            Use this suggestion
          </button>
        </div>
      )}

      {comment.thread.length > 0 && (
        <ol className="comment__thread">
          {comment.thread.map((entry) => (
            <li key={entry.id} className={`reply reply--${entry.author}`}>
              <span className="reply__author">{AUTHOR_LABEL[entry.author]}</span>
              <p>{entry.text}</p>
            </li>
          ))}
        </ol>
      )}

      {comment.status === "answered" && <p className="comment__note">Your answer is saved. The AI will check it the next time you run a review.</p>}
      {comment.status === "resolved" && comment.resolution && <p className="comment__note">Settled: {comment.resolution.summary}</p>}

      {lockedReason && <p className="comment__note">{lockedReason}</p>}

      {isActive(comment) && rejectReason === null && (
        <form className="comment__form" onSubmit={(event) => void submitReply(event)}>
          <textarea
            value={reply}
            onChange={(event) => setReply(event.target.value)}
            placeholder={comment.status === "answered" ? "Add to your answer…" : "Type your answer…"}
            rows={2}
            disabled={disabled}
            aria-label="Your answer"
          />
          <div className="comment__actions">
            <button type="button" className="button button--quiet button--small" disabled={disabled} onClick={() => setRejectReason("")}>
              Not relevant
            </button>
            <button type="submit" className="button button--primary button--small" disabled={disabled || !reply.trim()}>
              Reply
            </button>
          </div>
        </form>
      )}

      {isActive(comment) && rejectReason !== null && (
        <form className="comment__form" onSubmit={(event) => void submitReject(event)}>
          <label className="comment__label" htmlFor={`reject-${comment.id}`}>
            Why doesn't this apply? A short reason is enough.
          </label>
          <input
            id={`reject-${comment.id}`}
            value={rejectReason}
            onChange={(event) => setRejectReason(event.target.value)}
            placeholder="e.g. We never receive partial shipments"
            disabled={disabled}
            autoFocus
          />
          <div className="comment__actions">
            <button type="button" className="button button--quiet button--small" disabled={isSending} onClick={() => setRejectReason(null)}>
              Cancel
            </button>
            <button type="submit" className="button button--small" disabled={disabled || !rejectReason.trim()}>
              Mark as not relevant
            </button>
          </div>
        </form>
      )}

      {!isActive(comment) && (
        <div className="comment__actions">
          <button type="button" className="button button--quiet button--small" disabled={disabled} onClick={() => void send({ type: "reopen" })}>
            Reopen
          </button>
        </div>
      )}
    </article>
  );
}
