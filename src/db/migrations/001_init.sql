-- Bike[0] core schema
-- Graph model:
--   nodes: catalog_parts (product definitions) and interfaces (physical standards)
--   edges: part_interfaces  (part ── uses ──> interface)
--          compat_edges     (part ── fits ──> part, per connection, with verdict)
--   inventory_items are physical units that point at a catalog part.

create extension if not exists pgcrypto;

create table catalog_parts (
  id            uuid primary key default gen_random_uuid(),
  part_type     text not null,
  brand         text not null,
  model         text not null,
  model_code    text,
  year_from     int,
  year_to       int,
  specs         jsonb not null default '{}',
  spec_status   text not null default 'draft' check (spec_status in ('draft', 'needs_review', 'verified')),
  source        text not null default 'manual' check (source in ('seed', 'ai', 'manual', 'import')),
  origin        text check (origin in ('oem', 'aftermarket', 'china_generic')),
  verified_by   text,
  verified_at   timestamptz,
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index catalog_parts_identity on catalog_parts (part_type, lower(brand), lower(coalesce(model_code, model)));
create index catalog_parts_type on catalog_parts (part_type);
create index catalog_parts_specs on catalog_parts using gin (specs jsonb_path_ops);

create table interfaces (
  port   text not null,
  value  text not null,
  label  text,
  primary key (port, value)
);

create table part_interfaces (
  catalog_part_id uuid not null references catalog_parts(id) on delete cascade,
  port            text not null,
  value           text not null,
  primary key (catalog_part_id, port, value),
  foreign key (port, value) references interfaces(port, value)
);
create index part_interfaces_node on part_interfaces (port, value);

-- Materialised part-to-part compatibility (compatible / conditional only).
-- Rebuilt per part on write; whole table rebuilt when RULES_VERSION changes.
create table compat_edges (
  part_a         uuid not null references catalog_parts(id) on delete cascade,
  part_b         uuid not null references catalog_parts(id) on delete cascade,
  connection     text not null,
  verdict        text not null check (verdict in ('compatible', 'conditional')),
  requires       text[] not null default '{}',
  rules_version  int not null,
  primary key (part_a, part_b, connection)
);
create index compat_edges_b on compat_edges (part_b, connection);

create table bike_models (
  id           uuid primary key default gen_random_uuid(),
  brand        text not null,
  model        text not null,
  year_from    int,
  year_to      int,
  category     text,
  kind         text not null default 'retail' check (kind in ('retail', 'archetype')),
  spec_status  text not null default 'needs_review' check (spec_status in ('draft', 'needs_review', 'verified')),
  notes        text,
  created_at   timestamptz not null default now()
);
create unique index bike_models_identity on bike_models (lower(brand), lower(model), coalesce(year_from, 0));

create table bike_model_components (
  bike_model_id    uuid not null references bike_models(id) on delete cascade,
  slot             text not null,
  catalog_part_id  uuid not null references catalog_parts(id),
  primary key (bike_model_id, slot)
);

create table donor_bikes (
  id                   uuid primary key default gen_random_uuid(),
  bike_model_id        uuid references bike_models(id),
  description          text not null,
  acquisition_cost     int not null default 0, -- minor units
  currency             text not null default 'PLN',
  acquired_at          date not null default current_date,
  status               text not null default 'received' check (status in ('received', 'stripping', 'stripped', 'scrapped')),
  notes                text,
  created_at           timestamptz not null default now()
);

create sequence inventory_sku_seq;

create table inventory_items (
  id                uuid primary key default gen_random_uuid(),
  sku               text not null unique default ('B0-' || lpad(nextval('inventory_sku_seq')::text, 6, '0')),
  part_type         text,
  catalog_part_id   uuid references catalog_parts(id),
  donor_bike_id     uuid references donor_bikes(id),
  source            text not null check (source in ('used', 'new_china', 'new_oem', 'new_aftermarket')),
  condition_grade   text check (condition_grade in ('new', 'A', 'B', 'C')),
  status            text not null default 'intake' check (status in ('intake', 'categorized', 'measured', 'verified', 'listed', 'reserved', 'sold', 'scrapped')),
  raw_description   text,
  measurements      jsonb not null default '{}',
  photos            text[] not null default '{}',
  cost              int not null default 0,
  price             int,
  currency          text not null default 'PLN',
  location_bin      text,
  notes             text,
  verified_by       text,
  verified_at       timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (status in ('intake', 'scrapped') or catalog_part_id is not null)
);
create index inventory_status on inventory_items (status);
create index inventory_catalog on inventory_items (catalog_part_id);
create index inventory_donor on inventory_items (donor_bike_id);

create table categorization_runs (
  id                 uuid primary key default gen_random_uuid(),
  inventory_item_id  uuid references inventory_items(id) on delete cascade,
  input              jsonb not null,
  provider           text not null,
  model              text,
  output             jsonb not null,
  confidence         numeric(4, 3) not null,
  status             text not null default 'pending_review' check (status in ('pending_review', 'accepted', 'rejected', 'auto_accepted')),
  catalog_part_id    uuid references catalog_parts(id),
  reviewed_by        text,
  reviewed_at        timestamptz,
  created_at         timestamptz not null default now()
);
create index categorization_pending on categorization_runs (status) where status = 'pending_review';

create table builds (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  kind           text not null default 'frankenstein' check (kind in ('frankenstein', 'retail')),
  bike_model_id  uuid references bike_models(id),
  notes          text,
  created_at     timestamptz not null default now()
);

create table build_slots (
  build_id           uuid not null references builds(id) on delete cascade,
  slot               text not null,
  catalog_part_id    uuid references catalog_parts(id),
  inventory_item_id  uuid references inventory_items(id),
  primary key (build_id, slot),
  check ((catalog_part_id is null) <> (inventory_item_id is null))
);

create table audit_log (
  id         bigserial primary key,
  entity     text not null,
  entity_id  uuid not null,
  action     text not null,
  actor      text,
  data       jsonb,
  at         timestamptz not null default now()
);
create index audit_entity on audit_log (entity, entity_id);

create table meta (key text primary key, value jsonb not null);
