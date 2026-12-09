import { useLayoutEffect, useState, type RefObject } from "react";
import { useNodes, useViewport } from "@xyflow/react";
import { PIN_ANCHOR_ATTRIBUTE } from "./CommentPin";

export interface ScreenPoint {
  left: number;
  top: number;
}

const GAP = 10;
const MARGIN = 12;

/**
 * Where to place the floating `panel` so it sits beside the comment pin for
 * `anchorKey`, kept inside the window. Returns null when the pin is not on
 * screen (e.g. the card it was on has been removed).
 *
 * A pin on the canvas moves whenever the canvas pans or zooms or a card is
 * dragged. Subscribing to the viewport and the nodes re-renders the caller on
 * each of those, and the position is re-measured after every render.
 */
export function useAnchorPosition(anchorKey: string, panel: RefObject<HTMLElement>): ScreenPoint | null {
  useViewport();
  useNodes();
  const [point, setPoint] = useState<ScreenPoint | null>(null);

  useLayoutEffect(() => {
    const pin = document.querySelector(`[${PIN_ANCHOR_ATTRIBUTE}="${CSS.escape(anchorKey)}"]`);
    const rect = pin?.getBoundingClientRect();
    const size = panel.current?.getBoundingClientRect();
    let next: ScreenPoint | null = null;
    if (rect && size) {
      const fitsRight = rect.right + GAP + size.width + MARGIN <= window.innerWidth;
      const left = fitsRight ? rect.right + GAP : rect.left - GAP - size.width;
      const top = Math.min(rect.top, window.innerHeight - size.height - MARGIN);
      next = { left: Math.max(MARGIN, Math.round(left)), top: Math.max(MARGIN, Math.round(top)) };
    }
    setPoint((current) => (current?.left === next?.left && current?.top === next?.top ? current : next));
  });

  return point;
}
