import { createContext, useContext } from "react";
import type { Anchor } from "@meridian/spec";
import type { PinSummary } from "./commentModel";

/**
 * Lets cards, connections and the top bar show their comment pin without the
 * canvas having to thread comment data through every node and edge.
 */
export interface CommentPins {
  pinFor: (anchor: Anchor) => PinSummary | null;
  isOpen: (anchor: Anchor) => boolean;
  toggleThread: (anchor: Anchor) => void;
}

export const CommentPinsContext = createContext<CommentPins | null>(null);

export function useCommentPins(): CommentPins {
  const pins = useContext(CommentPinsContext);
  if (!pins) throw new Error("useCommentPins must be used inside a CommentPinsContext provider");
  return pins;
}
