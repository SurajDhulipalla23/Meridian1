import { useCallback, useMemo, useState } from "react";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { connectionKind, type Anchor, type CardType, type Comment } from "@meridian/spec";
import { Canvas } from "../canvas/Canvas";
import type { CardFlowNode, ConnectionFlowEdge, Selection } from "../canvas/flowTypes";
import { focusAnchor } from "../canvas/focusAnchor";
import { CommentList } from "../comments/CommentList";
import { anchorKey, anchorTitle, groupByAnchor, isActive, summarizePin } from "../comments/commentModel";
import { CommentPinsContext, type CommentPins } from "../comments/CommentPinsContext";
import { CommentPopover } from "../comments/CommentPopover";
import { CardEditor } from "../inspector/CardEditor";
import { ConnectionEditor } from "../inspector/ConnectionEditor";
import { ProcessOverview } from "../inspector/ProcessOverview";
import { ChangedBanner } from "../spec/ChangedBanner";
import { SpecDrawer } from "../spec/SpecDrawer";
import { SubmitButton } from "../spec/SubmitButton";
import {
  addCard,
  connectCards,
  labelConnection,
  moveCards,
  newCard,
  removeCards,
  removeConnections,
  updateCard,
  type CardPatch,
  type Position,
} from "../state/boardEdits";
import { useBoard } from "../state/useBoard";
import { SaveIndicator } from "./SaveIndicator";
import { Toast } from "./Toast";
import { TopBar } from "./TopBar";

interface Props {
  boardId: string;
  onExit: () => void;
}

/** One open whiteboard: top bar, palette + canvas, inspector, and the comment and submit overlays. */
export function Workspace(props: Props) {
  // The provider lets the comment list and popover talk to the canvas from outside it.
  return (
    <ReactFlowProvider>
      <OpenBoard {...props} />
    </ReactFlowProvider>
  );
}

