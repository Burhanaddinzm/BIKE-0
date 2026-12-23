# Try Bike[0] in 10 minutes

Bike[0] is the back office of a used bicycle-parts shop: you buy worn-out bikes cheaply, strip them, and sell
the parts. Because the shop promises **no returns**, the software is strict: a part can only be sold once a person
has verified what it is, and every "does this fit?" answer is either right or says it doesn't know.

This guide gets it running with demo data and walks you through the workshop UI. No coding needed.

## 1. Start it

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows, macOS) or Docker Engine (Linux), and Git.

```bash
git clone https://github.com/Burhanaddinzm/BIKE-0.git
cd BIKE-0
DEMO_DATA=true docker compose up -d --build
```

On **Windows PowerShell**, the last line is:

```powershell
$env:DEMO_DATA="true"; docker compose up -d --build
```

The first build takes a few minutes. Then open **http://localhost:3000/app**.

`DEMO_DATA=true` fills an empty database with two stripped donor bikes, stock with photos and prices, a part
blocked at the verification gate, an AI review queue and two half-finished builds. Your later restarts don't need
it: data stays in Docker volumes until you remove them (see [Reset](#5-stop-reset-troubleshoot)).

## 2. The four answers

Everywhere in the app, compatibility is one of four verdicts. They are the core idea of the project:

| Verdict | Meaning |
|---|---|
| **Fits** | The specs on both sides are known and they match. |
| **Fits with kit** | It works with a named adapter, shim or spacer, which is always listed. |
| **Data missing** | Something needed to decide is unknown. Missing data is **never** treated as a fit. |
| **Does not fit** | The specs are known and they don't match. |

You'll also see **Verified** and **Needs review** on catalog parts. Only verified data can back a sale.

### Estimated prices

`≈ $21 est.` is an average of online shop prices for a new part, not a price to rely on. It is off until the server has a
search key; see [Price estimates](../README.md#price-estimates).

### Simple or Expert

The **Detail** switch at the bottom of the sidebar changes how much you see, never what the answer is.

- **Simple** (the default) leads with a one-line answer ("It fits, with these extras: seatpost shim 27.2→31.6mm"),
  uses plain names for specs ("Seatpost size it takes" instead of `seatTubeIdMm`), translates standard codes
  (`ZS44` → "Zero-stack, 44mm bore"), and folds away connections that fit, raw specs and JSON editors.
  Dotted words explain themselves on hover or keyboard focus.
- **Expert** shows everything: spec keys, standard codes, the rule code on every finding, JSON spec editors,
  the full list of sources and assumptions on bike models, and the Interfaces graph.

**Help and glossary** in the sidebar lists the common tasks, explains every verdict and status, and has a
searchable glossary (plus every standard code in Expert view).

## 3. A 10-minute tour: follow one part

### Overview: the shop at a glance

![Overview](screenshots/tour/overview.png)

Stock moves left to right through the pipeline: *intake → categorised → measured → verified → listed →
reserved → sold*. The gate between *measured* and *verified* is where the no-return promise is enforced. The
cards show money spent on donors vs the value of listed stock, catalog health, and what happened recently.

### Donor bikes: buy a wreck, strip it

![Donor bike](screenshots/tour/donor-detail.png)

Open **Donor bikes → Blue 26" hardtail**. It was registered as a known bike model, so stripping it created 15
inventory items that already know what they are. The purchase price is split across the parts as *cost share*,
so you can see when a donor has paid for itself. For a bike that isn't in the catalog, you describe each part
in a line of text instead, and the parts go to **AI review** to be identified.

### Inventory: the verification gate in action

![Blocked part](screenshots/tour/item-blocked.png)

Open **Inventory → B0-000016**, a seatpost labelled 30.9mm. Someone measured it with callipers: **31.6mm**.
Under *Next step* the app refuses to verify it: either the label is wrong or it's linked to the wrong catalog
part, and selling it would mean a return. That's the point of the gate: nothing reaches the shop unless its
catalog data is verified, it's graded and photographed, and its measurements match.

**Try it:** enter `30.9` under *Measurements* and click *Save measurements*, set a price under *Details* and
click *Save details*. The blockers disappear and *Verify item* goes through.

### Inventory: a part that's ready to sell

![Listed part](screenshots/tour/item-listed.png)

Open **B0-000013**, a 54-559 tyre that passed every check. *Fits these bikes* lists every bike in the database
it fits, which is what buyers ask first. Click **Generate listing** for a ready-to-paste marketplace ad (title,
specs, condition, the bikes it fits) for OLX, Allegro, eBay or Facebook Marketplace.

### AI review: a person decides, every time

![AI review](screenshots/tour/ai-review.png)

The second donor was stripped from text descriptions. Each description became a suggestion: the parser reads
the text, the app looks for matching catalog parts and, if an AI model is configured, the model picks between
close candidates. The card says who picked the part (*exact part number*, *catalog match* or *AI pick*) and why
each candidate was offered. Nothing is saved until you click **Link to this part**, **Correct and create new
part**, or **Reject**.

### Identify a part: try the reader yourself

![Identify a part](screenshots/tour/identify.png)

**Tools → Identify a part** runs the same reader on anything you type, without saving. Try:

- `used shimano altus m310 rear mech` (slang plus a part number: linked straight to the catalog part)
- `derailer rear 7speed tourney` (typos and odd word order are fixed: it's still read as a rear derailleur, and Tourney RD-TY300 is offered)
- `shimano deore rear mech 9 speed` (no pick: the listing doesn't say which Deore variant)

### Builds: a Frankenstein bike from stock

![Build](screenshots/tour/build.png)

**Builds → Commuter from the blue hardtail frame.** Every component slot is a dot on the bike, coloured by its
verdict. Click an empty slot: *What fits here* lists what in stock (or in the whole catalog) fits everything
already on the bike, adapters included. Using a stock part reserves it for the build.

### Bike models: "what fits my bike?"

![Bike model](screenshots/tour/bike-detail.png)

**Bike models → Talon 3 (29")** shows its stock build checked against itself, and for every slot what fits it.
New retail bikes list their spec-sheet sources and which values were *not* on the sheet, so a reviewer knows
what to check first. *Start a build from this bike* copies it into a build you can modify.

## 4. Every screen in one line

| Screen | Its job | Try this |
|---|---|---|
| **Overview** | Pipeline, money in vs stock value, catalog health, recent activity | Click a pipeline stage to filter stock |
| **Donor bikes** | Register a donor; strip it from a bike model or by describing each part | Register one and strip it from *Archetype 1990s rigid steel MTB* |
| **Inventory** | Every physical part: lifecycle, measurements, photos, grade, price, fits, listing | Drag a photo onto an item; watch the blockers update |
| **AI review** | Accept, correct or reject each identification suggestion | Link one of the five demo suggestions |
| **Builds** | Assemble a bike slot by slot from stock or the catalog | In the commuter build, click the fork slot, then *Whole catalog* to see which forks fit the frame |
| **Bike models** | Retail bikes and donor archetypes with their stock builds. **Import bikes** adds more from a spreadsheet | Open *FX 1 Gen 4* and read what wasn't on Trek's spec sheet |
| **Parts catalog** | The master list of part types and their specs; verify or edit them | Open a part marked *Needs review*: it's complete but unchecked, and verifying it is a human's job |
| **Interfaces** (Expert view) | The standards parts connect through (BB shells, axles, freehubs…) and which parts use each | Click *BSA / English threaded … 68mm* to see every part that uses it |
| **Check two parts** | Ask about any two parts: pick from the catalog or describe one in words. Answers as soon as both are set, lists other parts that fit, and the link can be shared | Pick a *Marlin Gen 3* frame and a *27.2mm* seatpost: it *fits with kit* (a shim). Then try *Other seatposts*. In Expert view, edit the specs for a what-if |
| **Identify a part** | Preview what the reader makes of a description; saves nothing | Type something you'd see on a marketplace |
| **Rider fit** | Which frames a rider can stand over and reach the saddle height on | Enter your inseam and click *Find frames* |
| **Help and glossary** | Common tasks, what each verdict and status means, a searchable glossary | Search *freehub* |
| **Settings** | API key, your name for the audit log, Simple/Expert, tyre/rim table, rebuild the graph | Put your name in so the activity log shows it |

| Inventory | Parts catalog | Interfaces |
|---|---|---|
| ![Inventory](screenshots/tour/inventory.png) | ![Parts catalog](screenshots/tour/catalog.png) | ![Interfaces](screenshots/tour/interfaces.png) |
| **Check two parts** | **Rider fit** | **Settings** |
| ![Check two parts](screenshots/tour/check-two-parts.png) | ![Rider fit](screenshots/tour/rider-fit.png) | ![Settings](screenshots/tour/settings.png) |

## 5. Stop, reset, troubleshoot

```bash
docker compose down                       # stop; data is kept
docker compose down -v                    # stop and wipe everything (database, photos)
DEMO_DATA=true docker compose up -d --build   # start again with fresh demo data
docker compose logs -f api                # what the API is doing
```

- **Page doesn't load:** wait a minute after the first build, then check `docker compose ps` (the api should be *healthy*).
- **Port 3000 is taken:** set `APP_PORT=3001` (in `.env` or before the command) and open http://localhost:3001/app.
- **No demo data:** demo data only loads into an **empty** database. Run `docker compose down -v` first.

## 6. Optional: turn on the AI

The app works fully without AI. To let a local model pick between close catalog candidates, install
[Ollama](https://ollama.com), run `ollama pull qwen2.5:7b-instruct`, and add to a `.env` file next to `docker-compose.yml`:

```
AI_PROVIDER=openai
AI_MODEL=qwen2.5:7b-instruct
OPENAI_BASE_URL=http://host.docker.internal:11434/v1
AI_TIMEOUT_MS=120000
```

Then `docker compose up -d`. In *Identify a part*, `giant escape 3 frame` should now show **AI pick**. How the AI is
kept from making things up is in the [README](../README.md#4-ai-categorization-text--photos).

## 7. Where next

- **Help out:** [CONTRIBUTING.md](../CONTRIBUTING.md) and the [`good first issue`](https://github.com/Burhanaddinzm/BIKE-0/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) label. Adding a bike you know well needs no coding ([#7](https://github.com/Burhanaddinzm/BIKE-0/issues/7)).
- **API:** interactive docs at http://localhost:3000/docs. The UI uses nothing the API doesn't offer.
- **How it works:** the [README](../README.md) covers the data model, the rule engine, the inventory lifecycle and the honest limits.
