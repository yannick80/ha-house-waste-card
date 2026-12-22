/**
 * House Waste Card – a Home Assistant dashboard card that shows the next
 * waste collections from a calendar: one tile per bin with its icon and
 * "today", "tomorrow" or "in 5 days".
 * https://github.com/yannick80/ha-house-waste-card
 *
 * Plain custom element, no build step and no dependencies. The dates come
 * from the card's own `schedule` option (a short list per bin and year), from
 * a calendar entity, or both. The kind of waste is read from the name
 * ("Restmüll", "Gelbe Tonne", "Paper", …); own kinds are added with `types`.
 */

(function () {
"use strict";

const VERSION = "0.1.0";

// How often the calendar is read again
const REFRESH_MS = 30 * 60000;
// After a failed read
const RETRY_MS = 60000;

const DEFAULT_COUNT = 3;
const MAX_COUNT = 8;
const DEFAULT_DAYS = 60;
const DEFAULT_HIDE_AFTER = "10:00";
// A schedule that ends within this many days gets a reminder line
const ENDS_SOON_DAYS = 14;

const UNKNOWN = { key: "other", icon: "mdi:trash-can-outline", color: "#7d8287" };

// Checked in this order against the event title; the first match wins
const TYPES = [
  { key: "tree", re: /tannenb|weihnachtsb|christb|christmas\s*tree/i, icon: "mdi:pine-tree", color: "#9b6fc7" },
  { key: "bio", re: /bio|braune|kompost|organic|food\s*waste/i, icon: "mdi:leaf", color: "#8b5a2b" },
  { key: "paper", re: /papier|pappe|karton|blaue|paper|cardboard/i, icon: "mdi:newspaper-variant", color: "#1e88e5" },
  { key: "recycle", re: /gelb|wertstoff|verpackung|plasti|recycl|yellow/i, icon: "mdi:recycle", color: "#f4c20d" },
  { key: "garden", re: /astwerk|gr(ü|ue)n(schnitt|abfall|gut)|gartenabf|strauch|laub|garden|green\s*waste|yard/i, icon: "mdi:tree", color: "#5c9e31" },
  { key: "glass", re: /glas/i, icon: "mdi:bottle-wine", color: "#26a69a" },
  { key: "bulky", re: /sperrm|bulky/i, icon: "mdi:sofa", color: "#a1887f" },
  { key: "hazard", re: /schadstoff|sonderm|hazard/i, icon: "mdi:biohazard", color: "#e53935" },
  { key: "rest", re: /rest|hausm(ü|ue)ll|graue|schwarze|residual|general\s*waste|trash|garbage/i, icon: "mdi:trash-can", color: "#6b7075" },
];

const STRINGS = {
  de: {
    title: "Abfall",
    today: "heute",
    tomorrow: "morgen",
    in_days: "in {n} Tagen",
    loading: "Kalender wird gelesen …",
    no_entity: "Trage in den Optionen die Abholtermine ein oder wähle einen Kalender.",
    ends: "Termine nur bis {d} eingetragen.",
    over: "Keine Termine mehr eingetragen. Trage die Abholtermine für das neue Jahr ein.",
    entity_missing: "Kalender {e} nicht gefunden.",
    nothing: "Keine Abholung in den nächsten {n} Tagen.",
    fetch_failed: "Kalender konnte nicht gelesen werden: {e}",
    types: {
      rest: "Restmüll", bio: "Biomüll", recycle: "Gelbe Tonne", paper: "Papier", garden: "Astwerk",
      tree: "Tannenbaum", glass: "Glas", bulky: "Sperrmüll", hazard: "Schadstoffe", other: "Abfall",
    },
    editor: {
      schedule: "Abholtermine (je Jahr und Tonne, z. B. Papier: 19.1. 16.2. 16.3.)",
      entity: "Oder: Kalender mit den Abholterminen",
      title: "Titel",
      hide_title: "Titelzeile ausblenden",
      count: "Anzahl der angezeigten Abholungen",
      exclude: "Ausblenden (Tonnen, die du nicht hast)",
      hide_today_after: "Heutige Abholung ausblenden ab",
      days_ahead: "So viele Tage vorausschauen",
      hide_names: "Nur Symbol und Tag, ohne Namen",
    },
  },
  en: {
    title: "Waste collection",
    today: "today",
    tomorrow: "tomorrow",
    in_days: "in {n} days",
    loading: "Reading the calendar …",
    no_entity: "Enter the collection dates in the options, or pick a calendar.",
    ends: "Dates entered only until {d}.",
    over: "No more dates entered. Enter the collection dates for the new year.",
    entity_missing: "Calendar {e} not found.",
    nothing: "No collection in the next {n} days.",
    fetch_failed: "Could not read the calendar: {e}",
    types: {
      rest: "General waste", bio: "Organic", recycle: "Recycling", paper: "Paper", garden: "Garden waste",
      tree: "Christmas tree", glass: "Glass", bulky: "Bulky waste", hazard: "Hazardous", other: "Waste",
    },
    editor: {
      schedule: "Collection dates (per year and bin, e.g. Paper: 19.1. 16.2. 16.3.)",
      entity: "Or: calendar with the collection dates",
      title: "Title",
      hide_title: "Hide the title row",
      count: "Number of collections shown",
      exclude: "Hide (bins you do not have)",
      hide_today_after: "Hide today's collection from",
      days_ahead: "Look this many days ahead",
      hide_names: "Icon and day only, no names",
    },
  },
};

function langOf(hass) {
  const l = (hass && ((hass.locale && hass.locale.language) || hass.language)) || "en";
  return String(l).toLowerCase();
}

function strings(hass) {
  return STRINGS[langOf(hass).split("-")[0]] || STRINGS.en;
}

function fmt(template, values) {
  return template.replace(/\{(\w+)\}/g, (m, k) => (values[k] !== undefined ? values[k] : m));
}

function list(value) {
  if (value === undefined || value === null || value === "") return [];
  return Array.isArray(value) ? value : [value];
}

// ------------------------------------------------------------ logic (DOM-free)

function clampInt(value, def, min, max) {
  const n = Math.round(parseFloat(value));
  if (!isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
}

// Days since 1970 of a calendar date (month 0-based); differences are whole days
function dayNumber(y, m, d) {
  return Math.round(Date.UTC(y, m, d) / 86400000);
}

function localDay(ms) {
  const d = new Date(ms);
  return dayNumber(d.getFullYear(), d.getMonth(), d.getDate());
}

// The local day an event starts on, or undefined.
// All-day events carry a plain date that must not be shifted by a time zone.
function eventDay(ev) {
  const s = ev && ev.start;
  if (!s) return undefined;
  const raw = typeof s === "string" ? s : s.date || s.dateTime;
  if (!raw) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(raw));
  if (m) return dayNumber(+m[1], +m[2] - 1, +m[3]);
  const t = Date.parse(raw);
  return isFinite(t) ? localDay(t) : undefined;
}

function pad2(n) {
  return n < 10 ? `0${n}` : String(n);
}

// "5.1." / "05.01.2027" / "2027-01-05" -> "2027-01-05"; undefined if it is no real date
function parseDateToken(token, year) {
  let y, mo, d;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(token);
  if (m) {
    y = +m[1]; mo = +m[2]; d = +m[3];
  } else {
    m = /^(\d{1,2})\.(\d{1,2})\.?(\d{4})?$/.exec(token);
    if (!m) return undefined;
    d = +m[1]; mo = +m[2]; y = m[3] ? +m[3] : year;
  }
  if (!y) return undefined;
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return undefined;
  return `${y}-${pad2(mo)}-${pad2(d)}`;
}

// The `schedule` option as calendar events. Two shapes, also mixed:
//   2027: { Papier: "19.1. 16.2.", Restmüll: [...] }     year -> bin -> dates
//   Papier: "2027-01-19, 16.2.2027"                       bin -> dates with a year
// Throws with the bin and the text that is no date, so a typo shows in the editor.
function parseSchedule(schedule) {
  const events = [];
  if (schedule === undefined || schedule === null || schedule === "") return events;
  if (typeof schedule !== "object" || Array.isArray(schedule)) throw new Error("'schedule' must be a list of bins with their dates");
  const add = (name, value, year) => {
    const where = year ? `'schedule' ${year}, ${name}` : `'schedule', ${name}`;
    list(value).forEach((part) => {
      // An unquoted single date is read by YAML as a number (9.10. -> 9.1) or as a date
      if (typeof part === "number") throw new Error(`${where}: put the dates in quotes ("${part}." is read as a number)`);
      if (part instanceof Date) {
        if (isFinite(part.getTime())) events.push({ summary: name, start: { date: part.toISOString().slice(0, 10) } });
        return;
      }
      if (typeof part !== "string") throw new Error(`${where}: dates must be text like "19.1. 16.2."`);
      part.split(/[\s,;]+/).filter(Boolean).forEach((token) => {
        const date = parseDateToken(token, year);
        if (!date) {
          const hint = !year && /^\d{1,2}\.\d{1,2}\.?$/.test(token) ? " (the year is missing)" : "";
          throw new Error(`${where}: "${token}" is not a date${hint}. Write 5.1. or 2027-01-05`);
        }
        events.push({ summary: name, start: { date } });
      });
    });
  };
  Object.keys(schedule).forEach((key) => {
    const value = schedule[key];
    if (/^\d{4}$/.test(key) && value && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date)) {
      Object.keys(value).forEach((name) => add(name, value[name], +key));
    } else {
      add(key, value, undefined);
    }
  });
  return events;
}

// The last day of a list of events, or undefined
function lastDay(events) {
  let last;
  list(events).forEach((ev) => {
    const d = eventDay(ev);
    if (d !== undefined && (last === undefined || d > last)) last = d;
  });
  return last;
}

// "10:00" or "10:00:00" -> minutes after midnight; false/"" -> never
function cutoffMinutes(value) {
  if (value === false || value === "" || value === null) return Infinity;
  const m = /^(\d{1,2}):(\d{2})/.exec(String(value === undefined ? DEFAULT_HIDE_AFTER : value));
  if (!m) return cutoffMinutes(DEFAULT_HIDE_AFTER);
  return +m[1] * 60 + +m[2];
}

// { key, icon, color, name? } for an event title; own types first
function classify(summary, custom) {
  const text = String(summary || "");
  const lower = text.toLowerCase();
  const own = list(custom);
  for (let i = 0; i < own.length; i++) {
    const c = own[i];
    if (!c || !c.match) continue;
    if (lower.indexOf(String(c.match).toLowerCase()) >= 0) {
      const base = classifyBuiltin(text);
      return { key: `custom:${i}`, icon: c.icon || base.icon, color: c.color || base.color, name: c.name || text, builtin: base.key };
    }
  }
  return classifyBuiltin(text);
}

function classifyBuiltin(text) {
  for (const t of TYPES) {
    if (t.re.test(text)) return { key: t.key, icon: t.icon, color: t.color };
  }
  return { key: UNKNOWN.key, icon: UNKNOWN.icon, color: UNKNOWN.color, name: text.trim() || undefined };
}

function isExcluded(item, exclude) {
  const lower = item.summary.toLowerCase();
  return exclude.some((x) => {
    const s = String(x).toLowerCase();
    return s === item.key || s === item.builtin || (s && lower.indexOf(s) >= 0 && !TYPES.some((t) => t.key === s));
  });
}

// The next collections, nearest first: [{ key, icon, color, name, summary, days }]
function upcoming(events, config, now) {
  if (now === undefined) now = Date.now();
  const today = localDay(now);
  const d = new Date(now);
  const hideToday = d.getHours() * 60 + d.getMinutes() >= cutoffMinutes(config.hide_today_after);
  const exclude = list(config.exclude);
  const count = clampInt(config.count, DEFAULT_COUNT, 1, MAX_COUNT);
  const horizon = clampInt(config.days_ahead, DEFAULT_DAYS, 1, 366);

  const items = [];
  const seen = new Set();
  list(events).forEach((ev, index) => {
    const day = eventDay(ev);
    if (day === undefined) return;
    const days = day - today;
    if (days < 0 || days > horizon || (days === 0 && hideToday)) return;
    const summary = String((ev && ev.summary) || "");
    const type = classify(summary, config.types);
    const item = { key: type.key, builtin: type.builtin, icon: type.icon, color: type.color, name: type.name, summary, days, index };
    if (isExcluded(item, exclude)) return;
    // The same bin twice on one day (two calendars, duplicate import) is one tile
    const id = `${days}|${type.key === UNKNOWN.key ? summary.toLowerCase() : type.key}`;
    if (seen.has(id)) return;
    seen.add(id);
    items.push(item);
  });
  items.sort((a, b) => a.days - b.days || a.index - b.index);
  return items.slice(0, count);
}

function whenText(days, t) {
  if (days <= 0) return t.today;
  if (days === 1) return t.tomorrow;
  return fmt(t.in_days, { n: days });
}

// Dark or light icon on a filled circle; only decidable for hex colours
function inkFor(color) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color || "").trim());
  if (!m) return "#fff";
  let h = m[1];
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const lin = (i) => {
    const c = parseInt(h.substr(i, 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * lin(0) + 0.7152 * lin(2) + 0.0722 * lin(4);
  return lum > 0.45 ? "rgba(0,0,0,0.8)" : "#fff";
}

// Query for the calendar API: from today 00:00 local to the end of the horizon
function fetchRange(now, daysAhead) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start.getTime());
  end.setDate(end.getDate() + daysAhead + 1);
  return `?start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`;
}

