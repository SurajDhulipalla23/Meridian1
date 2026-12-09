/**
 * Pure edits to the canvas draft. Each returns a new draft, or the same
 * object when nothing changed (so callers can skip a pointless save).
 */
import type { Card, CardType, Connection, FieldValue } from "@meridian/spec";

export interface Draft {
  name: string;
  description: string;
  cards: Card[];
  connections: Connection[];
}

export interface Position {
  x: number;
  y: number;
}

export type CardPatch = Partial<Pick<Card, "title" | "details">> & { fields?: Record<string, FieldValue> };

export type DraftEdit = (draft: Draft) => Draft;

const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().slice(0, 8)}`;

export function newCard(type: CardType, position: Position): Card {
  return { id: newId("card"), type, title: "", details: "", fields: {}, position };
}

export const addCard =
  (card: Card): DraftEdit =>
  (draft) => ({ ...draft, cards: [...draft.cards, card] });

export const updateCard =
  (id: string, patch: CardPatch): DraftEdit =>
  (draft) => ({
    ...draft,
    cards: draft.cards.map((card) =>
      card.id === id ? { ...card, ...patch, fields: { ...card.fields, ...patch.fields } } : card,
    ),
  });

export const moveCards =
  (positions: ReadonlyMap<string, Position>): DraftEdit =>
  (draft) => {
    const moved = (card: Card) => {
      const next = positions.get(card.id);
      return next !== undefined && (next.x !== card.position.x || next.y !== card.position.y);
    };
    if (!draft.cards.some(moved)) return draft;
    return {
      ...draft,
      cards: draft.cards.map((card) => (moved(card) ? { ...card, position: positions.get(card.id) ?? card.position } : card)),
    };
  };

/** Removing a card also removes every connection that touches it. */
export const removeCards =
  (ids: readonly string[]): DraftEdit =>
  (draft) => {
    const gone = new Set(ids);
    if (!draft.cards.some((card) => gone.has(card.id))) return draft;
    return {
      ...draft,
      cards: draft.cards.filter((card) => !gone.has(card.id)),
      connections: draft.connections.filter((c) => !gone.has(c.from) && !gone.has(c.to)),
    };
  };

/** Loops between cards are fine; a card pointing at itself or a duplicate line is not. */
export const connectCards =
  (from: string, to: string): DraftEdit =>
  (draft) => {
    if (from === to || draft.connections.some((c) => c.from === from && c.to === to)) return draft;
    return { ...draft, connections: [...draft.connections, { id: newId("conn"), from, to, label: "" }] };
  };

export const labelConnection =
  (id: string, label: string): DraftEdit =>
  (draft) => ({ ...draft, connections: draft.connections.map((c) => (c.id === id ? { ...c, label } : c)) });

export const removeConnections =
  (ids: readonly string[]): DraftEdit =>
  (draft) => {
    const gone = new Set(ids);
    if (!draft.connections.some((c) => gone.has(c.id))) return draft;
    return { ...draft, connections: draft.connections.filter((c) => !gone.has(c.id)) };
  };
