# Bike[0] — Core Inventory & Compatibility Graph API

The data layer and workshop UI for a budget bicycle-parts hub. It sells used parts from stripped donor bikes, Chinese generics and OEM parts under a **no-return, zero-fault** policy, so every compatibility answer has to be right, or it has to say it doesn't know.

* **Compatibility graph:** parts link to the physical standards they use (BB shells, steerers, axles, freehubs, cable-pull families, brake and motor mounts…). A rule engine with 59 connection checks and 6 whole-bike rules returns *fits / fits with kit / data missing / does not fit*.
* **Zero-fault inventory:** nothing is listed until its catalog data is human-verified, it's graded and photographed, and its measurements match the spec (a "30.9" seatpost that measures 31.6 is blocked).
* **Donor-bike intake:** strip a known bike into pre-identified parts, or describe parts and let the offline parser, an AI model, or both suggest a match for human review.
* **Frankenstein builds:** assemble a bike from stock slot by slot; each slot shows what in stock fits.
* **Bikes without coding:** add bike models from a spreadsheet or a JSON file; every one is checked part by part before it is saved.
* **Estimated prices (optional):** what online shops ask for a part right now, always marked as an estimate.

**New here? [Try it in 10 minutes](docs/QUICKSTART.md):** one command with demo data, then a guided tour of every screen. No coding needed.

**Stack:** Node 26 (20 or newer works) · TypeScript · Fastify 5 · PostgreSQL 16 · Zod 4 · React 19 + Vite. No ORM, no graph database, no paid services required.

| Build check on a bike schematic | Verification gate | Overview |
|---|---|---|
| ![Build](docs/screenshots/build.png) | ![Gate](docs/screenshots/verification-gate.png) | ![Overview](docs/screenshots/overview.png) |

<sub>Demo data. Estimated prices in all screenshots are made-up examples.</sub>

### Deploy (one command)

```bash
docker compose up -d --build     # → http://localhost:3000  (UI at /app, API docs at /docs)
```

That builds one image with the API and the workshop UI, starts Postgres, waits for it to be healthy, runs migrations, seeds the catalog **only if the database is empty**, and starts the API with a healthcheck. Data lives in the `pgdata` and `uploads` volumes, so rebuilds and restarts keep everything, including verifications you made. Optional settings go in `.env` (copy `.env.example`; every value has a default):