// ------------------------------------------------------------ DOM helpers

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function icon(name, cls) {
  const i = el("ha-icon", cls);
  i.setAttribute("icon", name);
  return i;
}

const STYLE = `
  :host { display: block; }
  ha-card { padding: 14px 16px 14px; overflow: hidden; }
  .warning { color: var(--error-color, #db4437); font-size: 14px; line-height: 1.5; }
  .hint { color: var(--secondary-text-color); font-size: 14px; line-height: 1.5; }
  .head { display: flex; align-items: center; margin-bottom: 12px; }
  .title { display: flex; align-items: center; font-size: 16px; font-weight: 500; color: var(--primary-text-color); min-width: 0; }
  .title ha-icon { --mdc-icon-size: 20px; color: var(--secondary-text-color); margin-right: 8px; }
  .tiles { display: flex; align-items: flex-start; }
  .tile { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; align-items: center; text-align: center;
    padding: 2px 4px; cursor: pointer; -webkit-tap-highlight-color: transparent; }
  .bin { display: flex; align-items: center; justify-content: center; width: 52px; height: 52px; border-radius: 50%;
    background: var(--hw-color); color: var(--hw-ink); margin-bottom: 8px; flex: none; }
  .bin ha-icon { --mdc-icon-size: 28px; }
  .name { max-width: 100%; font-size: 13px; color: var(--secondary-text-color); line-height: 1.25;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .when { max-width: 100%; font-size: 15px; font-weight: 500; color: var(--primary-text-color); line-height: 1.3;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tile.tomorrow .when { color: var(--hw-soon); }
  .tile.today .when { color: var(--hw-now); }
  .tile.today .bin, .tile.tomorrow .bin { box-shadow: 0 0 0 3px var(--card-background-color, #fff), 0 0 0 5px var(--hw-soon); }
  .tile.today .bin { box-shadow: 0 0 0 3px var(--card-background-color, #fff), 0 0 0 5px var(--hw-now); }
  .note { font-size: 12px; color: var(--secondary-text-color); text-align: center; padding: 10px 0 0; }
  .error { font-size: 12px; color: var(--error-color, #db4437); padding: 8px 0 0; }
`;