function OpenBoard({ boardId, onExit }: Props) {
  const board = useBoard(boardId);
  const { draft, reviewState, edit } = board;
  const flow = useReactFlow<CardFlowNode, ConnectionFlowEdge>();
  const [selection, setSelection] = useState<Selection>(null);
  const [openThread, setOpenThread] = useState<Anchor | null>(null);
  const [isCommentListOpen, setIsCommentListOpen] = useState(false);
  const [shownSpecId, setShownSpecId] = useState<string | null>(null);

  const comments = reviewState?.comments;
  const commentsByAnchor = useMemo(() => groupByAnchor(comments ?? []), [comments]);
  const openThreadKey = openThread && anchorKey(openThread);

  const pins = useMemo<CommentPins>(
    () => ({
      pinFor: (anchor) => summarizePin(commentsByAnchor.get(anchorKey(anchor)) ?? []),
      isOpen: (anchor) => anchorKey(anchor) === openThreadKey,
      toggleThread: (anchor) => setOpenThread((current) => (current && anchorKey(current) === anchorKey(anchor) ? null : anchor)),
    }),
    [commentsByAnchor, openThreadKey],
  );

  const closeThread = useCallback(() => setOpenThread(null), []);
  const handleAddCard = useCallback(
    (type: CardType, position: Position) => {
      const card = newCard(type, position);
      edit(addCard(card));
      return card.id;
    },
    [edit],
  );
  const handleMoveCards = useCallback((positions: Map<string, Position>) => edit(moveCards(positions)), [edit]);
  const handleRemoveCards = useCallback((ids: string[]) => edit(removeCards(ids)), [edit]);
  const handleConnect = useCallback((from: string, to: string) => edit(connectCards(from, to)), [edit]);
  const handleRemoveConnections = useCallback((ids: string[]) => edit(removeConnections(ids)), [edit]);

  if (board.loadError) {
    return (
      <main className="picker">
        <p className="picker__error" role="alert">
          Couldn't open this whiteboard. {board.loadError}
        </p>
        <button type="button" className="button" onClick={onExit}>
          ← All whiteboards
        </button>
      </main>
    );
  }
  if (!draft || !reviewState) return <p className="loading">Opening whiteboard…</p>;

  const selectedCard = selection?.kind === "card" ? draft.cards.find((card) => card.id === selection.id) : undefined;
  const selectedConnection = selection?.kind === "connection" ? draft.connections.find((c) => c.id === selection.id) : undefined;
  const threadComments = openThreadKey ? commentsByAnchor.get(openThreadKey) : undefined;
  const latestSpec = reviewState.specs.at(-1);

  const showComment = (comment: Comment) => {
    focusAnchor(flow, comment.anchor, draft.connections);
    setOpenThread(comment.anchor);
  };

  const submit = async () => {
    const spec = await board.submit();
    if (spec) setShownSpecId(spec.specId);
  };

  return (
    <CommentPinsContext.Provider value={pins}>
      <div className="workspace">
        <TopBar
          boardId={boardId}
          name={draft.name}
          onRename={(name) => edit((current) => ({ ...current, name }))}
          onExit={onExit}
          saveIndicator={
            <SaveIndicator status={board.saveStatus} isPaused={board.isReviewing} onRetry={() => void board.saveNow()} onReload={() => void board.reload()} />
          }
          activeCommentCount={reviewState.comments.filter(isActive).length}
          isCommentListOpen={isCommentListOpen}
          onToggleCommentList={() => setIsCommentListOpen((open) => !open)}
          isReviewing={board.isReviewing}
          onReview={() => void board.review()}
          versionCount={reviewState.specs.length}
          onShowVersions={() => setShownSpecId(latestSpec?.specId ?? null)}
          submitButton={
            <SubmitButton blockers={reviewState.submitBlockers} isSubmitting={board.isSubmitting} disabled={board.isReviewing} onSubmit={() => void submit()} />
          }
        />

        {board.isReviewing && (
          <p className="banner banner--working" role="status">
            <span className="spinner" aria-hidden />
            The AI is reading your whiteboard. This usually takes about a minute. You can keep editing — anything you change now will be looked at in the next review.
          </p>
        )}
        {reviewState.changedSinceLastSpec && latestSpec && <ChangedBanner latestVersion={latestSpec.version} />}

        <div className="workspace__main">
          <Canvas
            cards={draft.cards}
            connections={draft.connections}
            onAddCard={handleAddCard}
            onMoveCards={handleMoveCards}
            onRemoveCards={handleRemoveCards}
            onConnect={handleConnect}
            onRemoveConnections={handleRemoveConnections}
            onSelect={setSelection}
            onBackgroundClick={closeThread}
          />

          {isCommentListOpen && (
            <CommentList comments={reviewState.comments} canvas={draft} onPick={showComment} onClose={() => setIsCommentListOpen(false)} />
          )}

          <aside className="inspector" aria-label="Details">
            {selectedCard ? (
              // Keyed so moving to another card never carries over half-typed input state.
              <CardEditor
                key={selectedCard.id}
                card={selectedCard}
                onChange={(patch: CardPatch) => edit(updateCard(selectedCard.id, patch))}
                onRemove={() => handleRemoveCards([selectedCard.id])}
              />
            ) : selectedConnection ? (
              <ConnectionEditor
                key={selectedConnection.id}
                connection={selectedConnection}
                kind={connectionKind(draft, selectedConnection)}
                from={draft.cards.find((card) => card.id === selectedConnection.from)}
                to={draft.cards.find((card) => card.id === selectedConnection.to)}
                onLabelChange={(label) => edit(labelConnection(selectedConnection.id, label))}
                onRemove={() => handleRemoveConnections([selectedConnection.id])}
              />
            ) : (
              <ProcessOverview description={draft.description} onDescriptionChange={(description) => edit((current) => ({ ...current, description }))} />
            )}
          </aside>
        </div>

        {openThread && openThreadKey && threadComments && (
          <CommentPopover
            key={openThreadKey}
            anchorKey={openThreadKey}
            title={anchorTitle(openThread, draft)}
            comments={threadComments}
            lockedReason={board.isReviewing ? "You can answer once the review has finished." : null}
            onEvent={board.sendCommentEvent}
            onClose={closeThread}
          />
        )}

        {shownSpecId && <SpecDrawer versions={reviewState.specs} specId={shownSpecId} onSelect={setShownSpecId} onClose={() => setShownSpecId(null)} />}
        {board.notice && <Toast notice={board.notice} onDismiss={board.dismissNotice} />}
      </div>
    </CommentPinsContext.Provider>
  );
}
