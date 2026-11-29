-- Rules v6: frames must state rearSuspension ('none' | 'full'). A missing rearShock is no longer read as "hardtail".
-- A frame with rear shock data is full suspension by definition, whoever authored it.
update catalog_parts set specs = jsonb_set(specs, '{rearSuspension}', '"full"'), updated_at = now()
  where part_type = 'frame' and specs ? 'rearShock' and not specs ? 'rearSuspension';
-- Seed frames are all hardtail/rigid (seeding only runs on an empty database).
update catalog_parts set specs = jsonb_set(specs, '{rearSuspension}', '"none"'), updated_at = now()
  where source = 'seed' and part_type = 'frame' and not specs ? 'rearSuspension';
-- Other user-created frames are NOT guessed: the re-verification audit flags them for a human to fill in.