// ------------------------------------------------------------ card

class HouseWasteCard extends HTMLElement {
  static getConfigElement() {
    return document.createElement("house-waste-card-editor");
  }

  static getStubConfig(hass) {
    const ids = Object.keys((hass && hass.states) || {}).filter((id) => id.indexOf("calendar.") === 0);
    const hit = ids.filter((id) => {
      const st = hass.states[id];
      const name = (st && st.attributes && st.attributes.friendly_name) || "";
      return /abfall|m(ü|ue)ll|waste|trash|garbage|rubbish|bin/i.test(`${id} ${name}`);
    })[0];
    const entity = hit || ids[0];
    return entity ? { entity } : {};
  }

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._signature = "";
    this._events = undefined;
    this._fetchKey = "";
    this._nextFetch = 0;
    this._fetching = false;
    this._fetchError = "";
    this._schedule = [];
    this._scheduleEnd = undefined;
  }

  setConfig(config) {
    if (config === null || config === undefined) config = {};
    if (typeof config !== "object") throw new Error("Invalid configuration");
    for (const k of ["entity", "exclude"]) {
      if (config[k] !== undefined && config[k] !== null && typeof config[k] !== "string" && !Array.isArray(config[k])) {
        throw new Error(`'${k}' must be a text or a list`);
      }
    }
    if (list(config.entity).some((id) => String(id).indexOf("calendar.") !== 0)) {
      throw new Error("'entity' must be a calendar");
    }
    if (config.types !== undefined && config.types !== null && !Array.isArray(config.types)) {
      throw new Error("'types' must be a list");
    }
    this._schedule = parseSchedule(config.schedule);
    this._scheduleEnd = lastDay(this._schedule);
    this._config = { ...config };
    this._signature = "";
    if (this._hass) this._safeUpdate();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._config) this._safeUpdate();
  }

  get hass() {
    return this._hass;
  }

  getCardSize() {
    return this._config && this._config.hide_title ? 2 : 3;
  }

  getGridOptions() {
    return { columns: 6, min_columns: 3, rows: "auto" };
  }

  getLayoutOptions() {
    return { grid_columns: 2, grid_rows: "auto" };
  }

  connectedCallback() {
    // "tomorrow" becomes "today" at midnight without any state change
    this._timer = setInterval(() => {
      if (this._hass && this._config) this._safeUpdate();
    }, 60000);
    if (this._hass && this._config) this._safeUpdate();
  }

  disconnectedCallback() {
    clearInterval(this._timer);
  }

  _safeUpdate() {
    try {
      this._update();
    } catch (e) {
      console.error("house-waste-card: render failed", e);
      this._showMessage(`house-waste-card: ${(e && e.message) || e}`, "warning");
    }
  }

  _daysAhead() {
    return clampInt(this._config.days_ahead, DEFAULT_DAYS, 1, 366);
  }

  // Reads the calendar when it is due: first time, new config, new day, every 30 min
  _maybeFetch(now, ids) {
    if (this._fetching || !ids.length || !this._hass || typeof this._hass.callApi !== "function") return;
    const key = JSON.stringify([ids, this._daysAhead(), localDay(now)]);
    if (key === this._fetchKey && now < this._nextFetch) return;
    this._fetching = true;
    const query = fetchRange(now, this._daysAhead());
    const hass = this._hass;
    let request;
    try {
      request = Promise.all(ids.map((id) => hass.callApi("GET", `calendars/${id}${query}`)));
    } catch (e) {
      request = Promise.reject(e);
    }
    request.then(
      (lists) => {
        this._events = [].concat.apply([], lists.map((l) => list(l)));
        this._fetchError = "";
        this._fetchKey = key;
        this._nextFetch = Date.now() + REFRESH_MS;
      },
      (e) => {
        this._fetchError = String((e && (e.message || (e.body && e.body.message) || e.error)) || e);
        this._fetchKey = key;
        this._nextFetch = Date.now() + RETRY_MS;
      }
    ).then(() => {
      this._fetching = false;
      this._safeUpdate();
    });
  }

  _update() {
    const now = Date.now();
    const ids = list(this._config.entity);
    const missing = ids.filter((id) => !this._hass.states || !this._hass.states[id]);
    if (!missing.length) this._maybeFetch(now, ids);
    // Own dates show at once; a calendar adds to them when it has been read
    const known = this._schedule.length || this._events || !ids.length;
    const items = known ? upcoming(this._schedule.concat(this._events || []), this._config, now) : undefined;
    const left = this._scheduleEnd === undefined || ids.length ? undefined : this._scheduleEnd - localDay(now);
    const ending = left !== undefined && left <= ENDS_SOON_DAYS ? (left < 0 ? "over" : "ends") : "";
    const sig = JSON.stringify([langOf(this._hass), this._config, missing, items, this._fetchError, !!this._events, ending]);
    if (sig === this._signature) return;
    this._signature = sig;
    this._render(items, ids, missing, ending);
  }

  _moreInfo(entityId) {
    if (!entityId) return;
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }

  _shell() {
    const root = this.shadowRoot;
    root.innerHTML = "";
    const style = el("style");
    style.textContent = STYLE;
    root.appendChild(style);
    const card = el("ha-card");
    card.style.setProperty("--hw-soon", "var(--warning-color, #ffa600)");
    card.style.setProperty("--hw-now", "var(--error-color, #db4437)");
    root.appendChild(card);
    return card;
  }

  _showMessage(text, cls) {
    this._signature = "";
    const card = this._shell();
    card.appendChild(el("div", cls, text));
  }

  _render(items, ids, missing, ending) {
    const t = strings(this._hass);
    const card = this._shell();

    if (!this._config.hide_title) {
      const head = card.appendChild(el("div", "head"));
      const title = head.appendChild(el("div", "title"));
      title.appendChild(icon("mdi:trash-can-outline"));
      title.appendChild(el("span", "", this._config.title || t.title));
    }

    if (!ids.length && !this._schedule.length) {
      card.appendChild(el("div", "hint", t.no_entity));
      return;
    }
    if (missing.length) {
      card.appendChild(el("div", "warning", fmt(t.entity_missing, { e: missing.join(", ") })));
      return;
    }
    if (!items) {
      card.appendChild(el("div", this._fetchError ? "warning" : "hint", this._fetchError ? fmt(t.fetch_failed, { e: this._fetchError }) : t.loading));
      return;
    }
    if (!items.length) {
      card.appendChild(el("div", "hint", ending === "over" ? t.over : fmt(t.nothing, { n: this._daysAhead() })));
    } else {
      const tiles = card.appendChild(el("div", "tiles"));
      for (const i of items) tiles.appendChild(this._tile(i, t, ids[0]));
    }
    if (ending === "ends") {
      const end = new Date(this._scheduleEnd * 86400000);
      const d = `${end.getUTCDate()}.${end.getUTCMonth() + 1}.${end.getUTCFullYear()}`;
      card.appendChild(el("div", "note", fmt(t.ends, { d })));
    }
    // Old dates stay visible when a later read fails
    if (this._fetchError) card.appendChild(el("div", "error", fmt(t.fetch_failed, { e: this._fetchError })));
  }

  _tile(i, t, entityId) {
    const name = i.name || t.types[i.key] || t.types.other;
    const when = whenText(i.days, t);
    const tile = el("div", i.days <= 0 ? "tile today" : i.days === 1 ? "tile tomorrow" : "tile");
    tile.setAttribute("title", `${name}: ${when}`);
    const bin = tile.appendChild(el("div", "bin"));
    bin.style.setProperty("--hw-color", i.color);
    bin.style.setProperty("--hw-ink", inkFor(i.color));
    bin.appendChild(icon(i.icon));
    if (!this._config.hide_names) tile.appendChild(el("div", "name", name));
    tile.appendChild(el("div", "when", when));
    if (entityId) tile.addEventListener("click", () => this._moreInfo(entityId));
    else tile.style.cursor = "default";
    return tile;
  }
}

