import { useCallback, useEffect, useRef, type DragEvent } from "react";
import {
  Background,
  Controls,
  MarkerType,
  ReactFlow,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection as FlowConnection,
  type OnSelectionChangeFunc,
} from "@xyflow/react";
import { connectionKind, type Card, type CardType, type Connection } from "@meridian/spec";
import type { Position } from "../state/boardEdits";
import { CardNode } from "./CardNode";
import { ConnectionEdge } from "./ConnectionEdge";
import { CARD_WIDTH, type CardFlowNode, type ConnectionFlowEdge, type Selection } from "./flowTypes";
import { Palette, draggedCardType } from "./Palette";

const nodeTypes = { card: CardNode };
const edgeTypes = { connection: ConnectionEdge };
const DELETE_KEYS = ["Backspace", "Delete"];
const FLOW_ARROW = { type: MarkerType.ArrowClosed, color: "#475569", width: 18, height: 18 };
/** Cards added by clicking the palette are staggered so they don't stack exactly. */
const STAGGER = 44;

/** Build the node for a card, reusing `previous` (and its measured size) when there is one. */
function toNode(card: Card, previous?: CardFlowNode, selected = false): CardFlowNode {
  if (!previous) return { id: card.id, type: "card", position: card.position, data: { card }, selected };
  // Mid-drag, the node's live position wins over the last committed one.
  const position = previous.dragging ? previous.position : card.position;
  const unchanged =
    previous.data.card === card && previous.selected === selected && previous.position.x === position.x && previous.position.y === position.y;
  return unchanged ? previous : { ...previous, position, data: { card }, selected };
}

function toEdge(connection: Connection, cards: Card[], selected = false): ConnectionFlowEdge {
  const kind = connectionKind({ cards }, connection);
  return {
    id: connection.id,
    type: "connection",
    source: connection.from,
    target: connection.to,
    data: { label: connection.label, kind },
    markerEnd: kind === "flow" ? FLOW_ARROW : undefined,
    selected,
  };
}

interface Props {
  cards: Card[];
  connections: Connection[];
  /** Adds a card and returns its id. */
  onAddCard: (type: CardType, position: Position) => string;
  onMoveCards: (positions: Map<string, Position>) => void;
  onRemoveCards: (ids: string[]) => void;
  onConnect: (from: string, to: string) => void;
  onRemoveConnections: (ids: string[]) => void;
  onSelect: (selection: Selection) => void;
  onBackgroundClick: () => void;
}

/**
 * The whiteboard surface plus the palette that feeds it.
 *
 * The board's cards and connections (props) are the source of truth. React
 * Flow additionally needs per-node view state (measured size, selection, live
 * drag position), so nodes and edges are kept in local state that is re-derived
 * whenever the board changes, reusing the existing objects to keep that view state.
 */
export function Canvas({ cards, connections, onAddCard, onMoveCards, onRemoveCards, onConnect, onRemoveConnections, onSelect, onBackgroundClick }: Props) {
  const [nodes, setNodes, onNodesChange] = useNodesState<CardFlowNode>(cards.map((card) => toNode(card)));
  const [edges, setEdges, onEdgesChange] = useEdgesState<ConnectionFlowEdge>(connections.map((connection) => toEdge(connection, cards)));
  const { screenToFlowPosition } = useReactFlow<CardFlowNode, ConnectionFlowEdge>();
  const surface = useRef<HTMLDivElement>(null);
  /** A card just added from the palette, to be selected as soon as its node exists. */
  const cardToSelect = useRef<string | null>(null);

  useEffect(() => {
    const selectId = cardToSelect.current;
    cardToSelect.current = null;
    setNodes((current) => {
      const existing = new Map(current.map((node) => [node.id, node]));
      return cards.map((card) => {
        const node = existing.get(card.id);
        return toNode(card, node, selectId ? card.id === selectId : node?.selected);
      });
    });
  }, [cards, setNodes]);

  useEffect(() => {
    setEdges((current) => {
      const existing = new Map(current.map((edge) => [edge.id, edge]));
      return connections.map((connection) => toEdge(connection, cards, existing.get(connection.id)?.selected));
    });
  }, [cards, connections, setEdges]);

  const addCard = useCallback(
    (type: CardType, screenPoint: { x: number; y: number }, offset = 0) => {
      const point = screenToFlowPosition(screenPoint);
      cardToSelect.current = onAddCard(type, { x: point.x - CARD_WIDTH / 2 + offset, y: point.y - 40 + offset });
    },
    [onAddCard, screenToFlowPosition],
  );

  const addCardAtCentre = useCallback(
    (type: CardType) => {
      const rect = surface.current?.getBoundingClientRect();
      if (!rect) return;
      addCard(type, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }, (cards.length % 6) * STAGGER);
    },
    [addCard, cards.length],
  );

  const handleDrop = useCallback(
    (event: DragEvent) => {
      const type = draggedCardType(event);
      if (!type) return;
      event.preventDefault();
      addCard(type, { x: event.clientX, y: event.clientY });
    },
    [addCard],
  );

  const handleConnect = useCallback(
    ({ source, target }: FlowConnection) => onConnect(source, target),
    [onConnect],
  );

  const handleSelectionChange = useCallback<OnSelectionChangeFunc<CardFlowNode, ConnectionFlowEdge>>(
    ({ nodes: selectedNodes, edges: selectedEdges }) => {
      const [node] = selectedNodes;
      const [edge] = selectedEdges;
      if (node && selectedNodes.length === 1 && selectedEdges.length === 0) onSelect({ kind: "card", id: node.id });
      else if (edge && selectedEdges.length === 1 && selectedNodes.length === 0) onSelect({ kind: "connection", id: edge.id });
      else onSelect(null);
    },
    [onSelect],
  );

  const handleDragStop = useCallback(
    (_event: unknown, _node: CardFlowNode, dragged: CardFlowNode[]) => onMoveCards(new Map(dragged.map((node) => [node.id, node.position]))),
    [onMoveCards],
  );

  return (
    <div className="canvas-area">
      <Palette onAdd={addCardAtCentre} />
      <div className="canvas" ref={surface}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={handleConnect}
          onNodeDragStop={handleDragStop}
          onNodesDelete={(deleted) => onRemoveCards(deleted.map((node) => node.id))}
          onEdgesDelete={(deleted) => onRemoveConnections(deleted.map((edge) => edge.id))}
          onSelectionChange={handleSelectionChange}
          onPaneClick={onBackgroundClick}
          onDrop={handleDrop}
          onDragOver={(event) => event.preventDefault()}
          deleteKeyCode={DELETE_KEYS}
          minZoom={0.1}
          fitView
          fitViewOptions={{ maxZoom: 1, padding: 0.2 }}
        >
          <Background gap={24} />
          <Controls showInteractive={false} />
        </ReactFlow>
        {cards.length === 0 && (
          <div className="canvas__empty">
            <h2>Describe your process, one card at a time</h2>
            <p>Start with a Trigger — what kicks the process off? Then add the steps that follow and connect them by dragging from the dot on a card's right edge.</p>
          </div>
        )}
      </div>
    </div>
  );
}
