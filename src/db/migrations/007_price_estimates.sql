-- Estimated market prices, averaged from current online shop offers. Estimates only: nothing here is an asking
-- price (inventory_items.price) and no verdict or sale gate reads it.
create table price_estimates (
  catalog_part_id uuid primary key references catalog_parts(id) on delete cascade,
  status      text not null check (status in ('ok', 'no_offers')),
  currency    text not null,
  country     text not null,
  provider    text not null,
  query       text not null,               -- what was searched; a different query (part edited) voids the row
  basis       text not null check (basis in ('exact', 'similar')),
  confidence  text check (confidence in ('high', 'medium', 'low')),
  average     int,                         -- minor units, like every other price
  low         int,
  high        int,
  shops       int not null default 0,      -- shops behind the average, one price each
  offers      jsonb not null default '[]', -- the offers behind the average, so a person can check them
  rejected    int not null default 0,      -- results left out: other parts, bundles, used, outliers
  fetched_at  timestamptz not null default now(),
  check (status <> 'ok' or (average is not null and low is not null and high is not null and confidence is not null))
);
create index price_estimates_age on price_estimates (fetched_at);

-- Searches spent per calendar month (UTC), so a paid search quota is never overrun.
create table price_usage (
  month    text primary key,
  searches int not null default 0
);
