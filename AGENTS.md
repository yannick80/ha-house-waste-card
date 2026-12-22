# AGENTS.md – ha-house-waste-card

Dashboard card that shows the next waste collections, from dates kept in
the card (`schedule`) or from a calendar: one tile per bin with its icon and "today", "tomorrow" or "in 5 days".
Distributed through HACS as a **Dashboard** (plugin) repository. Sister
project of ha-house-lights-card, ha-house-openings-card and
ha-house-climate-card; same rules.

## Working agreement

- Work on a feature branch. Commit locally, never push. Push, tags on remotes
  and GitHub releases only on explicit request.
- Commit as the agent with the attribution trailers the session provides.
- Release = two commits: the change, then `vX.Y.Z -- <summary>` that bumps
  `VERSION` in `dist/house-waste-card.js` and moves the CHANGELOG entry from
  *Unreleased* to the new version. Annotated tag `vX.Y.Z` locally.
  The release workflow refuses a tag that does not match `VERSION`.
- Semver: feature = minor, fix = patch.
- TDD: every bug gets a regression test that fails on the old code (check it).
- Never claim "tested in Home Assistant" when only the node tests and a
  mocked browser ran.

## Project structure

```
dist/house-waste-card.js   the card (single file, no build step, no deps)
tests/card.test.mjs        node tests (vm + minimal DOM stub)
hacs.json                  HACS metadata (filename, min. HA version)
.github/workflows/         validate.yml (HACS, syntax, tests), release.yml
docs/                      preview.html + render-previews.sh -> README images
README.md, CHANGELOG.md, LICENSE
```

## Card rules

- Whole file in `(function () { … })();`, syntax ≤ ES2019 (no `?.`, `??`,
  logical assignment, `.at()`, `replaceAll`, `replaceChildren`, `#private`,
  regex lookbehind).
- Every `color-mix()` has a plain fallback declaration directly before it;
  no flex/grid `gap`, no `inset`.
- Registration guarded (`customElements.get`, `window.customCards` by type).
- Render errors are caught and shown in the card (`_safeUpdate`).
- DOM built with `createElement`; event titles only via `textContent`.
- `schedule` is parsed in `setConfig` (`parseSchedule`) and a text that is no
  real date throws there, naming the bin and the text; never skip one
  silently. A number is rejected (YAML reads a lone `9.10` as 9.1).
  Schedule dates show without waiting for a calendar.
- Without a calendar, a schedule that ends within 14 days shows the `ends`
  line, a schedule that is over the `over` hint.
- Calendar: `hass.callApi("GET", "calendars/<entity>?start=…&end=…")`, read on
  the first render, on a new config, on a new day and every 30 minutes
  (1 minute after an error). `set hass` runs on every state change and must
  never start a second read while one is due or running.
- The day of an all-day event is its plain date; never run it through a
  time zone. Day differences are whole days (`dayNumber`), also across the
  change to summer time.
- `TYPES` is ordered: the first keyword that matches the event title wins.
  No keyword may hit inside an unrelated word (`ast` would match *Plastik*).
- An event with an unknown title is shown with its own title and the neutral
  icon, never dropped silently.
- All logic (`classify`, `eventDay`, `upcoming`, `whenText`, `cutoffMinutes`,
  `inkFor`, `fetchRange`, `parseSchedule`, `parseDateToken`, `lastDay`) is DOM-free and exported through the test hook.
- No silent empty card: without a calendar, with a missing calendar, while
  reading, after a failed read and without dates the card shows a line.
- Editor: load `ha-form` via `loadCardHelpers()` before use; it drops empty
  values and defaults, and keeps YAML-only settings (`types`, a calendar
  list, own `exclude` texts).

## Tests

```sh
ELECTRON_RUN_AS_NODE=1 "/Applications/Visual Studio Code.app/Contents/MacOS/Code" --test tests/*.mjs
```

Visual check: `docs/preview.html` with mocked `ha-card`/`ha-icon`, light and
dark, section and phone width (launch entry `house-waste-preview`, port 8797).
