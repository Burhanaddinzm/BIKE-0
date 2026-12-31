#!/usr/bin/env bash
# Creates labels and starter issues from docs/ROADMAP.md on the current GitHub repo.
# Needs the GitHub CLI, authenticated:  gh auth login
# Usage: scripts/create-starter-issues.sh            (run once, after the first push)
set -euo pipefail

command -v gh >/dev/null || { echo "Install the GitHub CLI: https://cli.github.com"; exit 1; }
gh repo view >/dev/null || { echo "Run this inside the cloned repo after pushing it to GitHub."; exit 1; }

label() { gh label create "$1" --color "$2" --description "$3" --force >/dev/null; }
label "good first issue" 7057ff "Small, well-scoped, guided"
label "help wanted"      008672 "Bigger piece where help is welcome"
label "compatibility"    1f6fd1 "Compatibility rules and verdicts"
label "data"             c98a0b "Catalog / seed data"
label "parser"           5b6b7c "Part identification"
label "ui"               1e8e5a "Workshop UI"

issue() {
  local title="$1" labels="$2" body="$3"
  if gh issue list --state all --search "in:title \"$title\"" --json title -q '.[].title' | grep -Fxq "$title"; then
    echo "exists: $title"; return
  fi
  gh issue create --title "$title" --label "$labels" --body "$body" >/dev/null && echo "created: $title"
}

issue "Pedal thread check (9/16\" vs 1/2\")" "good first issue,compatibility" \
"Add a \`pedals\` part type and a crank ↔ pedal rule. Adult cranks use 9/16\" x 20 TPI; many kids', BMX and one-piece cranks use 1/2\" x 20 TPI. Mismatch is incompatible. See docs/adding-a-rule.md."

issue "Parser: read pedal thread sizes" "good first issue,parser" \
"Once the pedal rule exists, extend \`src/ai/ruleParser.ts\` to read \`9/16\"\` and \`1/2\"\` pedal threads. Add cases to the golden corpus in \`test/unit/parserCorpus.test.ts\`."

issue "Add more Shimano series to the parser" "good first issue,parser,data" \
"\`SHIMANO_SERIES\` in \`src/ai/ruleParser.ts\` maps series codes to speeds and cable-pull family. Add series you can cite from Shimano's dealer manuals (si.shimano.com), one PR per family is fine."

issue "Show rider fit inside a build" "good first issue,ui" \
"On the build page, when a frame (and optionally a seatpost) is filled, let the user enter inseam and show \`POST /v1/fit/check\` results."

issue "Compare the seeded frames and forks with the makers' sheets" "good first issue,data" \
"All seeded frames and forks are \`needs_review\`. Take one you can find the maker's spec sheet for, compare every value in \`src/seed/catalog.ts\` or \`catalog/bikes/\`, and open a PR with the corrections and the link. Every shop that has to verify that part benefits."

issue "Largest chainring per frame" "help wanted,data" \
"Chainring clearance is only checked where a frame states \`maxChainringTeeth\`, and hardly any maker publishes it. Measured values with a photo, or a source, are welcome."

issue "Form per part type for catalog specs" "help wanted,ui" \
"Replace the JSON spec editor with a generated form: \`GET /v1/registry\` already exposes required fields and the allowed values for every standard. Keep a 'raw JSON' toggle for power users."

issue "Electronic shifting (Di2, AXS)" "help wanted,compatibility" \
"Model electronic shifters/derailleurs: new actuation families, wire vs wireless, battery and junction compatibility, generation cross-compatibility."

issue "Rod brakes and the old American 1\" headset" "help wanted,compatibility" \
"Roadsters (Flying Pigeon, Hero, Raleigh style) use rod brakes, and many US store cruisers have a 32.7mm head tube with a 21.1mm quill. Add both to \`src/domain/standards.ts\` and the rules that use them, so these bikes can be added. See docs/adding-a-rule.md."

issue "Rack, fender and kickstand mounts" "help wanted,compatibility" \
"Frame/fork eyelets and kickstand plates ↔ accessories. Especially useful for city/touring donor bikes."

issue "Load a verified ETRTO tyre/rim chart" "help wanted,data" \
"The default tyre/rim width table is calibrated to a few ISO points only. Provide a verified chart (with source) via \`PUT /v1/settings/tire-rim-table\` or as the new default in \`src/domain/rules.ts\`."

issue "Publish the Docker image to GHCR on tags" "help wanted" \
"Add a release workflow that builds and pushes \`ghcr.io/<owner>/bike0-core\` on version tags, while keeping \`docker compose up -d --build\` working for source deployments."

echo "Done."
