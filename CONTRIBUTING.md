# Contributing to Bike[0]

Thanks for helping. Bike[0] sells parts under a **no-return, zero-fault** promise, so the bar for compatibility logic is simple: **never call something a fit unless you're sure.** Everything below follows from that.

**New to the project?** Run it and click through first: [docs/QUICKSTART.md](docs/QUICKSTART.md) takes 10 minutes and explains what every screen is for.

## Where help matters most

| Area | Examples | Start here |
|---|---|---|
| **Bikes** | A bike you know well, from its maker's spec sheet. A spreadsheet is enough, no coding | [docs/ADDING_BIKES.md](docs/ADDING_BIKES.md) |
| **Checking seed data** | Compare a seeded frame or fork with the maker's sheet and correct what is wrong. All of them are still *needs review* | `src/seed/catalog.ts`, `catalog/bikes/` |
| **Compatibility rules** | Di2/AXS electronic shifting, pedals/cleats, rack and fender mounts | [docs/adding-a-rule.md](docs/adding-a-rule.md) |
| **Cross-compatibility data** | Shifter ↔ derailleur combinations you have bench-tested | `RD_CROSS` / `FD_CROSS` in `src/domain/rules.ts` |
| **Parts** | Correcting or adding specs, with a source | `src/seed/catalog.ts` |
| **Part identification** | More Shimano/SRAM/microSHIFT series, other brands' part numbers | `src/ai/ruleParser.ts` |
| **Workshop UI** | A proper spec form per part type (instead of JSON), better mobile layouts | `web/src/` |

Look for issues labelled [`good first issue`](../../issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) and [`help wanted`](../../issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22).

## Set up

You need Git, Docker (for Postgres) and Node.js. Docker and CI use the version in `.nvmrc`; 20 or newer works.

```bash
git clone <your fork>
cd BIKE-0
docker compose up -d db
cp .env.example .env
npm install
npm run seed
npm run demo                        # optional: donors, stock and builds to click through
npm run dev                         # API on :3000
```

The UI, in a second terminal:

```bash
npm --prefix web install
npm run web:dev                     # http://localhost:5173/app/, reloads as you edit
```

Tests need a separate database (they wipe it):

```bash
docker compose exec db createdb -U bike0 bike0_test
npm test                            # unit, fuzz and integration tests
npm run test:unit                   # without the database
npm run typecheck
npm run bikes:check                 # every bike pack in catalog/bikes/, problems in plain words
```

After changing a rule, let the fuzzer look harder than CI does:

```bash
FUZZ_RUNS=200000 FUZZ_SEED=42 npx vitest run test/unit/fuzz.test.ts
```

In Windows PowerShell, set the variables first: `$env:FUZZ_RUNS=200000; $env:FUZZ_SEED=42; npx vitest run test/unit/fuzz.test.ts`.

## The rules of the road

1. **Missing data is `unknown`, never `compatible`.** Use the `need(...)` helper in `rules.ts`; it does this for you.
2. **Adapters, shims and spacers are `conditional`** and must list what's needed in `requires`, so the shop can sell it as a kit.
3. **Cross-brand or cross-generation combinations** go in the cross tables as `conditional` ("bench test & tune"), and only if you have tested them or can cite a reliable source.
4. **Spec data needs a source.** In your PR, link the manufacturer spec sheet or dealer manual. Seed parts get `trust: true` only when the spec *is* the identity (a "27.2mm seatpost"), never for branded parts.
5. **Changed rule logic means bumping `RULES_VERSION`** in `src/domain/rules.ts`. Every deployment rebuilds the compatibility graph on boot.
6. **Growing the completeness gate** (new required fields) is fine: verified parts that no longer pass are downgraded automatically by the re-verification audit. Say so in the PR.
7. **Every rule ships with tests**, covering fits, fits-with-kit, does-not-fit and missing data. The invariant and fuzz tests check it too, as long as the test parts include its part types (`test/fixtures/modernParts.ts` holds the ones the seed catalog lacks).
8. **"Nothing to compare" is not a fit.** A rule returns an empty list only when it *knows* the check doesn't apply; the UI then says *Nothing to check*.

## Code style

* TypeScript strict. Arrow functions by default.
* Zod validates every input at the edge; the domain layer (`src/domain/`) is pure functions with no database access.
* Plain SQL through `pg`, no ORM. Schema changes are new files in `src/db/migrations/` (never edit an applied migration).
* Every new HTTP route needs an entry in `src/routes/docs.ts`; a test fails otherwise.
* Keep UI copy plain and specific: name things the way a mechanic would. Simple view shows no spec keys, codes or JSON.

## Pull requests

* One topic per PR. Small is good.
* CI must pass: typecheck, tests, UI build, and the `docker compose` smoke test.
* Fill in the PR template, especially **sources** for any spec data.

## Licensing

Bike[0] is licensed under [Apache-2.0](LICENSE). By submitting a contribution, you agree that it is licensed under the same terms (Apache-2.0, section 5). No separate contributor agreement is needed.

## Conduct

Be kind, assume good intent, and keep discussion about the work. See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
