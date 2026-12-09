import { resolve } from "node:path";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import { Anchor, Card, Connection, InvalidTransition } from "@meridian/spec";
import { NotReadyToSubmit } from "@meridian/spec/freeze";
import { BoardService, Conflict, NotFound } from "./service";
import { FileStore } from "./store/file-store";
import { SpecAlreadyExists, type Store } from "./store/store";
import { SupabaseStore } from "./store/supabase-store";

function makeStore(): Store {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY) return new SupabaseStore(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  return new FileStore(resolve(process.env.MERIDIAN_DATA_DIR ?? resolve(import.meta.dirname, "../../../.data")));
}

const service = new BoardService(makeStore());
const app = new Hono().basePath("/api");
app.use(cors());

const CanvasBody = z.object({
  name: z.string().optional(),
  description: z.string().optional(),
  cards: z.array(Card),
  connections: z.array(Connection),
  baseRevision: z.number().int().optional(),
});
const CreateBody = z.object({ name: z.string().min(1), description: z.string().optional() });
// The UI acts as the process owner; "implementer" is the Meridian engineer in the loop.
const EventBody = z.discriminatedUnion("type", [
  z.object({ type: z.literal("reply"), text: z.string().min(1), by: z.enum(["owner", "implementer"]).default("owner") }),
  z.object({ type: z.literal("reject"), reason: z.string().min(1), by: z.enum(["owner", "implementer"]).default("owner") }),
  z.object({ type: z.literal("resolve"), summary: z.string().min(1), by: z.literal("implementer").default("implementer") }),
  z.object({ type: z.literal("reopen"), text: z.string().optional(), by: z.enum(["owner", "implementer"]).default("owner") }),
]);

const NewComment = z.object({
  anchor: Anchor,
  question: z.string().min(1),
  why: z.string().optional(),
  severity: z.enum(["blocking", "important", "minor"]).optional(),
});

app.get("/health", (c) => c.json({ ok: true }));
app.get("/boards", async (c) => c.json(await service.listBoards()));
app.post("/boards", async (c) => c.json(await service.createBoard(CreateBody.parse(await c.req.json())), 201));
app.get("/boards/:id", async (c) => c.json(await service.view(c.req.param("id"))));
app.put("/boards/:id", async (c) => c.json(await service.updateCanvas(c.req.param("id"), CanvasBody.parse(await c.req.json()))));
app.post("/boards/:id/review", async (c) => c.json(await service.review(c.req.param("id"))));
app.post("/boards/:id/comments", async (c) => c.json(await service.addComment(c.req.param("id"), NewComment.parse(await c.req.json())), 201));
app.post("/boards/:id/comments/:commentId/events", async (c) =>
  c.json(await service.commentEvent(c.req.param("id"), c.req.param("commentId"), EventBody.parse(await c.req.json()))),
);
app.post("/boards/:id/submit", async (c) => c.json(await service.submit(c.req.param("id")), 201));
app.get("/specs/:specId", async (c) => c.json(await service.getSpec(c.req.param("specId"))));

app.onError((err, c) => {
  if (err instanceof NotFound) return c.json({ error: err.message }, 404);
  if (err instanceof NotReadyToSubmit) return c.json({ error: err.message, blockers: err.blockers }, 409);
  if (err instanceof Conflict || err instanceof InvalidTransition || err instanceof SpecAlreadyExists) return c.json({ error: err.message }, 409);
  if (err instanceof z.ZodError) return c.json({ error: "Invalid request", issues: err.issues }, 400);
  console.error(err);
  return c.json({ error: err.message }, 500);
});

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port });
console.log(`Meridian whiteboard API on http://localhost:${port}/api`);
