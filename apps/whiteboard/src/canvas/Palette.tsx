import type { CSSProperties, DragEvent } from "react";
import { CARD_TYPES, PRIMITIVES, type CardType } from "@meridian/spec";

const DRAG_MIME = "application/x-meridian-card-type";

const isCardType = (value: string): value is CardType => (CARD_TYPES as readonly string[]).includes(value);

/** The card type being dragged from the palette, if this drag started there. */
export function draggedCardType(event: DragEvent): CardType | null {
  const value = event.dataTransfer.getData(DRAG_MIME);
  return isCardType(value) ? value : null;
}

/** The card types the owner can add, generated from the primitive definitions. Click or drag to add. */
export function Palette({ onAdd }: { onAdd: (type: CardType) => void }) {
  return (
    <nav className="palette" aria-label="Add a card">
      <h2 className="palette__heading">Add a card</h2>
      <p className="palette__hint">Click a card to add it, or drag it onto the whiteboard.</p>
      <ul className="palette__list">
        {CARD_TYPES.map((type) => {
          const primitive = PRIMITIVES[type];
          return (
            <li key={type}>
              <button
                type="button"
                className="palette__item"
                style={{ "--card-color": primitive.color } as CSSProperties}
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.setData(DRAG_MIME, type);
                  event.dataTransfer.effectAllowed = "copy";
                }}
                onClick={() => onAdd(type)}
              >
                <span className="palette__label">{primitive.label}</span>
                <span className="palette__explain">{primitive.explain}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
