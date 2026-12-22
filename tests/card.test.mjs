// Card tests: `node --test tests/*.mjs` – no npm dependencies.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const SOURCE = readFileSync(new URL("../dist/house-waste-card.js", import.meta.url), "utf8");

// ------------------------------------------------------------ minimal DOM stub

class FakeEl {
  constructor(tag = "div") {
    this.tagName = tag.toUpperCase();
    this.className = "";
    this._text = "";
    this.attributes = {};
    this.children = [];
    this.listeners = {};
    const props = {};
    this.style = { setProperty: (k, v) => (props[k] = v), getPropertyValue: (k) => props[k] || "", _props: props };
  }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
  set innerHTML(v) { this.children = []; this._text = ""; }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return this.attributes[k]; }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  click() { (this.listeners.click || []).forEach((fn) => fn({})); }
  appendChild(c) { this.children.push(c); return c; }
  matches(sel) {
    if (sel.startsWith(".")) return sel.slice(1).split(".").every((c) => this.className.split(" ").includes(c));
    return this.tagName === sel.toUpperCase();
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = (n) => n.children.forEach((c) => { if (c.matches(sel)) out.push(c); walk(c); });
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

function makeContext(extra = {}) {
  const registry = new Map();
  class HTMLElement {
    constructor() { this.dispatched = []; this.children = []; }
    attachShadow() { this.shadowRoot = new FakeEl("#shadow"); return this.shadowRoot; }
    dispatchEvent(ev) { this.dispatched.push(ev); return true; }
    appendChild(c) { this.children.push(c); return c; }
  }
  const ctx = {
    console: { info() {}, error(...a) { ctx.__errors.push(a); }, warn() {} },
    __errors: [],
    HTMLElement,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    customElements: {
      get: (t) => registry.get(t),
      define: (t, c) => { if (registry.has(t)) throw new Error(`already defined: ${t}`); registry.set(t, c); },
      whenDefined: () => new Promise(() => {}),
    },
    document: { createElement: (t) => { const C = registry.get(t); return C ? new C() : new FakeEl(t); } },
    setInterval: () => 1,
    setTimeout: (fn, ms) => { ctx.__timeouts.push({ fn, ms }); return ctx.__timeouts.length; },
    clearTimeout: () => {},
    __timeouts: [],
    clearInterval: () => {},
    Intl, Date, encodeURIComponent, parseInt, Math, JSON, Number, String, Object, Array, Promise, Error, RegExp, Set, parseFloat, isFinite,
    ...extra,
  };
  ctx.window = ctx;
  return vm.createContext(ctx);
}

function loadCard() {
  const ctx = makeContext({ module: { exports: {} } });
  vm.runInContext(SOURCE, ctx, { filename: "house-waste-card.js" });
  return ctx;
}

// ------------------------------------------------------------ helpers

const at = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const allDay = (date, summary) => ({ summary, start: { date }, end: { date } });
const EVENTS = [
  allDay("2027-01-05", "Restmüll"),
  allDay("2027-01-09", "Tannenbaum"),
  allDay("2027-01-14", "Biomüll"),
  allDay("2027-01-14", "Gelbe Tonne"),
  allDay("2027-01-19", "Papier"),
  allDay("2027-01-22", "Restmüll"),
];
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

function mkHass(events, opts = {}) {
  const calls = [];
  return {
    calls,
    locale: { language: opts.lang || "de" },
    states: { "calendar.abfall": { state: "off", attributes: { friendly_name: "Abfall" } }, "calendar.familie": { state: "off", attributes: {} } },
    callApi(method, path) {
      calls.push([method, path]);
      return opts.fail ? Promise.reject(new Error("boom")) : Promise.resolve(events);
    },
  };
}

function mkCard(ctx, config, hass) {
  const card = new ctx.module.exports.HouseWasteCard();
  card.setConfig(config);
  card.hass = hass;
  return card;
}

const texts = (card, sel) => card.shadowRoot.querySelectorAll(sel).map((e) => e.textContent);

// ------------------------------------------------------------ logic

test("classify: the usual German bins", () => {
  const { classify } = loadCard().module.exports;
  const key = (s) => classify(s).key;
  assert.equal(key("Restmüll"), "rest");
  assert.equal(key("Biomüll"), "bio");
  assert.equal(key("Gelbe Tonne"), "recycle");
  assert.equal(key("Papier"), "paper");
  assert.equal(key("Astwerk"), "garden");
  assert.equal(key("Tannenbaum"), "tree");
  assert.equal(key("Restmüll morgen, Tonne raus"), "rest");
});

test("classify: no keyword hits inside another word", () => {
  const { classify } = loadCard().module.exports;
  assert.equal(classify("Plastik").key, "recycle"); // not garden through "ast"
  assert.equal(classify("Altpapier").key, "paper");
  assert.equal(classify("Zahnarzt").key, "other");
  assert.equal(classify("Zahnarzt").name, "Zahnarzt");
});

test("classify: own types win and inherit the built-in look", () => {
  const { classify } = loadCard().module.exports;
  const c = classify("Restmüll 4-wöchentlich", [{ match: "4-wöch", name: "Rest (groß)" }]);
  assert.equal(c.key, "custom:0");
  assert.equal(c.name, "Rest (groß)");
  assert.equal(c.icon, "mdi:trash-can");
  const d = classify("Windeln", [{ match: "windel", icon: "mdi:baby", color: "#ff00ff" }]);
  assert.equal(d.icon, "mdi:baby");
  assert.equal(d.name, "Windeln");
});

test("eventDay: an all-day date is not shifted by the time zone", () => {
  const { eventDay } = loadCard().module.exports;
  const d = (y, m, day) => Math.round(Date.UTC(y, m - 1, day) / 86400000);
  assert.equal(eventDay(allDay("2027-01-05", "x")), d(2027, 1, 5));
  assert.equal(eventDay({ start: "2027-03-28" }), d(2027, 3, 28));
  const local = new Date(2027, 0, 4, 21, 0);
  assert.equal(eventDay({ start: { dateTime: local.toISOString() } }), d(2027, 1, 4));
  assert.equal(eventDay({ start: {} }), undefined);
  assert.equal(eventDay({}), undefined);
});

test("upcoming: the next three, nearest first, with day counts", () => {
  const { upcoming } = loadCard().module.exports;
  const items = upcoming(EVENTS, {}, at(2027, 1, 4, 20));
  assert.deepEqual(JSON.parse(JSON.stringify(items.map((i) => [i.key, i.days]))), [["rest", 1], ["tree", 5], ["bio", 10]]);
});

test("upcoming: two bins on one day take two places", () => {
  const { upcoming } = loadCard().module.exports;
  const items = upcoming(EVENTS, {}, at(2027, 1, 10));
  assert.deepEqual(JSON.parse(JSON.stringify(items.map((i) => [i.key, i.days]))), [["bio", 4], ["recycle", 4], ["paper", 9]]);
});

test("upcoming: exclude hides a bin and the next one moves up", () => {
  const { upcoming } = loadCard().module.exports;
  const keys = (cfg) => Array.from(upcoming(EVENTS, cfg, at(2027, 1, 10)).map((i) => i.key));
  assert.deepEqual(keys({ exclude: ["bio"] }), ["recycle", "paper", "rest"]);
  assert.deepEqual(keys({ exclude: "bio" }), ["recycle", "paper", "rest"]);
  assert.deepEqual(keys({ exclude: ["gelbe tonne", "bio"] }), ["paper", "rest"]);
});

test("upcoming: today's collection goes at 10:00, configurable, or never", () => {
  const { upcoming } = loadCard().module.exports;
  const first = (cfg, h, min) => upcoming(EVENTS, cfg, at(2027, 1, 5, h, min))[0];
  assert.equal(first({}, 9, 59).days, 0);
  assert.equal(first({}, 10, 0).key, "tree");
  assert.equal(first({ hide_today_after: "18:30:00" }, 18, 29).days, 0);
  assert.equal(first({ hide_today_after: "18:30:00" }, 18, 30).key, "tree");
  assert.equal(first({ hide_today_after: false }, 23, 59).days, 0);
  assert.equal(first({ hide_today_after: "nonsense" }, 10, 0).key, "tree");
});

test("upcoming: past events, the horizon, duplicates and count", () => {
  const { upcoming } = loadCard().module.exports;
  const now = at(2027, 1, 6);
  assert.equal(upcoming(EVENTS, {}, now)[0].key, "tree"); // 05.01. is over
  assert.equal(upcoming(EVENTS, { days_ahead: 5 }, now).length, 1);
  assert.equal(upcoming(EVENTS.concat(EVENTS), { count: 8 }, now).length, 5);
  assert.equal(upcoming(EVENTS, { count: 1 }, now).length, 1);
  assert.equal(upcoming(EVENTS, { count: "abc" }, now).length, 3);
  assert.equal(upcoming(EVENTS, { count: 99 }, now).length, 5);
  assert.equal(upcoming(undefined, {}, now).length, 0);
});

test("upcoming: across the change to summer time the day count stays whole", () => {
  const { upcoming } = loadCard().module.exports;
  const items = upcoming([allDay("2027-03-29", "Papier")], {}, at(2027, 3, 27, 23, 30));
  assert.equal(items[0].days, 2);
});

test("whenText: today, tomorrow, in n days", () => {
  const ctx = loadCard();
  const { whenText } = ctx.module.exports;
  const t = { today: "heute", tomorrow: "morgen", in_days: "in {n} Tagen" };
  assert.deepEqual([0, 1, 2, 14].map((n) => whenText(n, t)), ["heute", "morgen", "in 2 Tagen", "in 14 Tagen"]);
});

test("inkFor: dark icon on yellow, white on brown, white for theme variables", () => {
  const { inkFor } = loadCard().module.exports;
  assert.notEqual(inkFor("#f4c20d"), "#fff");
  assert.equal(inkFor("#8b5a2b"), "#fff");
  assert.equal(inkFor("#fff"), "rgba(0,0,0,0.8)");
  assert.equal(inkFor("var(--primary-color)"), "#fff");
});

// ------------------------------------------------------------ card

test("card: reads the calendar once and shows three tiles", async () => {
  const ctx = loadCard();
  const RealDate = Date;
  const hass = mkHass(EVENTS);
  const card = mkCard(ctx, { entity: "calendar.abfall", hide_today_after: false }, hass);
  assert.match(texts(card, ".hint")[0], /Kalender wird gelesen/);
  await flush();
  assert.equal(hass.calls.length, 1);
  assert.match(hass.calls[0][1], /^calendars\/calendar\.abfall\?start=.+&end=.+/);
  card.hass = hass; // every state change sets hass again
  card.hass = hass;
  await flush();
  assert.equal(hass.calls.length, 1);
  assert.ok(card.shadowRoot.querySelectorAll(".tile").length <= 3);
  assert.equal(RealDate, Date);
});

test("card: names, when texts and highlight classes", async () => {
  const ctx = loadCard();
  const today = new Date();
  const iso = (plus) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + plus);
    const p = (n) => (n < 10 ? "0" + n : "" + n);
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };
  const hass = mkHass([allDay(iso(6), "Papier"), allDay(iso(0), "Restmüll"), allDay(iso(1), "Gelbe Tonne"), allDay(iso(9), "Astwerk")]);
  const card = mkCard(ctx, { entity: "calendar.abfall", hide_today_after: false }, hass);
  await flush();
  assert.deepEqual(texts(card, ".name"), ["Restmüll", "Gelbe Tonne", "Papier"]);
  assert.deepEqual(texts(card, ".when"), ["heute", "morgen", "in 6 Tagen"]);
  assert.deepEqual(card.shadowRoot.querySelectorAll(".tile").map((e) => e.className), ["tile today", "tile tomorrow", "tile"]);
  assert.deepEqual(card.shadowRoot.querySelectorAll("ha-icon").map((e) => e.attributes.icon).slice(1), ["mdi:trash-can", "mdi:recycle", "mdi:newspaper-variant"]);
  card.shadowRoot.querySelector(".tile").click();
  assert.equal(card.dispatched[0].detail.entityId, "calendar.abfall");

  const en = mkCard(ctx, { entity: "calendar.abfall", hide_today_after: false, hide_names: true, hide_title: true }, mkHass([allDay(iso(3), "Biomüll")], { lang: "en-GB" }));
  await flush();
  assert.deepEqual(texts(en, ".when"), ["in 3 days"]);
  assert.equal(en.shadowRoot.querySelectorAll(".name").length, 0);
  assert.equal(en.shadowRoot.querySelectorAll(".head").length, 0);
});

