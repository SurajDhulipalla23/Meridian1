/**
 * Load the committed result of the walkthrough (final board, all comments, the
 * frozen spec) into the local store, so it can be opened in the UI without
 * spending any LLM calls:
 *
 *   npm run example:load
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { Board, Comment, FrozenSpec } from "@meridian/spec";
import { FileStore } from "../../apps/api/src/store/file-store";
import { SpecAlreadyExists } from "../../apps/api/src/store/store";

const here = import.meta.dirname;
const store = new FileStore(resolve(process.env.MERIDIAN_DATA_DIR ?? join(here, "../../.data")));
const state = JSON.parse(readFileSync(join(here, "final-state.json"), "utf8")) as { board: unknown; comments: unknown[] };

const board = Board.parse(state.board);
await store.saveBoard(board);
await store.saveComments(board.id, state.comments.map((c) => Comment.parse(c)));
for (const file of readdirSync(here).filter((f) => /^spec\.v\d+\.json$/.test(f))) {
  const spec = FrozenSpec.parse(JSON.parse(readFileSync(join(here, file), "utf8")));
  await store.insertSpec(spec).catch((e) => {
    if (!(e instanceof SpecAlreadyExists)) throw e; // already loaded; specs are never overwritten
  });
}
console.log(`Loaded board "${board.id}" (${board.cards.length} cards, ${state.comments.length} comments). Open it in the whiteboard UI.`);
