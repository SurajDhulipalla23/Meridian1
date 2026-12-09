import { BoardPicker } from "./boards/BoardPicker";
import { useHashRoute } from "./state/useHashRoute";
import { Workspace } from "./workspace/Workspace";

export function App() {
  const { boardId, openBoard, goHome } = useHashRoute();
  if (!boardId) return <BoardPicker onOpen={openBoard} />;
  // Keyed by board so switching boards starts from a clean slate.
  return <Workspace key={boardId} boardId={boardId} onExit={goHome} />;
}
