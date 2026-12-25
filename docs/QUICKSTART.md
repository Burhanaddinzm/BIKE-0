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
| **Fits with kit** | It works with a named adapter, shim, spacer or small job, which is always listed. |
| **Data missing** | Something needed to decide is unknown. Missing data is **never** treated as a fit. |
| **Does not fit** | The specs are known and they don't match. |

Two parts that never touch each other get **Nothing to check** instead of a verdict.

A green **Guaranteed** is stronger than *Fits*: a person has also checked the data on both sides. It is the only
answer to promise a customer. The demo catalog still has many parts marked **Needs review**, so you'll often see
*Fits* with a note such as "frame not checked yet". That is on purpose.

### Simple or Expert

The **Detail** switch at the bottom of the sidebar changes how much you see, never what the answer is.

- **Simple** (the default) leads with a one-line answer ("It fits, with these extras: seatpost shim 27.2→31.6mm"),
  uses plain names for specs ("Seatpost size it takes" instead of `seatTubeIdMm`), translates standard codes
  (`ZS44` → "Zero-stack, 44mm bore"), and folds away connections that fit, raw specs and JSON editors.
  Dotted words explain themselves on hover or keyboard focus.
- **Expert** shows everything: spec keys, standard codes, the rule code on every finding, JSON spec editors,
  the full list of sources and assumptions on bike models, and the Interfaces graph.

### Estimated prices

