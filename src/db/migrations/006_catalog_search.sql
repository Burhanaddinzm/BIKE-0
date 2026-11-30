-- Catalog retrieval: trigram distance on brand + model + part number, for listings whose part type is unknown.
-- pg_trgm is a trusted extension (PostgreSQL 13+); if it cannot be created, retrieval falls back to a full scan.
do $$
begin
  create extension if not exists pg_trgm;
  execute $i$create index if not exists catalog_parts_name_trgm on catalog_parts
           using gist ((lower(brand || ' ' || model || ' ' || coalesce(model_code, ''))) gist_trgm_ops)$i$;
exception when others then
  raise notice 'pg_trgm unavailable (%), catalog retrieval will scan', sqlerrm;
end $$;
