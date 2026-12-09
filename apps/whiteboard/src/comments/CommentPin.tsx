import type { Anchor } from "@meridian/spec";
import { anchorKey, type PinTone } from "./commentModel";
import { useCommentPins } from "./CommentPinsContext";

const TONE_HINT: Record<PinTone, string> = {
  blocking: "must be answered",
  important: "important",
  minor: "nice to know",
  waiting: "waiting for the AI to check",
  done: "all settled",
};

/** Attribute the thread popover uses to find the pin it should sit next to. */
export const PIN_ANCHOR_ATTRIBUTE = "data-comment-anchor";

/** The numbered comment badge for one card, connection or the board. Renders nothing when there are no comments. */
export function CommentPin({ anchor, className = "" }: { anchor: Anchor; className?: string }) {
  const { pinFor, isOpen, toggleThread } = useCommentPins();
  const pin = pinFor(anchor);
  if (!pin) return null;

  const noun = pin.count === 1 ? "comment" : "comments";
  return (
    <button
      type="button"
      // "nodrag nopan" keeps React Flow from treating a click on the pin as a canvas gesture.
      className={`pin pin--${pin.tone} nodrag nopan ${isOpen(anchor) ? "pin--open" : ""} ${className}`}
      {...{ [PIN_ANCHOR_ATTRIBUTE]: anchorKey(anchor) }}
      title={`${pin.count} ${noun} — ${TONE_HINT[pin.tone]}`}
      aria-label={`${pin.count} ${noun}, ${TONE_HINT[pin.tone]}. Show them.`}
      onClick={(event) => {
        event.stopPropagation();
        toggleThread(anchor);
      }}
    >
      {pin.tone === "done" ? "✓" : pin.count}
    </button>
  );
}