`≈ $25 est.` is the average of what online shops ask for a part, new. It is a guide, not a price to rely on, and it
never changes your own prices. The feature is off until the server has a search key, so a fresh install shows no
estimates; see [Price estimates](../README.md#8-price-estimates). **The estimated prices in the screenshots below
are made-up examples.**

## 3. A 10-minute tour: follow one part

### Overview: the shop at a glance

![Overview](screenshots/tour/overview.png)

The top panel lists what people usually come to do. Below it, stock moves left to right through the pipeline:
*intake → categorized → measured → verified → listed → reserved → sold*. The gate before *verified* is where the
no-return promise is enforced. Further down are catalog health and what happened recently.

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
click *Save details*. *Next step* now says that all checks pass, and *Verify item* goes through.

### Inventory: a part that's ready to sell

![Listed part](screenshots/tour/item-listed.png)

Open **B0-000013**, a 54-559 tyre that passed every check. *Fits these bikes* lists every bike in the database
it fits, which is what buyers ask first, and says whose data nobody has checked yet. Click **Generate listing** for
a ready-to-paste marketplace ad (title, specs, condition, bikes) for OLX, Allegro, eBay or Facebook Marketplace.
The ad only says *Fits these bikes* where both sides are verified; the others go under *Should fit these bikes*,
with a line asking the buyer to compare the sizes.

### AI review: a person decides, every time

![AI review](screenshots/tour/ai-review.png)

The second donor was stripped from text descriptions. Each description became a suggestion: the parser reads
the text, the app looks for matching catalog parts and, if an AI model is configured, the model picks between
close candidates. The card says who picked the part (*exact part number*, *catalog match* or *AI pick*) and why
each candidate was offered. Nothing is saved until you click **Link to this part**, **Correct and create new
part**, or **Reject**.

### Identify a part: try the reader yourself

![Identify a part](screenshots/tour/identify.png)

**Identify a part** runs the same reader on anything you type, without saving. Try:

- `used shimano altus m310 rear mech` (slang plus a part number: linked straight to the catalog part)
- `derailer rear 7speed tourney` (typos and odd word order are fixed: it's still read as a rear derailleur, and Tourney RD-TY300 is offered)
- `shimano deore rear mech 9 speed` (no pick: the listing doesn't say which Deore variant)

### Check two parts: will this fit?

![Check two parts](screenshots/tour/check-two-parts.png)

The quickest question in the shop. Pick a *Marlin Gen 3* frame and a *27.2mm* seatpost: it *fits with kit*, and the
kit is a shim. **Other options** lists what else in the catalog would fit in its place. Not in the catalog? Choose
**Describe it** and type what you know. The link in the address bar holds both parts, so you can send the answer to
somebody. Now try a *Domane AL carbon* fork in the *single-speed / track* frame: it has the right length, and it
still doesn't go through the head tube.

### Builds: a Frankenstein bike from stock

![Build](screenshots/tour/build.png)

**Builds → Commuter from the blue hardtail frame.** Every component slot is a dot on the bike, coloured by its
verdict. Click *Rear tyre*: *What fits here* lists what in stock fits everything already on the bike, adapters
included. *Whole catalog* looks beyond your shelf, and *Unverified too* adds parts nobody has checked yet (the
demo's forks are all of that kind). A stock part you use is kept for this build. **Delete build** puts its parts
back on the shelf.

### Bike models: "what fits my bike?"

![Bike model](screenshots/tour/bike-detail.png)

**Bike models → Talon 3 (29")** shows its stock build checked against itself, and for every slot what fits it.
Retail bikes link the maker's spec sheet and list which values were *not* on it, so a reviewer knows
what to check first. *Start a build from this bike* copies it into a build you can modify.

### Import bikes: add your own from a spreadsheet

![Import bikes](screenshots/tour/import-bikes.png)

**Bike models → Import bikes.** Download the template, fill in one row per bike, and drop the file back. Every bike
is checked part by part first, and problems are explained in plain words. Nothing is saved until you click *Import*.
The full guide is [ADDING_BIKES.md](ADDING_BIKES.md).

### Parts catalog: one part, everything about it

![Catalog part](screenshots/tour/catalog-part.png)

A catalog part is a product; the items on your shelf point to it. The page shows its specs, the places on the bike
where it meets other parts and which ones fit, the estimated price with the shops behind it, and how many you have.
**Verify part** is a person's signature: do it only with the maker's spec sheet open. Changing the specs later takes
the signature back.

### Help and glossary

![Help and glossary](screenshots/tour/help.png)

What each answer and status means, the common tasks, and a searchable list of bike words. Type *freehub*.

## 4. Every screen in one line

| Screen | Its job | Try this |
|---|---|---|
| **Overview** | Common tasks, pipeline, money in vs stock value, catalog health, recent activity | Click a pipeline stage to filter stock |
| **Donor bikes** | Register a donor; strip it from a bike model or by describing each part | Register one and strip it from *Archetype 1990s rigid steel MTB* |
| **Inventory** | Every physical part: lifecycle, measurements, photos, grade, price, fits, listing | Search `m310`, then drag a photo onto an item and watch *Next step* |
| **AI review** | Accept, correct or reject each identification suggestion | Link one of the five demo suggestions |
| **Builds** | Assemble a bike slot by slot from stock or the catalog | In the commuter build, click the fork slot, then *Whole catalog* and *Unverified too* |
| **Bike models** | Retail bikes and donor archetypes with their stock builds; import more | Open *FX 1 Gen 4* and read what wasn't on Trek's spec sheet |
| **Parts catalog** | The master list of parts and their specs; verify or edit them | Open a part marked *Needs review*: it's complete but unchecked |
| **Interfaces** (Expert view) | The standards parts connect through (bottom bracket shells, axles, freehubs…) and which parts use each | Click *BSA / English threaded … 68mm* to see every part that uses it |
| **Check two parts** | Does it fit, what extra would you need, what else would fit | *Describe it* with `27.2 seatpost`. In Expert view, edit the specs for a what-if |
| **Identify a part** | Preview what the reader makes of a description; saves nothing | Type something you'd see on a marketplace |
| **Rider fit** | Which frames a rider can stand over and reach the saddle height on | Enter your inseam and click *Find frames* |
| **Help and glossary** | What each verdict and status means, a searchable glossary | Search *freehub* |
| **Settings** | API key, your name for the activity log, Simple/Expert, price-estimate progress, tyre/rim table | Put your name in so the activity log shows it |

| Inventory | Parts catalog | Interfaces |
|---|---|---|
| ![Inventory](screenshots/tour/inventory.png) | ![Parts catalog](screenshots/tour/catalog.png) | ![Interfaces](screenshots/tour/interfaces.png) |
| **Check two parts, Expert view** | **Rider fit** | **Settings** |
| ![Check two parts in Expert view](screenshots/tour/check-two-parts-expert.png) | ![Rider fit](screenshots/tour/rider-fit.png) | ![Settings](screenshots/tour/settings.png) |

## 5. Stop, reset, troubleshoot

```bash
docker compose down                       # stop; data is kept
docker compose down -v                    # stop and wipe everything (database, photos)
DEMO_DATA=true docker compose up -d --build   # start again with fresh demo data
docker compose logs -f api                # what the API is doing
```

After an update (`git pull`), run `docker compose up -d --build` again. The first start may take a few seconds longer:
when the compatibility rules changed, every stored answer is worked out again.

- **Page doesn't load:** wait a minute after the first build, then check `docker compose ps` (the api should be *healthy*).
- **Port 3000 is taken:** set `APP_PORT=3001` (in `.env` or before the command) and open http://localhost:3001/app.
- **No demo data:** demo data only loads into an **empty** database. Run `docker compose down -v` first.
- **"Server not reachable" in the sidebar:** the page is open but the API isn't running. `docker compose logs api` says why.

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

- **Help out:** [CONTRIBUTING.md](../CONTRIBUTING.md) and the [`good first issue`](https://github.com/Burhanaddinzm/BIKE-0/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) label. Adding a bike you know well needs no coding: [ADDING_BIKES.md](ADDING_BIKES.md).
- **API:** interactive docs at http://localhost:3000/docs. The UI uses nothing the API doesn't offer.
- **How it works:** the [README](../README.md) covers the data model, the rule engine, the inventory lifecycle and the honest limits.
