-- Photo storage metadata (bytes live on local disk or S3-compatible storage)
create table photos (
  id                 uuid primary key default gen_random_uuid(),
  inventory_item_id  uuid references inventory_items(id) on delete cascade,
  storage            text not null check (storage in ('local', 's3')),
  storage_key        text not null,
  content_type       text not null,
  bytes              int not null,
  sha256             text not null,
  created_at         timestamptz not null default now()
);
create index photos_item on photos (inventory_item_id);

create index if not exists compat_edges_a on compat_edges (part_a, connection);
