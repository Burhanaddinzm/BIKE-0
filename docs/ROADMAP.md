# Roadmap & starter issues

Run `scripts/create-starter-issues.sh` once after pushing to turn this list into labelled GitHub issues (it uses the `gh` CLI).

## Good first issues

| Issue | Where | Notes |
|---|---|---|
| Add a bike you know well | `catalog/bikes/` | No coding: a spreadsheet or JSON file, see [ADDING_BIKES.md](ADDING_BIKES.md). Issue [#7](https://github.com/Burhanaddinzm/BIKE-0/issues/7) |
| Compare a seeded frame or fork with the maker's sheet | `src/seed/catalog.ts`, `catalog/bikes/` | All 37 frames and 29 forks are *needs review*. A correction with a link to the sheet helps every shop that has to verify them |
| Pedal thread check (9/16" vs 1/2") | `src/domain/` | Crank arm ↔ pedal; kids' and BMX cranks use 1/2" |
| Parser: read `9/16"` pedal threads | `src/ai/ruleParser.ts` | Pair with the pedal rule above |
| More Shimano series in `SHIMANO_SERIES` | `src/ai/ruleParser.ts` | e.g. Deore M4100, Cues FD/shifters; cite the dealer manual |
| Show the rider-fit result inside a build | `web/src/` | Reuse `/v1/fit/check` on the build's frame + seatpost |

## Help wanted

| Issue | Notes |
|---|---|
| Form per part type for catalog specs | Replace the JSON editor using `/v1/registry` (required fields + standards) |
| Electronic shifting (Di2, AXS) | New actuation families; battery/junction compatibility |
| Largest chainring per frame | Hardly any maker publishes it, so chainring clearance is only checked where a frame states `maxChainringTeeth`. Measured values with a photo are welcome |
| Rod brakes and the old American 1" headset | Roadsters (Flying Pigeon, Hero, Raleigh style) use rod brakes, and many US store cruisers have a 32.7mm head tube with a 21.1mm quill. Neither exists in `src/domain/standards.ts`, so these bikes cannot be added yet |
| Rack, fender and kickstand mounts | Frame/fork eyelets ↔ accessories; good for city bikes |
| Verified ETRTO tyre/rim chart | Replace the default table via `PUT /v1/settings/tire-rim-table`; cite the chart |
| Bench-tested cross-compatibility combinations | Add to `RD_CROSS` / `FD_CROSS` as `conditional` with your notes |
| Publish the Docker image to GHCR from CI | On tags; keep `docker compose up -d --build` working |

## Later

* E-commerce front end consuming this API (separate repository).
* Barcode/QR labels for storage bins and SKUs.
* Multi-shop inventory (locations).