test("card: hints instead of an empty card", async () => {
  const ctx = loadCard();
  const none = mkCard(ctx, {}, mkHass(EVENTS));
  assert.match(texts(none, ".hint")[0], /Trage in den Optionen die Abholtermine ein/);
  assert.equal(none._hass.calls.length, 0);

  const gone = mkCard(ctx, { entity: "calendar.weg" }, mkHass(EVENTS));
  assert.match(texts(gone, ".warning")[0], /calendar\.weg nicht gefunden/);
  assert.equal(gone._hass.calls.length, 0);

  const empty = mkCard(ctx, { entity: "calendar.abfall", days_ahead: 14 }, mkHass([]));
  await flush();
  assert.match(texts(empty, ".hint")[0], /in den nächsten 14 Tagen/);

  const failed = mkCard(ctx, { entity: "calendar.abfall" }, mkHass([], { fail: true }));
  await flush();
  assert.match(texts(failed, ".warning")[0], /konnte nicht gelesen werden: boom/);
  failed.hass = failed._hass; // no retry storm on the next state change
  await flush();
  assert.equal(failed._hass.calls.length, 1);
});

test("card: several calendars are merged", async () => {
  const ctx = loadCard();
  const hass = mkHass([]);
  mkCard(ctx, { entity: ["calendar.abfall", "calendar.familie"] }, hass);
  await flush();
  assert.equal(hass.calls.length, 2);
});

