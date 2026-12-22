<p align="center">
  <a href="https://my.home-assistant.io/redirect/marketplace_repository/?owner=yannick80&repository=ha-house-waste-card&category=plugin">
    <img alt="Open in the Home Assistant Marketplace" src="https://my.home-assistant.io/badges/marketplace_repository.svg"/>
  </a>
</p>
<p align="center">
  <a href="https://github.com/yannick80/ha-house-waste-card/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/yannick80/ha-house-waste-card?label=release"/></a>
  <a href="https://www.home-assistant.io"><img alt="HA 2024.12+" src="https://img.shields.io/badge/HA-2024.12%2B-blue.svg"/></a>
  <a href="https://github.com/yannick80/ha-house-waste-card/actions/workflows/validate.yml"><img alt="Validate" src="https://img.shields.io/github/actions/workflow/status/yannick80/ha-house-waste-card/validate.yml?branch=main&label=validate"/></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/github/license/yannick80/ha-house-waste-card.svg"/></a>
</p>

# House Waste Card

A Home Assistant dashboard card that shows which bins go out next: the next three collections side by side, each with its icon, and *today*, *tomorrow* or *in 5 days* underneath. Made for a wall panel in the kitchen.

The dates live **in the card itself**: one line per bin with its dates, copied from the paper calendar once a year. No integration, no calendar import, no sensors, no templates. If you already have a calendar with the collections in Home Assistant, the card reads that instead (or both).

![The card in light and dark theme: general waste today, recycling tomorrow, paper in 5 days; a card without title at phone width; a card with five collections from dates kept in the card](docs/preview.png)

