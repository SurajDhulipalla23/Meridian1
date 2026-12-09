-- Whiteboard storage. Documents are validated in the app (zod) and stored as jsonb.

create table boards (
  id          text primary key,
  name        text not null,
  updated_at  timestamptz not null,
  doc         jsonb not null
);

create table comments (
  id          text primary key,
  board_id    text not null references boards(id) on delete cascade,
  status      text not null check (status in ('open','answered','rejected','resolved')),
  created_at  timestamptz not null,
  doc         jsonb not null
);
create index comments_board_idx on comments(board_id);

-- Frozen specs are append-only. The trigger makes that a database guarantee,
-- so no code path (or dashboard edit) can silently change a submitted spec.
create table specs (
  id            text primary key,           -- "<board_id>@v<version>"
  board_id      text not null references boards(id),
  version       int  not null,
  content_hash  text not null,
  frozen_at     timestamptz not null,
  doc           jsonb not null,
  unique (board_id, version)
);

create function specs_are_immutable() returns trigger language plpgsql as $$
begin
  raise exception 'specs are immutable (attempted % on %)', tg_op, old.id;
end $$;

create trigger specs_no_update_or_delete
  before update or delete on specs
  for each row execute function specs_are_immutable();