// -------------------------------------------------------------------- editor

class HouseWasteCardEditor extends HTMLElement {
  constructor() {
    super();
    this._config = {};
  }

  setConfig(config) {
    this._config = { ...config };
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  connectedCallback() {
    this._ensureForm();
  }

  async _ensureForm() {
    if (customElements.get("ha-form")) return;
    // ha-form is loaded lazily by HA; loading the editor of a built-in card pulls it in.
    try {
      const helpers = await window.loadCardHelpers();
      const card = await helpers.createCardElement({ type: "button", entity: "sun.sun" });
      if (card && card.constructor && card.constructor.getConfigElement) {
        await card.constructor.getConfigElement();
      }
    } catch (e) {
      /* ignore – the form will appear once ha-form is defined */
    }
    await customElements.whenDefined("ha-form");
    this._render();
  }

  _schema() {
    const t = strings(this._hass);
    const options = TYPES.map((x) => ({ value: x.key, label: t.types[x.key] }));
    // Own entries from YAML (parts of event titles) must survive the form
    list(this._config.exclude).forEach((x) => {
      if (!options.some((o) => o.value === x)) options.push({ value: x, label: String(x) });
    });
    return [
      { name: "schedule", selector: { object: {} } },
      { name: "entity", selector: { entity: { filter: [{ domain: "calendar" }] } } },
      { name: "title", selector: { text: {} } },
      { name: "count", selector: { number: { min: 1, max: MAX_COUNT, step: 1, mode: "box" } } },
      { name: "exclude", selector: { select: { multiple: true, options } } },
      { name: "hide_today_after", selector: { time: {} } },
      { name: "days_ahead", selector: { number: { min: 1, max: 366, step: 1, mode: "box" } } },
      { name: "hide_names", selector: { boolean: {} } },
      { name: "hide_title", selector: { boolean: {} } },
    ];
  }

  _render() {
    if (!this._hass || !customElements.get("ha-form")) return;
    if (!this._form) {
      this._form = document.createElement("ha-form");
      this._form.computeLabel = (s) => strings(this._hass).editor[s.name] || s.name;
      this._form.addEventListener("value-changed", (ev) => this._onFormValue(ev.detail.value));
      this.appendChild(this._form);
    }
    this._form.hass = this._hass;
    this._form.schema = this._schema();
    const data = {
      count: DEFAULT_COUNT, days_ahead: DEFAULT_DAYS, hide_today_after: DEFAULT_HIDE_AFTER,
      hide_names: false, hide_title: false, ...this._config,
    };
    // The form edits one calendar; a YAML list keeps its first entry visible
    if (Array.isArray(this._config.entity)) data.entity = this._config.entity[0];
    if (this._config.exclude !== undefined) data.exclude = list(this._config.exclude);
    if (data.hide_today_after === false) delete data.hide_today_after;
    this._form.data = data;
  }

  _onFormValue(value) {
    const config = { ...this._config, ...value };
    if (Array.isArray(this._config.entity) && value.entity === this._config.entity[0]) config.entity = this._config.entity;
    if (this._config.hide_today_after === false && value.hide_today_after === undefined) config.hide_today_after = false;
    for (const k of Object.keys(config)) {
      const v = config[k];
      if (v === "" || v === undefined || v === null || (Array.isArray(v) && !v.length)) delete config[k];
      else if (k === "schedule" && typeof v === "object" && !Object.keys(v).length) delete config[k];
    }
    if (config.hide_names === false) delete config.hide_names;
    if (config.hide_title === false) delete config.hide_title;
    if (config.count === DEFAULT_COUNT) delete config.count;
    if (config.days_ahead === DEFAULT_DAYS) delete config.days_ahead;
    if (typeof config.hide_today_after === "string" && cutoffMinutes(config.hide_today_after) === cutoffMinutes(DEFAULT_HIDE_AFTER)) {
      delete config.hide_today_after;
    }
    this._config = config;
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
  }
}

if (!customElements.get("house-waste-card")) customElements.define("house-waste-card", HouseWasteCard);
if (!customElements.get("house-waste-card-editor")) {
  customElements.define("house-waste-card-editor", HouseWasteCardEditor);
}

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "house-waste-card")) {
  window.customCards.push({
    type: "house-waste-card",
    name: "House Waste Card",
    description: "The next waste collections from a calendar: one icon per bin with today, tomorrow or in x days",
    preview: true,
    documentationURL: "https://github.com/yannick80/ha-house-waste-card",
  });
}

console.info(`%c house-waste-card %c ${VERSION} `, "color:#fff;background:#555;font-weight:700", "color:#555;background:#eee");

// Test hook: only active when evaluated with a CommonJS-style `module` (node tests)
if (typeof module !== "undefined" && module && module.exports) {
  module.exports = {
    HouseWasteCard: HouseWasteCard,
    HouseWasteCardEditor: HouseWasteCardEditor,
    classify: classify,
    cutoffMinutes: cutoffMinutes,
    eventDay: eventDay,
    fetchRange: fetchRange,
    lastDay: lastDay,
    parseDateToken: parseDateToken,
    parseSchedule: parseSchedule,
    inkFor: inkFor,
    upcoming: upcoming,
    whenText: whenText,
  };
}
})();
