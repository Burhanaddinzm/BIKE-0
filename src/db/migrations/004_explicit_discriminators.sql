-- Rules v4: "not applicable" may only be concluded from known data.
-- Seatposts must state whether they are droppers; rear wheels whether they have a coaster brake.
-- Seed-authored parts get the explicit value here (seeding only runs on an empty database).
-- User-created parts are NOT guessed: the re-verification audit flags them for a human to fill in.
update catalog_parts set specs = jsonb_set(specs, '{dropper}', 'false'), updated_at = now()
  where source = 'seed' and part_type = 'seatpost' and not specs ? 'dropper';
update catalog_parts set specs = jsonb_set(specs, '{coasterBrake}', 'false'), updated_at = now()
  where source = 'seed' and part_type = 'wheel' and specs->>'position' = 'rear' and not specs ? 'coasterBrake';
