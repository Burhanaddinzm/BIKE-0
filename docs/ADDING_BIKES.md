# Adding bikes

You can add a bike without writing code. Describe it in a **bike pack**: a JSON file, or a spreadsheet saved as CSV. A pack can go in two places:

* **Into the repository**, so every shop gets the bike. Put the file in `catalog/bikes/` and open a pull request. It is seeded like the built-in bikes and checked by the tests.
* **Into your own shop only.** Go to **Bike models → Import bikes** in the workshop UI, or call `POST /v1/bike-models/import`.

![Import bikes](screenshots/tour/import-bikes.png)

Both routes run the same checks. A bike that fails a check is not saved.

## The quick way: a spreadsheet

1. Download the templates from **Bike models → Import bikes**. They are also in `catalog/templates/`.
   * `bikes.csv` has one row per bike.
   * `parts.csv` is only needed for parts the catalog doesn't have yet.
2. Fill in one row per bike. Each part column takes one of these:
   * a part number already in the catalog, e.g. `RD-M360-SGS` or `BB-UN300 68x122.5`;
   * the brand and model exactly as the catalog shows them, e.g. `Generic 27.2mm alloy seatpost`;
   * the key of a part you add in `parts.csv` (or a built-in key such as `seatpost_27.2`).
3. Save both sheets as CSV (UTF-8) and drop them on the import page. Each bike is checked as soon as you add the files. When the list shows no problems, click **Import**.

Excel in many European countries saves CSV files with semicolons and decimal commas (`27,2`). Those files work as they are, and so do tab-separated ones.

To find what to write in a part column, search **Parts catalog**. The part number is in the *Part number* column. In Expert view, the import page also shows how each cell was read.

### Bikes sheet columns

| Column | Required | What goes in it |
|---|---|---|
| `brand`, `model` | yes | As the maker writes them. Add the drivetrain when one model came in several specs, e.g. `Big.Nine 20 (3x8)` |
| `year_from`, `year_to` | recommended | Model years this build applies to |
| `category` | yes | `mtb`, `hybrid`, `road`, `gravel` or `city` |
| `kind` | no | `retail` (default) or `archetype` (a typical donor bike, not a specific model) |
| `notes` | recommended | One or two sentences a mechanic should know, e.g. what changed between years |
| `sources` | yes for retail | Link to the maker's spec sheet. Separate several links with ` \| ` |
| `unverified` | yes, if anything was guessed | Every value that is **not** on the spec sheet. Separate entries with ` \| ` |
| one column per slot | | The part in that slot (see below) |

The slots are `frame`, `fork`, `headset`, `stem`, `handlebar`, `seatpost`, `saddle`, `dropper_remote`, `bottom_bracket`, `crankset`, `chain`, `cassette`, `rear_derailleur`, `front_derailleur`, `shifter_rear`, `shifter_front`, `brake_lever_front`, `brake_lever_rear`, `wheel_front`, `wheel_rear`, `tire_front`, `tire_rear`, `brake_front`, `brake_rear`, `rotor_front`, `rotor_rear`, `drive_unit`, `battery`, `ebike_display` and `rear_shock`. Leave a column empty when the bike doesn't have that part, e.g. no front derailleur on a 1x bike.

Some parts fill more than one slot. Combined brake/shift levers (ST-EF505, STI) go in both the shifter slot and the brake lever slot on their side.

### Parts sheet columns

| Column | What goes in it |
|---|---|
| `key` | Your name for the part. Use lowercase letters, digits and `_`, e.g. `frame_crossway_20` |
| `part_type` | `frame`, `fork`, `crankset`, `wheel`, `tire`, … (all 25 are in the *Part type* list of **Parts catalog → Add a catalog part**; `GET /v1/registry` has them as they are written here) |
| `brand`, `model` | As printed on the part or the spec sheet |
| `model_code` | The maker's part number, if there is one |
| `origin` | `oem`, `aftermarket` or `china_generic` |
| `trust` | Only `true` for **Generic** parts whose name is their whole spec, such as a 27.2mm seatpost or a 40-622 tyre |
| `specs` | The part's specs as JSON (optional) |
| `spec.<field>` | One spec per column, e.g. `spec.seatTubeIdMm` = `27.2`, `spec.rearAxle.olnMm` = `135` |