<!-- ha-marketplace:exclude-start -->
**Contents:**
[What the card shows](#what-the-card-shows) ·
[Before you start](#before-you-start) ·
[Installation](#installation) ·
[Add the card](#add-the-card) ·
[Dates in the card](#dates-in-the-card) ·
[Dates from a calendar](#dates-from-a-calendar) ·
[How the kind of waste is recognised](#how-the-kind-of-waste-is-recognised) ·
[Options](#options) ·
[Troubleshooting & FAQ](#troubleshooting--faq) ·
[For developers](#for-developers)
<!-- ha-marketplace:exclude-end -->

## What the card shows

| Part | Shows |
|---|---|
| **Tiles** | The next collections, nearest first. Three by default (`count`). |
| **Icon** | A circle in the colour of the bin with its icon |
| **Name** | *General waste*, *Recycling*, *Paper*, … (or the event title if the kind is unknown) |
| **When** | *today* (red), *tomorrow* (amber), *in 5 days*. Today and tomorrow also get a ring around the icon. |

Two bins on the same day are two tiles. Today's collection disappears at 10:00 (`hide_today_after`), so the card does not show *today* all day for a bin that is already empty.

Two weeks before the last date you entered, the card adds the line *Dates entered only until 30.12.2027*, so you remember to enter the new year.

<details>
<summary>German interface (Deutsch)</summary>

![Die Karte auf Deutsch, helles und dunkles Theme](docs/preview-de.png)

</details>

## Before you start

- [ ] **Home Assistant 2024.12 or newer.**
- [ ] **Your collection dates**, from the paper calendar or the website of your waste company.

<!-- ha-marketplace:exclude-start -->
## Installation

### Home Assistant 2026.11 and newer (Marketplace)

[![Open Marketplace repository on My Home Assistant](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=yannick80&repository=ha-house-waste-card&category=plugin)

Or go to **Settings** > **Marketplace** > **Add from link**, enter `https://github.com/yannick80/ha-house-waste-card` (type **Dashboard**), install, and reload the browser.

### Home Assistant 2026.10 and older (HACS)

[![Open in HACS on My Home Assistant](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=yannick80&repository=ha-house-waste-card&category=plugin)

In HACS, add `https://github.com/yannick80/ha-house-waste-card` as a custom repository of type **Dashboard**, download it, and reload the browser.

### Manual installation

1. Copy `house-waste-card.js` to `config/www/`.
2. Under **Settings** > **Dashboards** > three dots > **Resources**, add `/local/house-waste-card.js?v=0.1.0` as **JavaScript module**.
3. Reload the browser. Raise the `?v=` number after each update.
<!-- ha-marketplace:exclude-end -->

## Add the card

Search for **House Waste** in the card picker and enter your dates under the first option, or paste the YAML below and change it.

## Dates in the card

`schedule` holds a year, under it one line per bin, and behind it the dates as *day.month.* separated by spaces:

```yaml
type: custom:house-waste-card
schedule:
  2027:
    Restmüll: 5.1. 22.1. 12.2. 5.3. 22.3. 16.4. 7.5. 28.5.
    Gelbe Tonne: 14.1. 4.2. 25.2. 18.3. 8.4. 29.4. 21.5.
    Papier: 19.1. 16.2. 16.3. 13.4. 11.5.
    Tannenbaum: "9.1."
```

- **The name of the bin** decides icon and colour, see [how the kind of waste is recognised](#how-the-kind-of-waste-is-recognised).
- **Dates** may also be written `05.01.`, `5.1.2027` or `2027-01-05`, separated by spaces, commas or line breaks, or as a YAML list.
- **A single date needs quotes** (`"9.1."`), because YAML reads a lone `9.10` as a number. The card tells you if that happened.
- **Long lines** can be folded with `>-`:

  ```yaml
      Biomüll: >-
        14.1. 28.1. 11.2. 25.2. 11.3. 25.3. 8.4. 22.4. 4.5.
        20.5. 3.6. 10.6. 17.6. 24.6. 1.7. 8.7. 15.7. 22.7.
  ```
- **Next year:** add a `2028:` block below. Old years may stay or go.
- **A typo** (`31.2.`, `19.13.`) is not skipped silently: the card shows which bin and which text is wrong.

## Dates from a calendar

Instead of `schedule`, or in addition, the card reads a calendar entity: one event per collection **on the day of the collection**, with the kind of waste in the title.

```yaml
type: custom:house-waste-card
entity: calendar.abfall
```

Any calendar integration works: the built-in **Remote calendar** with the iCal/WebCal link of your waste company (the dates of next year arrive by themselves), the built-in **Local calendar** with an imported `.ics` file, or the calendar of [Waste Collection Schedule](https://github.com/mampfes/hacs_waste_collection_schedule). With a calendar, a tap on a tile opens it.

Reminder events on the evening before (*"Paper tomorrow, bin out"*) are the wrong source: the card would count the days to the reminder, not to the collection.

## How the kind of waste is recognised

The name of the bin in `schedule`, or the title of the calendar event, is checked against these keywords, upper and lower case do not matter. The first row that matches wins.

| Kind (`exclude` key) | Keywords in the name or title | Icon |
|---|---|---|
| `tree` | Tannenbaum, Weihnachtsbaum, Christbaum, Christmas tree | `mdi:pine-tree` |
| `bio` | Bio, braune, Kompost, organic, food waste | `mdi:leaf` |
| `paper` | Papier, Pappe, Karton, blaue, paper, cardboard | `mdi:newspaper-variant` |
| `recycle` | gelb, Wertstoff, Verpackung, Plastik, recycl…, yellow | `mdi:recycle` |
| `garden` | Astwerk, Grünschnitt, Grünabfall, Gartenabfall, Strauch, Laub, garden, green waste, yard | `mdi:tree` |
| `glass` | Glas | `mdi:bottle-wine` |
| `bulky` | Sperrmüll, bulky | `mdi:sofa` |
| `hazard` | Schadstoff, Sondermüll, hazard | `mdi:biohazard` |
| `rest` | Rest, Hausmüll, graue, schwarze, residual, general waste, trash, garbage | `mdi:trash-can` |

Any other name is shown as it is, with a neutral icon. If a calendar also holds other appointments, list the bins you want under `types` and hide the rest with `exclude`, or use a calendar of its own for the collections.

### Own kinds

`types` adds kinds or changes the look of a built-in one. `match` is a part of the name or event title; `name`, `icon` and `color` are optional and fall back to the built-in kind that the title matches.

```yaml
type: custom:house-waste-card
schedule:
  2027:
    Windeltonne: 7.1. 21.1. 4.2.
    Gelbe Tonne: 14.1. 4.2. 25.2.
types:
  - match: Windel
    name: Windeltonne
    icon: mdi:baby
    color: "#ec407a"
  - match: Gelbe Tonne
    name: Gelber Sack
```

## Options

| Option | Default | Description |
|---|---|---|
| `schedule` | – | The collection dates, see [dates in the card](#dates-in-the-card) |
| `entity` | – | A calendar with the collection dates, instead of or in addition to `schedule`. A list of calendars is merged (YAML only). |
| `title` | *Waste collection* / *Abfall* | Card title |
| `count` | `3` | How many collections are shown (1–8) |
| `exclude` | – | Kinds to hide, for bins you do not have: keys from the table above (`bio`), or a part of a name or event title |
| `hide_today_after` | `"10:00"` | From this time today's collection is no longer shown. `false` shows it until midnight. |
| `days_ahead` | `60` | How far the card looks ahead |
| `hide_names` | `false` | Only icon and day |
| `hide_title` | `false` | No title row |
| `types` | – | Own kinds, see above (YAML only) |

### Example

```yaml
type: custom:house-waste-card
schedule:
  2027:
    Restmüll: 5.1. 22.1. 12.2. 5.3.
    Papier: 19.1. 16.2. 16.3.
    Gelbe Tonne: 14.1. 4.2. 25.2.
count: 2
hide_today_after: "09:00"
hide_title: true
```

## Troubleshooting & FAQ

**"… is not a date".** The card names the bin and the text it cannot read. Dates are *day.month.*; a single date in a line needs quotes.

**The card shows a wrong day.** With a calendar: the event must be on the day of the collection. A reminder on the evening before counts to the reminder.

**A collection shows the neutral icon and a long name.** Its title contains none of the keywords. Add it under `types`, and please [open an issue](https://github.com/yannick80/ha-house-waste-card/issues/new/choose) with the title.

**A new calendar event does not show up.** The card reads the calendar every 30 minutes; reload the page to read it now.

**"Could not read the calendar".** The card keeps the last dates and tries again after a minute. If it stays, the user of this dashboard may not be allowed to see the calendar.

**The card shows the old version.** Reload with the cache cleared. The browser console shows `house-waste-card x.y.z`.

## For developers

One plain JavaScript file, `dist/house-waste-card.js`, no build step or dependencies. Tests need only Node.js 22: `node --test tests/*.mjs`. Preview images: `sh docs/render-previews.sh` (Google Chrome and Python 3). See [AGENTS.md](AGENTS.md) and [CHANGELOG.md](CHANGELOG.md).

Icons from [Material Design Icons](https://pictogrammers.com/library/mdi/).

## License

[MIT](LICENSE)
