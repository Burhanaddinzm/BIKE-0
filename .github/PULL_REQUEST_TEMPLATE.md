## What this changes

<!-- One or two sentences. Link the issue: "Closes #123". -->

## Type

- [ ] Compatibility rule (new or changed)
- [ ] Catalog / seed data
- [ ] Part identification (parser / AI)
- [ ] Workshop UI
- [ ] Infrastructure / docs

## Checklist

- [ ] Missing data returns `unknown`, never `compatible`
- [ ] Adapters/shims are `conditional` and listed in `requires`
- [ ] Tests cover fits, fits-with-kit, does-not-fit and missing data
- [ ] `RULES_VERSION` bumped (if rule logic changed)
- [ ] New migration added (if schema changed; applied migrations untouched)
- [ ] New routes documented in `src/routes/docs.ts`

## Sources

<!-- For any spec data: manufacturer spec sheet, dealer manual or tech doc links. Required for data changes. -->
