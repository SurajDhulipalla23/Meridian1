import { useId, type CSSProperties } from "react";
import { PRIMITIVES, type Card, type FieldDef, type FieldValue } from "@meridian/spec";
import type { CardPatch } from "../state/boardEdits";

const asText = (value: FieldValue | undefined) => (Array.isArray(value) ? value.join("\n") : (value ?? ""));
const withoutBlankLines = (value: FieldValue | undefined) => asText(value).split("\n").map((line) => line.trim()).filter(Boolean);

interface FieldProps {
  field: FieldDef;
  value: FieldValue | undefined;
  onChange: (value: FieldValue) => void;
}

/** One question about the card. A "list" field is edited as one item per line and stored as a list. */
function FieldInput({ field, value, onChange }: FieldProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{field.label}</label>
      {field.kind === "text" && <input id={id} value={asText(value)} placeholder={field.placeholder} onChange={(event) => onChange(event.target.value)} />}
      {field.kind === "longtext" && (
        <textarea id={id} rows={3} value={asText(value)} placeholder={field.placeholder} onChange={(event) => onChange(event.target.value)} />
      )}
      {field.kind === "list" && (
        <>
          <textarea
            id={id}
            rows={4}
            value={asText(value)}
            placeholder={field.placeholder ?? "One item per line"}
            onChange={(event) => onChange(event.target.value.split("\n"))}
            // Blank lines are kept while typing (so Enter works) and dropped once the owner moves on.
            onBlur={() => {
              const tidy = withoutBlankLines(value);
              if (tidy.join("\n") !== asText(value)) onChange(tidy);
            }}
          />
          <span className="field__hint">One item per line</span>
        </>
      )}
    </div>
  );
}

interface Props {
  card: Card;
  onChange: (patch: CardPatch) => void;
  onRemove: () => void;
}

/** Inspector for the selected card: its title, the questions for its type, and a free-text catch-all. */
export function CardEditor({ card, onChange, onRemove }: Props) {
  const primitive = PRIMITIVES[card.type];
  const titleId = useId();
  const detailsId = useId();

  return (
    <div className="inspector__section">
      <header className="inspector__header" style={{ "--card-color": primitive.color } as CSSProperties}>
        <span className="card__tag">{primitive.label}</span>
        <p className="inspector__explain">{primitive.explain}</p>
      </header>

      <div className="field">
        <label htmlFor={titleId}>Title</label>
        <input id={titleId} value={card.title} placeholder="A short name for this card" onChange={(event) => onChange({ title: event.target.value })} />
      </div>

      {primitive.fields.map((field) => (
        <FieldInput key={field.key} field={field} value={card.fields[field.key]} onChange={(value) => onChange({ fields: { [field.key]: value } })} />
      ))}

      <div className="field">
        <label htmlFor={detailsId}>Anything else?</label>
        <textarea
          id={detailsId}
          rows={4}
          value={card.details}
          placeholder="Anything we should know that the questions above don't cover"
          onChange={(event) => onChange({ details: event.target.value })}
        />
      </div>

      <button type="button" className="button button--quiet button--danger" onClick={onRemove}>
        Remove this card
      </button>
    </div>
  );
}
