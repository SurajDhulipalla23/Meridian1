/** How whiteboard cards and connections are represented as React Flow nodes and edges. */
import type { Edge, Node } from "@xyflow/react";
import type { Card, ConnectionKind } from "@meridian/spec";

export type CardFlowNode = Node<{ card: Card }, "card">;
export type ConnectionFlowEdge = Edge<{ label: string; kind: ConnectionKind }, "connection">;

/** What the inspector is showing: one card, one connection, or nothing. */
export type Selection = { kind: "card"; id: string } | { kind: "connection"; id: string } | null;

/** Cards have a fixed width (see `.card` in styles.css); used to centre a new card on the pointer. */
export const CARD_WIDTH = 230;
