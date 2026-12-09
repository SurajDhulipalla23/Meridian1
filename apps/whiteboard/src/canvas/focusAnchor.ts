import type { ReactFlowInstance } from "@xyflow/react";
import type { Anchor, Connection } from "@meridian/spec";
import type { CardFlowNode, ConnectionFlowEdge } from "./flowTypes";

/** Pan and zoom the canvas so the card or connection a comment is pinned to is in view. */
export function focusAnchor(flow: ReactFlowInstance<CardFlowNode, ConnectionFlowEdge>, anchor: Anchor, connections: Connection[]): void {
  const connection = anchor.kind === "connection" ? connections.find((c) => c.id === anchor.id) : undefined;
  const cardIds = anchor.kind === "card" ? [anchor.id] : connection ? [connection.from, connection.to] : [];
  const nodes = cardIds.filter((id) => flow.getNode(id) !== undefined).map((id) => ({ id }));
  if (nodes.length > 0) void flow.fitView({ nodes, duration: 350, maxZoom: 1, padding: 0.5 });
}
