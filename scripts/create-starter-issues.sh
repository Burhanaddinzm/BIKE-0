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

issue "Rear shocks for full-suspension frames" "good first issue,compatibility" \
"Check rear shock eye-to-eye, stroke, mount (eyelet/trunnion) and hardware against the frame.

A complete, tested walkthrough is in [docs/adding-a-rule.md](../blob/main/docs/adding-a-rule.md). Follow it step by step and open a PR.

Fits: same eye-to-eye, stroke and mount. Fits with kit: shorter stroke (less travel), different hardware. Does not fit: longer stroke, different length or mount."

issue "Pedal thread check (9/16\" vs 1/2\")" "good first issue,compatibility" \
"Add a \`pedals\` part type and a crank ↔ pedal rule. Adult cranks use 9/16\" x 20 TPI; many kids', BMX and one-piece cranks use 1/2\" x 20 TPI. Mismatch is incompatible. See docs/adding-a-rule.md."

issue "Parser: read shock sizes (210x55) and pedal threads" "good first issue,parser" \
"Extend \`src/ai/ruleParser.ts\` to extract shock \`eyeToEyeMm\`/\`strokeMm\` from strings like \`210x55\` or \`7.875x2.0\`, and pedal thread size. Add parser tests in \`test/unit/extended.test.ts\`."

issue "Add more Shimano series to the parser" "good first issue,parser,data" \
"\`SHIMANO_SERIES\` in \`src/ai/ruleParser.ts\` maps series codes to speeds and cable-pull family. Add series you can cite from Shimano's dealer manuals (si.shimano.com), one PR per family is fine."

issue "Show rider fit inside a build" "good first issue,ui" \
"On the build page, when a frame (and optionally a seatpost) is filled, let the user enter inseam and show \`POST /v1/fit/check\` results."

issue "Form per part type for catalog specs" "help wanted,ui" \
"Replace the JSON spec editor with a generated form: \`GET /v1/registry\` already exposes required fields and the allowed values for every standard. Keep a 'raw JSON' toggle for power users."

issue "Electronic shifting (Di2, AXS)" "help wanted,compatibility" \
"Model electronic shifters/derailleurs: new actuation families, wire vs wireless, battery and junction compatibility, generation cross-compatibility."

issue "Rack, fender and kickstand mounts" "help wanted,compatibility" \
"Frame/fork eyelets and kickstand plates ↔ accessories. Especially useful for city/touring donor bikes."

issue "Load a verified ETRTO tyre/rim chart" "help wanted,data" \
"The default tyre/rim width table is calibrated to a few ISO points only. Provide a verified chart (with source) via \`PUT /v1/settings/tire-rim-table\` or as the new default in \`src/domain/rules.ts\`."

issue "Publish the Docker image to GHCR on tags" "help wanted" \
"Add a release workflow that builds and pushes \`ghcr.io/<owner>/bike0-core\` on version tags, while keeping \`docker compose up -d --build\` working for source deployments."

echo "Done."
