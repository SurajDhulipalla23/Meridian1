import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Board, Comment, FrozenSpec } from "@meridian/spec";
import { SpecAlreadyExists, type Store } from "./store";

const safe = (id: string) => id.replace(/[^a-zA-Z0-9_@.-]/g, "_");

export class FileStore implements Store {
  constructor(private root: string) {}

  private async read<T>(path: string): Promise<T | null> {
    try {
      return JSON.parse(await readFile(path, "utf8")) as T;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  }

  private async write(dir: string, name: string, value: unknown, flag: "w" | "wx" = "w") {
    await mkdir(join(this.root, dir), { recursive: true });
    await writeFile(join(this.root, dir, name), JSON.stringify(value, null, 2) + "\n", { flag });
  }

  async listBoards() {
    const files = await readdir(join(this.root, "boards")).catch(() => [] as string[]);
    const boards = await Promise.all(files.filter((f) => f.endsWith(".json")).map((f) => this.read<Board>(join(this.root, "boards", f))));
    return boards.flatMap((b) => (b ? [{ id: b.id, name: b.name, updatedAt: b.updatedAt }] : [])).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getBoard(id: string) {
    const raw = await this.read(join(this.root, "boards", `${safe(id)}.json`));
    return raw ? Board.parse(raw) : null;
  }

  saveBoard(board: Board) {
    return this.write("boards", `${safe(board.id)}.json`, board);
  }

  async listComments(boardId: string) {
    const raw = await this.read<unknown[]>(join(this.root, "comments", `${safe(boardId)}.json`));
    return (raw ?? []).map((c) => Comment.parse(c));
  }

  saveComments(boardId: string, comments: Comment[]) {
    return this.write("comments", `${safe(boardId)}.json`, comments);
  }

  async listSpecs(boardId: string) {
    const files = await readdir(join(this.root, "specs")).catch(() => [] as string[]);
    const specs = await Promise.all(files.filter((f) => f.startsWith(`${safe(boardId)}@`)).map((f) => this.read(join(this.root, "specs", f))));
    return specs.flatMap((s) => (s ? [FrozenSpec.parse(s)] : [])).sort((a, b) => a.version - b.version);
  }

  async getSpec(specId: string) {
    const raw = await this.read(join(this.root, "specs", `${safe(specId)}.json`));
    return raw ? FrozenSpec.parse(raw) : null;
  }

  async insertSpec(spec: FrozenSpec) {
    try {
      // "wx" = create only. An existing spec file is never overwritten.
      await this.write("specs", `${safe(spec.specId)}.json`, spec, "wx");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EEXIST") throw new SpecAlreadyExists(spec.specId);
      throw e;
    }
  }
}
