import { useCallback, useEffect, useState } from "react";

const BOARD_ROUTE = /^#\/b\/([^/]+)$/;

function boardIdFromHash(hash: string): string | null {
  const id = BOARD_ROUTE.exec(hash)?.[1];
  return id ? decodeURIComponent(id) : null;
}

/** The only route is `#/b/<boardId>`; anything else is the board picker. */
export function useHashRoute() {
  const [boardId, setBoardId] = useState(() => boardIdFromHash(window.location.hash));

  useEffect(() => {
    const onHashChange = () => setBoardId(boardIdFromHash(window.location.hash));
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const openBoard = useCallback((id: string) => {
    window.location.hash = `#/b/${encodeURIComponent(id)}`;
  }, []);
  const goHome = useCallback(() => {
    window.location.hash = "";
  }, []);

  return { boardId, openBoard, goHome };
}
