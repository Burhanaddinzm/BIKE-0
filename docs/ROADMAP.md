# Roadmap & starter issues

Run `scripts/create-starter-issues.sh` once after pushing to turn this list into labelled GitHub issues (it uses the `gh` CLI).

## Good first issues

| Issue | Where | Notes |
|---|---|---|
| Rear shocks for full-suspension frames | `src/domain/` | Fully worked example in [adding-a-rule.md](adding-a-rule.md) |
| Pedal thread check (9/16" vs 1/2") | `src/domain/` | Crank arm ↔ pedal; kids' and BMX cranks use 1/2" |
| Parser: read `210x55` shock sizes and `9/16"` pedal threads | `src/ai/ruleParser.ts` | Pair with the two rules above |
| More Shimano series in `SHIMANO_SERIES` | `src/ai/ruleParser.ts` | e.g. Deore M4100, Cues FD/shifters; cite the dealer manual |
| Show the rider-fit result inside a build | `web/src/` | Reuse `/v1/fit/check` on the build's frame + seatpost |

## Help wanted

| Issue | Notes |
|---|---|
| Form per part type for catalog specs | Replace the JSON editor using `/v1/registry` (required fields + standards) |
| Electronic shifting (Di2, AXS) | New actuation families; battery/junction compatibility |
| Rack, fender and kickstand mounts | Frame/fork eyelets ↔ accessories; good for city bikes |
| Verified ETRTO tyre/rim chart | Replace the default table via `PUT /v1/settings/tire-rim-table`; cite the chart |
| Bench-tested cross-compatibility combinations | Add to `RD_CROSS` / `FD_CROSS` as `conditional` with your notes |
| Publish the Docker image to GHCR from CI | On tags; keep `docker compose up -d --build` working |

## Later

* E-commerce front end consuming this API (separate repository).
* Barcode/QR labels for storage bins and SKUs.
* Multi-shop inventory (locations).