| Setting | Default | |
|---|---|---|
| `POSTGRES_PASSWORD` | `bike0` | Change for anything beyond your own machine |
| `API_KEYS` | empty (auth off) | Comma-separated keys; enter one in the UI under Settings. Photo links stay public, see [Photos](#5-photos) |
| `APP_PORT` | `3000` | Host port |
| `PUBLIC_URL` | empty | Base URL of the deployment; makes photo links in marketplace listings absolute |
| `DEFAULT_CURRENCY` | `USD` | ISO 4217 code for new donors and items; existing records keep theirs |
| `SEED_ON_START` | `if-empty` | `always` re-applies seed specs (overwrites edits to seed parts), `false` disables |
| `DEMO_DATA` | `false` | `true` loads demo donors, stock and builds into an empty inventory |
| `AI_PROVIDER` | `none` | `anthropic` (+ `ANTHROPIC_API_KEY`) or `openai`; Ollama on the host works via `http://host.docker.internal:11434/v1` |
| `PRICE_PROVIDER`, `PRICE_API_KEY` | `none` | Estimated prices from online shops, see [Price estimates](#8-price-estimates) |
| `STORAGE` | `local` | `s3` with `docker compose --profile s3 up -d --build` for bundled MinIO (bucket created automatically) |

**Backups** run automatically: the `backup` service dumps the database and the photo uploads every 24 hours into `./backups` and keeps 14 days (`BACKUP_DIR`, `BACKUP_INTERVAL_HOURS`, `BACKUP_KEEP_DAYS`). Each dump is verified readable before it's kept, and the service turns unhealthy if backups stop succeeding. **Copy `./backups` off the machine** (rsync, rclone, Syncthing): a backup on the same disk doesn't survive the disk. Take one now with `docker compose run --rm backup once`; restore with `scripts/restore.sh backups/bike0-db-….dump [backups/bike0-uploads-….tar.gz]`. CI exercises the full backup-and-restore round trip.

Useful: `docker compose logs -f api`, `docker compose exec api node_modules/.bin/tsx src/seed/demo.ts --if-empty`, `docker compose down` (keeps data) / `down -v` (wipes it). Postgres is bound to `127.0.0.1` only.

### Develop

```bash
docker compose up -d db          # just the database
cp .env.example .env
npm install
npm run seed                     # migrate + seed parts/bikes + build the graph
npm run dev                      # http://localhost:3000  → interactive docs at /docs
npm test                         # unit, fuzz and integration tests (need the bike0_test DB, see CONTRIBUTING)
npm run demo                     # optional: donors, listed stock, a blocked part, AI queue, two builds
```

### Workshop UI

```bash
npm run web:build                # once: builds web/ → served by the API at http://localhost:3000/app/
# or, while changing the UI:
npm run web:dev                  # Vite on http://localhost:5173/app/ with hot reload, proxied to the API on :3000
```

A React + TypeScript admin app in `web/` for everything the core can do. **[docs/QUICKSTART.md](docs/QUICKSTART.md) walks through it with screenshots.**

The **Detail** switch in the sidebar sets how much you see, never what the answer is: **Simple** (the default) uses plain words and puts the answer first; **Expert** adds spec keys, standard codes, rule codes, JSON editors and the interface graph.

| Section | What you can do |
|---|---|
| Overview | Common tasks, the inventory pipeline with the verification gate, catalog health, spend vs listed value, recent activity |
| Donor bikes | Register a donor; strip it from a bike model (tick recovered parts) or describe each part for AI identification |
| Inventory | Search by any word (part number, bin, type); per item: the next step and what blocks it, measurements checked live against the catalog spec, photos, grade and price, which bikes it fits, and a ready-to-paste marketplace listing |
| AI review | Accept a catalog match (each shows who picked it, why it was offered and what the listing leaves open), correct and create, or reject |
| Builds | Frankenstein builds on a bike schematic: every slot is a node coloured by its verdict; pick a slot to see what in stock (or in the catalog) fits and use it. Deleting a build frees its stock parts |
| Bike models | Stock builds with self-check; "what fits my bike" per slot; start a build from a bike; **import bikes** from a spreadsheet or JSON |
| Parts catalog | Search, create, edit and duplicate parts, verify them, and see what each one fits with, place by place on the bike |
| Interfaces (Expert) | Browse standard nodes and every part attached; export the graph |
| Check two parts | Pick or describe any two parts: does it fit, what extra would you need, and what else would fit instead. The link can be shared |
| Identify a part | See what the reader makes of a description, without saving anything |
| Rider fit | Frames a rider can stand over and set the saddle right on |
| Help and glossary | Common tasks, every verdict and status explained, a searchable glossary |
| Settings | API key, your name for the audit log, price-estimate progress, tyre/rim table editor, graph rebuild |

---

## 1. Data model: a two-layer graph

```
            ┌──────────── interface nodes (physical standards) ────────────┐
            │  bb_shell=BSA:68   seatpost=27.2   freehub=HG_8_10   ...     │
            └──────▲──────────────▲───────────────▲────────────────────────┘
                   │ uses         │ uses          │ uses            (part_interfaces)
   ┌───────────────┴──┐   ┌───────┴──────┐  ┌─────┴────────┐
   │ frame (catalog)  │══▶│ seatpost     │  │ cassette     │       (compat_edges:
   └──────────────────┘fits└────────────┘  └──────────────┘        compatible | conditional
            ▲                                                       + required adapters)
            │ is-a
   ┌────────┴─────────┐
   │ inventory item   │  physical unit: measurements, grade, photos, price, status
   └──────────────────┘
```

* **Catalog parts:** 25 part types with typed, validated specs. This includes `drive_unit`, `battery`, `ebike_display`, `rear_shock` and `dropper_remote`.
* **Interface nodes:** 101 physical standards in the seed. They include BB shells, S.H.I.S. cups, crown races, axle spacing, freehub/cog interfaces, cable-pull families, IGH shifter families, brake mounts, rotor mounts, motor mounts, battery mounts, chainlines and single-speed widths.
* **Compat edges:** materialized part-to-part verdicts across **59 connection types** (about 11,500 edges for the seed catalog). They are rebuilt automatically when `RULES_VERSION` changes or when the tyre/rim table is replaced. Two parts count as neighbours only when they pass *every* check between them.
* **Inventory items** are physical units. Their *effective specs* are the catalog specs plus measured overrides: cut steerer length, thread length, worn rotor thickness, axle-to-crown and insertion depth.

## 2. The rule engine (`src/domain/`)

| Verdict | Meaning | Sellable as "guaranteed fit"? |
|---|---|---|
| `compatible` | Fits as-is | ✅ (if all data is verified) |
| `conditional` | Fits **only** with the listed adapter, shim, spacer or bench-tuning | Only as a kit |
| `unknown` | Required data is missing | ❌ never treated as a fit |
| `incompatible` | Does not fit | ❌ |

Two parts that never meet get no verdict at all: the check comes back with `applies: false` and the UI says *Nothing to check*, not *Fits*.

**"Guaranteed"** (`guaranteedFit`) is the answer the shop can promise a customer. It needs all three: the verdict is `compatible`, something was actually compared, and a person has verified the data on **both** sides. Anything short of that names the parts nobody has checked yet (`unverified`). Archetype bikes are typical examples, not a real bike, so nothing is ever guaranteed against them.

### Pairwise checks (59 connections)

* **Frame/fork core:** BB shell + width; crank spindle (JIS vs ISO, spindle length → chainline); crank spindle vs shell width; chainring clearance; S.H.I.S. cups; whether the steerer goes through the head tube at all (a tapered fork needs a 44mm bore with an external lower cup, or a bigger one); steerer and crown race vs headset (1" JIS 26.4 vs ISO 27.0); stems (quill bore, shims); bars and controls (22.2 vs 23.8); seatpost diameter/shim, minimum insertion, dropper routing and insertion depth; saddle rails.
* **Fork geometry:** the fork's length (axle to crown) vs the length the frame was designed for. Within ±10mm passes; ±20mm is conditional with the approximate head-angle change; beyond that, or over the frame's maximum length or travel, fails. A rigid fork in a suspension frame is caught.
* **Rear suspension:** every frame states `rearSuspension` (`none` or `full`); unknown is never read as hardtail. Full-suspension frames require a rear shock with matching mount and eye-to-eye; a shorter stroke is conditional (less travel), a longer one fails. Used shocks are measured (eye-to-eye, stroke ±1mm) before verification.
* **Wheels/tyres:** axle standard + spacing (with end-cap conversions); wheel size (BSD) for wheels, tyres and forks; whether the wheel can be braked there (a rim-brake wheel does not "fit" a disc-only frame); tyre clearance; tyre vs inner rim width (replaceable table); **hookless rims only take tubeless-ready (TLE/TLR) tyres**; hub motors need torque arms in open dropouts and are refused in QR suspension forks.
* **Drivetrains:** derailleur cassettes on HG, HG-11, XD/XDR, Micro Spline and Campagnolo bodies; threaded freewheels; **single-speed** freewheels (they fit flip-flop hubs too); **track cogs**, refused on freewheel hubs ("suicide hub"); **Nexus** and **3-spline** IGH sprockets; single cogs on cassette bodies (needs a spacer kit).
* **Chain width:** 5–8 speeds are one family; 9/10/11/12 are distinct; **single-speed 1/8" vs 3/32"** across chain, cog and chainring.
* **Shifting:** rear pull families (Shimano legacy, Dyna-Sys, MTB-11/12, road-11, LinkGlide, SRAM 1:1, SRAM Exact, Campagnolo, microSHIFT Advent/Advent X/Acolyte); **internal-hub shifters** must match the hub; an IGH shifter can't drive a derailleur; a derailleur on a fixed gear is refused.
* **Cross-compatibility tables** (`RD_CROSS`, `FD_CROSS`): documented cross-brand and cross-generation combinations come back `conditional` ("bench test & tune"); everything else is strict equality. Examples: Shimano road-11 shifter + 10s Dyna-Sys derailleur; SRAM MTB front shifter + Shimano MTB front derailleur; Shimano road legacy ↔ road-11 front derailleur is explicitly incompatible.
* **Brakes:** multiple mounts per frame/fork (best mount wins); caliper reach and nut type; disc mount types and adapters; lever pull (long-pull lever on short-pull brake is unsafe); hydraulic fluid and system; rotor mount; rotor size; **rotor thickness vs the caliper's accepted range, using the measured thickness for used rotors.**
* **E-bike:** a BB-shell conversion kit (Bafang BBS / Tongsheng) must match shell family and width, and comes with a clearance test-fit condition; frame motor mounts (Bosch Gen 2/3/4, STEPS, Yamaha, Brose, Bafang M) are matched exactly; motor crank interface; motor ↔ battery system and voltage (a generic battery is conditional); battery BMS current ≥ controller current; battery mount (bottle bosses / rack / integrated); display system; display clamp.

### Whole-bike rules (6)

| Rule | What it checks |
|---|---|
| `rd-capacity` | Derailleur wrap ≥ cassette spread + chainring spread |
| `steerer-length` | **Threadless:** steerer ≥ head tube + headset stack + stem − 3. **Threaded:** steerer ≈ head tube + stack (too short = locknut won't engage; too long = spacers), and **thread length reaches the top cup** |
| `chainline` | Derailleur: crank chainline (shifted by BB spindle length; a mid-drive brings its own) vs frame design, which is derived from rear spacing if not stated (130→43.5, 135→48.5, 148 Boost→52, 157→55). Single/fixed/IGH: ring line vs sprocket line within 1.5mm |
| `chain-tension` | Single/IGH on vertical dropouts needs a tensioner; **fixed on vertical dropouts is refused**; horizontal/track/sliding dropouts or an eccentric BB pass |
| `rear-suspension` | A frame that doesn't say whether it has rear suspension leaves the build *data missing*: nobody can tell if a rear shock belongs in it |
| `ebike-system` | One motor; no BB with a mid-drive; one voltage; one system. A part that doesn't state its system or voltage is *data missing* |

Required slots adapt to the bike: derailleur vs single/fixed/IGH, coaster brake (no rear brake or lever needed), disc (rotors), dropper (remote), full suspension (rear shock), e-bike (motor on a motor frame, battery and display; no BB with a mid-drive).

### How the rules are kept honest

Three layers of tests, all run by CI:

* **Cases:** hand-written pairs and builds that fit, fit with a kit, don't fit, or miss data.
* **Invariants** over every pair the seed catalog can form: no rule fits on no data, dropping any field never improves a verdict, every kit is named.
* **Fuzzing** (`test/unit/fuzz.test.ts`): the same for thousands of made-up parts with random holes and borrowed values, so it also covers parts nobody has entered yet. `FUZZ_RUNS=200000 FUZZ_SEED=42 npx vitest run test/unit/fuzz.test.ts` looks harder.

## 3. Zero-fault inventory lifecycle

```
intake ─▶ categorized ─▶ measured ─▶ verified ─▶ listed ─▶ reserved ─▶ sold
```

`verified` is refused (HTTP 422 `ZERO_FAULT_GATE`, with a list of blockers) unless:

1. The catalog part is human-verified and complete (a per-type completeness gate with conditional fields).
2. It has a condition grade and ≥ `MIN_PHOTOS_FOR_LISTING` photos.
3. For `used` and `new_china` items, every required measurement matches the catalog spec within tolerance and every wear limit passes. Wear limits cover chains, rotors, tyres, pads, wheel true, battery resting voltage, battery capacity (≥70%) and a motor bench run.

The gate stays shut behind it:

* The same checks run again when an item is **listed** (which also needs a price) and when it is **sold**, so a part whose catalog data turned out wrong in the meantime can't be sold. It can go back to the bench.
* Changing a catalog part's specs, brand or part number sends it back to review and its stock back to *measured*. Saving it unchanged, or fixing its notes, doesn't.
* A stock part is in one build at a time, in one position (a combined shift and brake lever fills its two). Its page and its listing say when a build has it.

**Re-verification audit:** when the completeness gate grows, previously verified parts that no longer pass drop to `draft`, and their listed items go back to `measured`. This runs automatically on boot after a rules-version change, and every downgrade is written to `audit_log`.

**Marketplace listings** keep the promise too. A bike goes under *Fits these bikes* only when a person has verified the data on both sides (with the kit it needs, if any); every other match goes under *Should fit these bikes*, which asks the buyer to compare the sizes first.

## 4. AI categorization (text + photos)

```
text ─▶ parser (typo-tolerant, offline) ─▶ catalog retrieval (offline) ─┬─ decisive match ─────────────────────▶ link proposal
                                                                        ├─ fully named candidates ─▶ model picks one or none
                                                                        └─ otherwise ─▶ parser reading (AI_EXTRACT=on: model
                                                                                        classifies + extracts, grounded)
                                                                                                         all paths ─▶ review queue
```

Cheapest and safest evidence first. Most listings never need a model, and when one is needed it mostly *chooses* among existing catalog parts instead of writing specs, which is fast on CPU and cannot invent a value.

* **Parser:** Shimano part numbers and series, including Tourney → XTR, Claris → Dura-Ace, GRX, CUES and LinkGlide. It also knows SRAM MTB/Eagle/road groups, microSHIFT lines, internal hubs (Nexus, Alfine, Sturmey, Rohloff, i-Motion), coaster brakes, flip-flop/track hubs, 1/8" vs 3/32", Bafang/Tongsheng kits, voltage/watts/Wh, droppers (travel, routing, actuation), ETRTO sizes, axles, BB standards and brake types. Bare codes like `BBS02` are no longer mistaken for Shimano `BB-` parts.
* **Typos and slang:** `derailer`, `cassete`, `leavers`, `centrelock` are corrected to part words (one edit, two for long words, same first letter, never ambiguous, real words like *level* and *motor* protected); trade slang (`rear mech`, `back wheel`, `RH/LH`, `bb`, `10sp`, `mid motor`) is rewritten. Corrections are recorded on the run.
* **Catalog retrieval** (`src/services/retrieval.ts`): ranks existing catalog parts for the listing. Branded parts by part number (also short codes like `X9` and segments like `HG31` of `CS-HG31-8`), brand and model words; generic parts by the specs that tell them apart from other generics ("tyre 38-622" *is* the generic 38-622 tyre). A part that contradicts the listing (other brand, type, speeds or size) is never offered. A part number or every distinguishing spec is *decisive* and needs no model; brand plus series words is only a candidate, because a series has variants (cage length, speeds). Uses `pg_trgm` for listings without a part type.
* **Model picks** (`select_catalog_part`): only candidates the listing names completely (part or model number, or every word and number of the catalog name) are offered, up to five, and the model answers with one of their ids or `none`. A series name alone ("Deore") is never offered: it leaves the variant open. Picks are proposals: only an exact, verified part number is auto-accepted. Measured on qwen2.5:7b: catalog links 18/22 → 22/22, 0 wrong.
* **Text extraction is off by default** (`AI_EXTRACT=off`): the model does not classify or extract specs from text, because on qwen2.5:7b that got about a third of listings wrong on its own and added nothing the parser had not found. Listings without a catalog match go to review with the parser's reading. `AI_EXTRACT=on` restores classification and grounded extraction. Photos are always read by a vision model.
* **Vision:** item photos (up to `AI_MAX_IMAGES`) go to the model when it can see (`AI_VISION=auto` recognises Claude, GPT-4o/4.1/5, llava, qwen2.5vl, gemma3, llama3.2-vision and others; `on`/`off` override). It is told to **transcribe printed part numbers, never estimate dimensions**. The part number it reads is then matched against the catalog. If a model rejects images, the request is retried with text only and the run says so. Photo-only categorization needs a vision model.
* **Measuring it:** `npm run ai:eval` scores the parser alone, the configured model alone, and the combined pipeline on `golden` (cases the parser is tuned on), `hard` (messy English, later tuned on), `holdout` (frozen before that tuning: the honest measure; a failing case moves to `hard` before the parser is changed) and `catalog` (link each listing to the right seed catalog part or to none: near misses like RD-M771 → RD-M591 count as wrong). It reports type accuracy, fields found, **wrong values** and **wrong links** (the numbers that matter under a no-return policy), and what the model contributed beyond the parser. `--set holdout` runs one set. Run it before switching models: `AI_PROVIDER=openai AI_MODEL=qwen2.5:7b-instruct npm run ai:eval`. In Docker: `docker compose exec api npm run ai:eval`.
* **Local models:** on Ollama, LM Studio and vLLM the answer is requested as schema-constrained JSON (`response_format: json_schema`), not tool calling: small models misuse tools (qwen2.5:7b echoed the input back as the tool argument on every call). `AI_OUTPUT=json|tools` overrides. Model values are also *grounded*: a brand, part number, number or setting the input does not support is dropped (`src/ai/grounding.ts`).
* **Failure handling:** each model call has a timeout (`AI_TIMEOUT_MS`), truncated answers are refused, and an outage falls back to the rule parser with the error recorded on the run. Model calls run outside database transactions.
* The parser wins conflicts; invalid fields are dropped. Auto-accept happens only on an exact part-number match to a human-verified catalog part. AI never creates verified data.

## 5. Photos

`POST /v1/inventory/:id/photos` (multipart field `file`). JPEG/PNG/WebP are detected from the file's bytes rather than trusting the client. Photos are size-limited and SHA-256 hashed, and stored in `STORAGE=local` (`UPLOAD_DIR`) or `STORAGE=s3` (AWS, MinIO, R2, B2).

Once an item is verified its photos can't be removed any more; adding some is possible until it's sold.

`GET /v1/photos/:id` needs **no API key**, because marketplaces and browsers load photos without one. The address is a random id, but anyone who has the link can open it: don't photograph anything private.

## 6. Rider fit (mechanical feasibility, not a bike fit)

`POST /v1/fit/check` and `POST /v1/fit/frames` check standover clearance per discipline, plus whether the seatpost can reach saddle height (inseam × 0.883, or a supplied saddle height) without breaching minimum insertion or bottoming out. Every assumption is returned with the answer. Reach and stack *preference* is deliberately not judged.

## 7. Seed data — read this

`npm run seed` loads **320 catalog parts** (125 verified definitional, 195 `needs_review`) and **40 bikes**:

* **Donor archetypes:** 80s steel road, 90s rigid MTB, 2000s V-brake hardtail, 2010s 29er, **Dutch city bike (Nexus 3 + coaster)**, **fixed/single-speed**.
* **Retail bikes:** Trek Marlin 5 Gen 2, Giant Escape 3, Decathlon Triban RC 120, and from manufacturer spec sheets (issue #7): Decathlon Rockrider ST 520 (29"), Trek FX 1 Gen 4 (disc), Giant Talon 3 (29", 2021-2022); and a batch of global best-sellers: Specialized Rockhopper Sport 29 (2022), Specialized Sirrus 2.0 (2023), Cannondale Trail 7 (29"), Trek Marlin 7 Gen 2 (2021), Trek FX 2 Disc Gen 3, Trek Domane AL 2 Gen 3 (disc), Giant Talon 4 (29", 2022), Merida Big.Nine 20 (2021, 3x8), Cube Aim Race (29", 2023-2024), Trek Marlin 5 Gen 3 (2025, CUES 1x9), Trek Dual Sport 2 Gen 4 (2022), Cube Aim (29", 2024); and, as data packs in `catalog/bikes/`, Merida Big.Seven 20 (27.5", 2021, 3x8), Merida Big.Nine 15 (2021, 3x8), Merida Crossway 20 (2021), Scott Aspect 960 (2021-2022, 2x8), Scott Aspect 950 (2023, 2x9), Orbea Onna 50 (29", 2026), Polygon Cascade 4 (27.5", 2022, 3x8), Polygon Cascade 4 (29", 2026, CUES 1x9), Marin Fairfax 1 (2025, 3x7), and low-cost bikes from several markets: Decathlon Riverside 100 (1x6, Europe), Giant ATX with discs (27.5", Japan 2022) and with V-brakes (27.5", 2021), Polygon Cascade 3 (27.5", 3x7, Indonesia), Firefox Target (26", 3x7, India), Retrospec Harper (single speed, USA) and Ozark Trail FS.2 Slalom (29" full suspension, CUES 1x9, USA). Each of these lists its `sources` and the values that are **not** on the sheet (`unverified`); both are stored in the bike's notes.
* **Adding bikes:** no code needed. Write a JSON pack or fill in the CSV templates, then put the file in `catalog/bikes/` (for everyone) or use **Bike models → Import bikes** (for your shop). `npm run bikes:check` explains any problem in plain words. See [docs/ADDING_BIKES.md](docs/ADDING_BIKES.md).
* **Kits:** Bafang BBS02 conversion (motor, crank arms, Hailong-style battery, display) and a cable dropper + lever.

Generic/definitional parts are seeded as verified. **Branded and bike-specific values were entered from general knowledge and are `needs_review`.** That includes derailleur capacities, frame/fork geometry and A2C, chainlines, caliper rotor-thickness ranges, BBS02 specs and the Nexus hub's spacing. Verify them against manufacturer sheets before relying on the no-return promise.

That covers **every seeded frame and fork**, so on a fresh install no fit on a frame is *guaranteed* yet. Open the frame in **Parts catalog**, compare it with the maker's sheet, click **Verify part**, and its guarantees appear.

## 8. Price estimates

Every part can show an **estimated price**: the average of what online shops ask for it right now, new. Builds and bike models add those up into an **estimated value**. Estimates are a guide. They are always marked `≈ … est.`, they never change your own prices or a marketplace listing, and no verdict reads them.

They are off until you add a key for a shopping search service. In `.env`:

```
PRICE_PROVIDER=serpapi      # or serper
PRICE_API_KEY=your-key
```

Restart, and the server starts filling in prices by itself. **Settings → Price estimates** shows progress, searches used and the last error.

* **How the average is made** (`src/pricing/`): one search per part. Only new offers in the shop's currency whose title is that part count; pads, spares, bundles, other part numbers and used offers are left out. Each shop counts once, prices under half or over double the median are dropped, and fewer than three shops means no estimate. The part page lists the shops used.
* **Parts without a part number** (a 27.2mm seatpost, a 38-622 tyre) are averaged from similar ones and marked *Rough guess*. Archetype frames and forks are never looked up, and most branded frames won't have an estimate because shops rarely sell them alone. A build names whatever is missing from its total.
* **Freshness:** parts in stock or in a build are re-checked every 7 days, everything else every 30. Older prices are marked out of date. The seed catalog needs about 275 searches for one full pass. The default limit is 250 a month and 10% of it is kept back for **Check price now**, so a full pass takes longer than a month and parts you don't stock can show an older price. Parts in stock always go first. For weekly prices on a lot of stock, use a bigger plan and raise `PRICE_MONTHLY_SEARCHES`.
* **Currency:** offers are searched in the market of `DEFAULT_CURRENCY` (or `PRICE_COUNTRY`) and never converted. Part names are matched in English, so parts without a part number do best in English-speaking markets.
* **Why not eBay or Allegro directly?** eBay's API licence does not allow using its listings to model prices, and Allegro opens its offer search only to verified apps. Both services above read Google Shopping results; check that their terms suit your use.

## 9. API (v1)

**Workshop UI:** `/app/` (see above). **Interactive docs:** open `http://localhost:3000/docs` (Swagger UI, "Try it out" enabled). The OpenAPI JSON is at `/docs/json`; import it into Postman/Insomnia or generate a typed client for the e-commerce app. Request schemas are generated from the same Zod schemas the handlers validate with, so they can't drift, and a test fails if a route is added without docs. `GET /` returns a JSON index, or redirects browsers to `/docs`.

| | |
|---|---|
| `GET /v1/registry`, `GET /v1/stats` | Part types, slots, required fields, measurements, standards, connections; the overview's numbers |
| `POST /v1/compat/check` | Stateless pair or whole-build check |
| `GET/POST /v1/catalog-parts`, `GET/PATCH /:id`, `POST /:id/verify`, `GET /:id/neighbours` | Catalog, and what each part fits with (passes every check between the two) |
| `GET /v1/graph/interfaces[/:port/:value]`, `GET /v1/graph/export?compat=true`, `POST /v1/graph/rebuild` | Graph |
| `GET/POST /v1/bike-models`, `GET /:id`, `GET /:id/fits?slot=`, `POST /:id/builds` | Retail bikes and archetypes |
| `GET /v1/catalog-parts/:id/price`, `POST /:id/price/refresh`, `GET /v1/prices/status` | Estimated price with the shops behind it, check it now, and how the monthly searches are doing |
| `POST /v1/bike-models/import`, `GET /v1/bike-models/import/templates/:name` | Check (dry run) or import bikes from a JSON pack or CSV sheets |
| `GET/POST /v1/donor-bikes`, `GET /:id`, `POST /:id/strip` | Intake |
| `GET/POST /v1/inventory`, `GET/PATCH /:id`, `POST /:id/{categorize,link,measurements,transition}`, `GET /:id/{sellability,compatible-bikes}` | Stock lifecycle |
| `GET /v1/inventory/:id/listing?format=json\|text\|markdown` | Marketplace listing: title, specs, measurements and **which bikes it fits**; `publishable: false` with reasons until the item passes the gate, or while a build uses it |
| `POST /v1/inventory/:id/photos`, `GET/DELETE /v1/photos/:id` | Photos (`GET` works without a key) |
| `POST /v1/categorize`, `GET /v1/categorizations`, `POST /:id/{accept,reject}` | AI queue |
| `GET/POST /v1/builds`, `GET/DELETE /:id`, `PUT/DELETE /:id/slots/:slot`, `GET /:id/candidates?slot=` | Frankenstein builds (`scanned` / `truncated` reported) |
| `POST /v1/fit/check`, `POST /v1/fit/frames` | Rider fit |
| `GET/PUT /v1/settings/tire-rim-table` | Load your verified ETRTO chart (persisted; graph rebuilt) |

Send `x-api-key` when `API_KEYS` is set and `x-actor` for the audit trail (percent-encode names outside ASCII). Prices are integers in minor units (cents). New records use `DEFAULT_CURRENCY` (USD unless set); each donor and item stores its own currency, and totals only add up one currency.

## 10. Honest limits

* **Tables are only as good as their data.** The cross-compatibility tables list only combinations I'm confident are commonly documented, and they stay `conditional`. The default tyre/rim table matches the ISO points I could confirm, but it **is not the official ETRTO chart**: load yours via the settings endpoint. The chainline-from-spacing table is approximate.
* **E-bike:** motor-mount and system compatibility is exact-match on proprietary standards. Not checked: firmware/region speed limits, connector pinouts (flagged as a condition for generic batteries), or chainring offsets on conversion kits.
* **Untested against live services:** the vision path is tested with a fake model and the price search with a stand-in shop, not with live ones, and the S3 path is written but not tested against a real bucket (local storage is tested).
* **Chainring clearance** is checked only where a frame states its largest chainring (`maxChainringTeeth`). Hardly any maker publishes it, and no seeded frame has it.
* **Two parts are not a bike.** *Check two parts* and *Fits with* compare the two parts named. Chainline, derailleur capacity, steerer length and the like need the rest of the bike: use a build.
* **Not modelled yet:** electronic shifting (Di2/AXS), pedals and cleats, rack/fender/kickstand mounts, tubeless valves, spoke/hub internals. Each is a schema field plus a connection rule; the engine and graph pick it up automatically.
* **Candidate search** evaluates every graph-prefiltered row up to `CANDIDATE_MAX_SCAN` (default 50k) and reports `truncated` if it stops.

## Contributing

Contributions are welcome, from new compatibility rules to catalog corrections with a source. Start with [CONTRIBUTING.md](CONTRIBUTING.md) and the step-by-step guide to [adding a rule](docs/adding-a-rule.md); open work is listed in [docs/ROADMAP.md](docs/ROADMAP.md) and on issues labelled `good first issue`. Please report security issues privately (see [SECURITY.md](SECURITY.md)).

## License

[Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for attribution and bundled third-party components.
