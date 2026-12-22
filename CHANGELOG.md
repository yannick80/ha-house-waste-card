# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versions follow
[Semantic Versioning](https://semver.org/).

## Unreleased

## 0.1.0 - 2026-12-22

### Added

- House waste card (`custom:house-waste-card`): the next collections as
  tiles side by side, each with the bin's icon and colour, its
  name and *today*, *tomorrow* or *in 5 days*. Today and tomorrow are
  highlighted.
- Dates in the card: `schedule` with a year, one line per bin and short
  dates (`Papier: 19.1. 16.2. 16.3.`). A typo is reported with the bin and
  the text; two weeks before the last date the card reminds you to enter
  the new year.
- Dates from one or more calendar entities (`entity`), alone or together
  with `schedule`.
- The kind of waste is read from the bin name or event title (German and English
  keywords for general waste, organic, recycling, paper, garden waste,
  Christmas tree, glass, bulky and hazardous waste); own kinds with `types`.
- Options: `count` (default 3), `exclude` for bins you do not have,
  `hide_today_after` (default 10:00), `days_ahead`, `hide_names`,
  `hide_title`, several calendars.
- Visual editor, German and English interface.