test("card: setConfig rejects wrong types", () => {
  const ctx = loadCard();
  const card = new ctx.module.exports.HouseWasteCard();
  assert.throws(() => card.setConfig({ entity: "sensor.abfall" }), /calendar/);
  assert.throws(() => card.setConfig({ exclude: 5 }), /exclude/);
  assert.throws(() => card.setConfig({ types: "x" }), /types/);
  card.setConfig(null);
});

test("card: stub config prefers a waste calendar", () => {
  const { HouseWasteCard } = loadCard().module.exports;
  const hass = { states: { "calendar.familie": { attributes: {} }, "calendar.abfall": { attributes: {} }, "light.x": {} } };
  assert.equal(HouseWasteCard.getStubConfig(hass).entity, "calendar.abfall");
  assert.equal(HouseWasteCard.getStubConfig({ states: { "calendar.familie": { attributes: {} } } }).entity, "calendar.familie");
  assert.equal(HouseWasteCard.getStubConfig({ states: {} }).entity, undefined);
});

test("registration: loading the file twice does not throw", () => {
  const ctx = loadCard();
  vm.runInContext(SOURCE, ctx, { filename: "house-waste-card.js" });
  assert.equal(ctx.customCards.filter((c) => c.type === "house-waste-card").length, 1);
});