Spec cells are read like this:

* `27.2` or `27,2` is a number, and `true` or `false` (in any case) is yes/no. Write a thousand without a separator: `1000`.
* `28; 38; 48` is a list. A list with one item ends with `;`, e.g. `122.5;`.
* `{…}` or `[…]` is JSON.
* Anything else is text.

You can mix the `specs` column and `spec.` columns. **Parts catalog → Add a catalog part** lists the fields each part type needs and the allowed values; every field is in `src/domain/partTypes.ts`. The quickest start is a similar part: open it in **Parts catalog**, click **Edit** and copy its specs into the `specs` column (then close the dialog without saving).

## The JSON way

`catalog/templates/bike-pack.json` has the same content as the CSV templates:

```json
{
  "parts": [ { "key": "frame_example_hybrid", "partType": "frame", "brand": "Example", "model": "…", "specs": { … } } ],
  "bikes": [
    {
      "brand": "Example", "model": "Hybrid 1", "yearFrom": 2024, "yearTo": 2024, "category": "hybrid",
      "notes": "…",
      "sources": ["https://…"],
      "unverified": ["BB shell width 68mm assumed"],
      "components": { "frame": "frame_example_hybrid", "rear_derailleur": "RD-M310", … }
    }
  ]
}
```

A file may also hold a single bike object with its own `"parts"` list. Unknown fields are rejected instead of being ignored, so a typo such as `"colour"` or `"wheels"` shows up as a problem.

## What is checked

Every bike must pass these checks before it is saved:

* **Every part exists**: in the pack, in the built-in catalog, in another pack in `catalog/bikes/`, or (for a shop import) in your catalog. A reference that matches two parts is refused; use the key or the part number instead.
* **Every part is in a slot it can fill.** For example, a seatpost cannot go in the saddle slot.
* **The specs are valid** for each new part's type. A part missing a required field is saved as a *draft*, and a draft never backs a fit.
* **The stock build is complete and buildable.** All required slots are filled, and no connection is *does not fit* or *missing data*. *Fits with kit* is allowed. The kit is shown, e.g. "manufacturer approval for this tyre/rim width".
* **Retail bikes link a source.**
* **The bike is new.** The same brand, model and first year cannot be imported twice. New parts that match an existing catalog part (same type, brand and part number) reuse it instead of creating a duplicate.

Imported bikes and parts are always marked **needs review**: they can be used straight away, but no fit is *guaranteed* until a person has verified the parts. Bikes in `catalog/bikes/` must also pass the invariant tests, which drop each spec field in turn and check the verdict never gets better.

## House rules for data

These rules keep the no-returns promise honest:

1. **Enter only what the maker's spec sheet says.** If a value comes from elsewhere (a retailer, a similar model, a rule of thumb), it goes in `unverified`.
2. **When a limit isn't published, use the stock part.** Use the stock tyre width as the max tyre, the stock rotor as the max rotor, and the stock fork travel as the max travel. This can refuse a part that would have fitted, but it never approves one that doesn't.
3. **If the sheet is ambiguous, leave the bike out.** Examples are two drivetrains under one name, or a fork travel the frame doesn't list.
4. **Name the year and drivetrain.** A model name often covers several builds.

## Checking a pack from the command line

```
npm run bikes:check                                    # every pack in catalog/bikes/
npm run bikes:check -- my-bikes.csv my-parts.csv       # any CSV pair (the parts file name ends in parts.csv)
npm run bikes:check -- my-pack.json
```

Each bike gets a line saying it builds, what kit it needs, or exactly which slot failed and why. The command exits with code 1 if anything fails.

In `catalog/bikes/`, a CSV pack is a pair of files with the same stem: `<name>.bikes.csv` and, if needed, `<name>.parts.csv`. Part keys must be unique across all packs and the built-in catalog.

## API

```
POST /v1/bike-models/import
{ "json": { …pack… } }                                    # or
{ "bikesCsv": "brand,model,…", "partsCsv": "key,part_type,…" }
+ "dryRun": false                                         # default true: check only
```

The response lists every bike with its verdict, the kit it needs, its problems and where each part came from. It also lists the new parts and the reused ones. Nothing is written unless every bike passes. `GET /v1/bike-models/import/templates/{bike-pack.json|bikes.csv|parts.csv}` returns the templates.
