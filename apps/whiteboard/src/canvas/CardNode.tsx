import type { CSSProperties } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { PRIMITIVES, isFieldEmpty, type Card } from "@meridian/spec";
import { CommentPin } from "../comments/CommentPin";
import type { CardFlowNode } from "./flowTypes";

/** The first thing the owner has filled in: a field for this card type, else the free-text details. */
function summarize(card: Card): string {
  for (const field of PRIMITIVES[card.type].fields) {
    const value = card.fields[field.key];
    if (value !== undefined && !isFieldEmpty(value)) return Array.isArray(value) ? value.filter((item) => item.trim()).join(", ") : value;
  }
  return card.details;
}

export function CardNode({ data: { card }, selected }: NodeProps<CardFlowNode>) {
  const primitive = PRIMITIVES[card.type];
  const summary = summarize(card);

  return (
    <div className={`card ${selected ? "card--selected" : ""}`} style={{ "--card-color": primitive.color } as CSSProperties}>
      <Handle type="target" position={Position.Left} title="Connect another card to this one" />
      <span className="card__tag">{primitive.label}</span>
      <h3 className={`card__title ${card.title ? "" : "card__title--empty"}`}>{card.title || "Untitled"}</h3>
      <p className={`card__summary ${summary ? "" : "card__summary--empty"}`}>{summary || "Click to add details"}</p>
      <CommentPin anchor={{ kind: "card", id: card.id }} className="card__pin" />
      <Handle type="source" position={Position.Right} title="Drag to the next card" />
    </div>
  );
}