// ------------------------------------------------------------ editor

test("editor: drops defaults and empty values, keeps YAML-only settings", () => {
  const ctx = loadCard();
  const ed = new ctx.module.exports.HouseWasteCardEditor();
  ed.setConfig({ entity: "calendar.abfall", types: [{ match: "x" }], exclude: ["bio", "windel"] });
  ed._onFormValue({ entity: "calendar.abfall", title: "", count: 3, days_ahead: 60, hide_today_after: "10:00:00", hide_names: false, hide_title: false, exclude: ["bio", "windel"] });
  const cfg = JSON.parse(JSON.stringify(ed.dispatched[0].detail.config));
  assert.deepEqual(cfg, { entity: "calendar.abfall", types: [{ match: "x" }], exclude: ["bio", "windel"] });
  ed._onFormValue({ entity: "calendar.abfall", count: 4, hide_today_after: "12:00:00", exclude: [] });
  const cfg2 = JSON.parse(JSON.stringify(ed.dispatched[1].detail.config));
  assert.deepEqual(cfg2, { entity: "calendar.abfall", types: [{ match: "x" }], count: 4, hide_today_after: "12:00:00" });
});

test("editor: own exclude entries stay selectable", () => {
  const ctx = loadCard();
  const ed = new ctx.module.exports.HouseWasteCardEditor();
  ed._hass = { locale: { language: "de" } };
  ed._config = { exclude: ["bio", "windel"] };
  const opts = ed._schema().filter((s) => s.name === "exclude")[0].selector.select.options;
  assert.ok(opts.some((o) => o.value === "windel"));
  assert.equal(opts.filter((o) => o.value === "bio")[0].label, "Biomüll");
});

