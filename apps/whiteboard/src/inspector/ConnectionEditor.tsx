import { useId } from "react";
import { PRIMITIVES, type Card, type Connection, type ConnectionKind } from "@meridian/spec";

const KIND_EXPLANATION: Record<ConnectionKind, string> = {
  flow: "These happen one after the other, in the direction of the arrow.",
  reference: "One of these cards uses the other — it isn't a step in the order of work.",
};

interface Props {
  connection: Connection;
  kind: ConnectionKind;
  from: Card | undefined;
  to: Card | undefined;
  onLabelChange: (label: string) => void;
  onRemove: () => void;
}

/** Inspector for the selected connection: what it joins and the label shown on the line. */
export function ConnectionEditor({ connection, kind, from, to, onLabelChange, onRemove }: Props) {
  const labelId = useId();
  const name = (card: Card | undefined) => card?.title || "Untitled card";
  const leavesRule = from?.type === "rule";

  return (
    <div className="inspector__section">
      <header className="inspector__header">
        <h2>Connection</h2>
        <p className="inspector__explain">
          {name(from)} → {name(to)}
        </p>
        <p className="inspector__explain">{KIND_EXPLANATION[kind]}</p>
      </header>

      <div className="field">
        <label htmlFor={labelId}>{leavesRule ? "Which answer leads this way?" : "Label (optional)"}</label>
        <input
          id={labelId}
          value={connection.label}
          placeholder={leavesRule ? "e.g. yes, no, missing documents" : "e.g. once a day"}
          onChange={(event) => onLabelChange(event.target.value)}
        />
        {leavesRule && (
          <span className="field__hint">
            A {PRIMITIVES.rule.label} sends the work different ways. Name each line leaving it so it's clear when the work goes this way.
          </span>
        )}
      </div>

      <button type="button" className="button button--quiet button--danger" onClick={onRemove}>
        Remove this connection
      </button>
    </div>
  );
}