test("syntax: nothing newer than ES2019, no flex gap", () => {
  assert.doesNotMatch(SOURCE, /\?\.[a-zA-Z_(\[]/);
  assert.doesNotMatch(SOURCE, /\?\?/);
  assert.doesNotMatch(SOURCE, /replaceAll|replaceChildren|\.at\(/);
  assert.doesNotMatch(SOURCE, /[^-]gap:|inset:/);
});

// ------------------------------------------------------------ schedule (dates in the card)

const plain = (v) => JSON.parse(JSON.stringify(v));

test("schedule: year -> bin -> short German dates", () => {
  const { parseSchedule } = loadCard().module.exports;
  const ev = plain(parseSchedule({ 2027: { Papier: "19.1. 16.2.  16.3", "Restmüll": ["5.1.", "22.01., 12.2."] } }));
  assert.deepEqual(ev.map((e) => [e.summary, e.start.date]), [
    ["Papier", "2027-01-19"], ["Papier", "2027-02-16"], ["Papier", "2027-03-16"],
    ["Restmüll", "2027-01-05"], ["Restmüll", "2027-01-22"], ["Restmüll", "2027-02-12"],
  ]);
});

test("schedule: bins with full dates, several years, YAML dates", () => {
  const { parseSchedule } = loadCard().module.exports;
  const ev = plain(parseSchedule({
    Papier: "2027-01-19; 16.2.2027",
    2027: { Tannenbaum: "9.1." },
    2028: { Tannenbaum: "8.1." },
    Astwerk: [new Date(Date.UTC(2027, 2, 2))],
  }));
  assert.deepEqual(ev.map((e) => e.start.date).sort(), ["2027-01-09", "2027-01-19", "2027-02-16", "2027-03-02", "2028-01-08"]);
  assert.equal(parseSchedule(undefined).length, 0);
  assert.equal(parseSchedule({}).length, 0);
});

test("schedule: a typo names the bin and the text", () => {
  const { parseSchedule } = loadCard().module.exports;
  assert.throws(() => parseSchedule({ 2027: { Papier: "19.1. 31.2." } }), /2027, Papier: "31\.2\." is not a date/);
  assert.throws(() => parseSchedule({ 2027: { Papier: "19.13." } }), /"19\.13\."/);
  assert.throws(() => parseSchedule({ 2027: { Papier: "morgen" } }), /"morgen"/);
  assert.throws(() => parseSchedule({ Papier: "19.1." }), /year is missing/);
  assert.throws(() => parseSchedule({ 2027: { Tannenbaum: 9.1 } }), /quotes/); // YAML reads 9.10 as 9.1
  assert.throws(() => parseSchedule("19.1."), /schedule/);
  assert.throws(() => parseSchedule([{ Papier: "19.1." }]), /schedule/);
  assert.doesNotThrow(() => parseSchedule({ 2028: { Restmüll: "29.2." } })); // leap year
  assert.throws(() => parseSchedule({ 2027: { Restmüll: "29.2." } }), /29\.2\./);
});

test("card: dates from the schedule alone, no calendar is read", () => {
  const ctx = loadCard();
  const now = new Date();
  const y = now.getFullYear();
  const dm = (plus) => {
    const d = new Date(y, now.getMonth(), now.getDate() + plus);
    return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;
  };
  const hass = mkHass([]);
  const card = mkCard(ctx, { hide_today_after: false, schedule: { Papier: `${dm(6)} ${dm(40)}`, "Restmüll": dm(0), "Biomüll": dm(1), "Gelbe Tonne": dm(1) }, exclude: ["bio"] }, hass);
  assert.equal(hass.calls.length, 0);
  assert.deepEqual(texts(card, ".name"), ["Restmüll", "Gelbe Tonne", "Papier"]);
  assert.deepEqual(texts(card, ".when"), ["heute", "morgen", "in 6 Tagen"]);
  assert.equal(card.shadowRoot.querySelectorAll(".note").length, 0);
  card.shadowRoot.querySelector(".tile").click(); // nothing to open without a calendar
  assert.equal(card.dispatched.length, 0);
});

test("card: reminds when the schedule runs out, and when it is over", () => {
  const ctx = loadCard();
  const now = new Date();
  const dm = (plus) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + plus);
    return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;
  };
  const soon = mkCard(ctx, { schedule: { Papier: dm(9) } }, mkHass([]));
  assert.deepEqual(texts(soon, ".when"), ["in 9 Tagen"]);
  assert.equal(texts(soon, ".note")[0], `Termine nur bis ${dm(9)} eingetragen.`);

  const far = mkCard(ctx, { schedule: { Papier: `${dm(9)} ${dm(30)}` } }, mkHass([]));
  assert.equal(far.shadowRoot.querySelectorAll(".note").length, 0);

  const over = mkCard(ctx, { schedule: { Papier: dm(-3) } }, mkHass([]));
  assert.match(texts(over, ".hint")[0], /Keine Termine mehr eingetragen/);
});

test("card: schedule and calendar together", async () => {
  const ctx = loadCard();
  const now = new Date();
  const p = (n) => (n < 10 ? "0" + n : "" + n);
  const at2 = (plus) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + plus);
  const iso = (plus) => { const d = at2(plus); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const hass = mkHass([allDay(iso(2), "Sperrmüll")]);
  const card = mkCard(ctx, { entity: "calendar.abfall", schedule: { Papier: iso(5) } }, hass);
  assert.deepEqual(texts(card, ".name"), ["Papier"]); // own dates do not wait for the calendar
  await flush();
  assert.deepEqual(texts(card, ".name"), ["Sperrmüll", "Papier"]);
  assert.equal(card.shadowRoot.querySelectorAll(".note").length, 0);
});

test("card: setConfig shows a schedule typo", () => {
  const ctx = loadCard();
  const card = new ctx.module.exports.HouseWasteCard();
  assert.throws(() => card.setConfig({ schedule: { 2027: { Papier: "32.1." } } }), /Papier: "32\.1\."/);
});

test("editor: an emptied schedule is dropped", () => {
  const ctx = loadCard();
  const ed = new ctx.module.exports.HouseWasteCardEditor();
  ed.setConfig({ schedule: { 2027: { Papier: "19.1." } } });
  ed._onFormValue({ schedule: {} });
  assert.deepEqual(plain(ed.dispatched[0].detail.config), {});
  assert.equal(ed._schema()[0].name, "schedule");
});
