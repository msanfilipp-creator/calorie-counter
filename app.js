/* Calories: a quick-logging calorie counter. All data stays in this browser. */
"use strict";

// ---------- storage ----------
const KEY = "cc.v1";
const SLOTS = ["Breakfast", "Lunch", "Dinner", "Snack"];
const CHECKIN = {breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner"};
const DEFAULTS = {
  entries: [], meals: [], foods: [], checks: {}, tokens: {}, lastCall: null, vapid: null,
  settings: {
    goals: {kcal: 2200, p: 150, c: 220, f: 80}, oz: true,
    checklist: ["Medication", "Creatine"],
    times: {Breakfast: "10:00", Lunch: "13:30", Dinner: "18:30"},
    usdaKey: "DEMO_KEY", apiKey: "", model: "claude-haiku-5-5", hideBanner: false
  }
};
let S = load();
function load() {
  let d = {};
  try { d = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) {}
  const s = Object.assign({}, DEFAULTS, d);
  s.settings = Object.assign({}, DEFAULTS.settings, d.settings || {});
  s.settings.goals = Object.assign({}, DEFAULTS.settings.goals, (d.settings || {}).goals || {});
  s.settings.times = Object.assign({}, DEFAULTS.settings.times, (d.settings || {}).times || {});
  return s;
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast("Storage is full. Export a backup in Settings."); }
  syncSummary();
}

// ---------- small helpers ----------
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const r0 = n => Math.round(n || 0);
const r1 = n => Math.round((n || 0) * 10) / 10;
const fmt = n => r0(n).toLocaleString("en-US");
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pad = n => String(n).padStart(2, "0");
function dkey(d = new Date()) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
function addDays(key, n) { const [y, m, d] = key.split("-").map(Number); return dkey(new Date(y, m - 1, d + n)); }
function today() { return dkey(); }
function ampm(hhmm) {
  let [h, m] = hhmm.split(":").map(Number); const ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12; return h + ":" + pad(m) + " " + ap;
}
function nowTime() { const d = new Date(); return pad(d.getHours()) + ":" + pad(d.getMinutes()); }
function mealForNow() {
  const h = new Date().getHours() + new Date().getMinutes() / 60;
  return h < 11 ? "Breakfast" : h < 16 ? "Lunch" : h < 21.5 ? "Dinner" : "Snack";
}
function niceDate(key) {
  if (key === today()) return "Today";
  if (key === addDays(today(), -1)) return "Yesterday";
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {weekday: "long", month: "short", day: "numeric"});
}

// ---------- nutrition ----------
function totals(list) {
  return list.reduce((t, e) => ({kcal: t.kcal + (e.kcal || 0), p: t.p + (e.p || 0), c: t.c + (e.c || 0), f: t.f + (e.f || 0)}),
    {kcal: 0, p: 0, c: 0, f: 0});
}
function calc(per, grams) {
  const k = grams / 100;
  return {kcal: per.kcal * k, p: per.p * k, c: per.c * k, f: per.f * k};
}
function dayEntries(key) { return S.entries.filter(e => e.date === key); }
function portionLabel(e) {
  const u = e.unit || "g", q = r1(e.qty);
  if (u === "g") return r0(e.grams) + " g";
  if (u === "each") return q + " × " + r0(e.grams / (e.qty || 1)) + " g";
  const plural = q !== 1 && !["oz", "lb", "kg", "ml", "l", "fl oz", "tbsp", "tsp"].includes(u) && !/s$/.test(u);
  return q + " " + u + (plural ? (/(ch|sh)$/.test(u) ? "es" : "s") : "");
}
function makeEntry(food, grams, qty, unit, meal, date) {
  const per = {kcal: food.kcal, p: food.p, c: food.c, f: food.f};
  return Object.assign({id: uid(), name: food.name, grams: r1(grams), qty: r1(qty), unit, per, u: food.u || {},
    meal, date: date || viewDay, time: nowTime()}, roundM(calc(per, grams)));
}
function roundM(m) { return {kcal: r0(m.kcal), p: r1(m.p), c: r1(m.c), f: r1(m.f)}; }

// ---------- habits ----------
function signature(list) { return list.map(e => e.name).sort().join("|"); }
function usual(meal) {
  const counts = {}, latest = {};
  for (let i = 1; i <= 21; i++) {
    const d = addDays(today(), -i), list = S.entries.filter(e => e.date === d && e.meal === meal);
    if (!list.length) continue;
    const sig = signature(list);
    counts[sig] = (counts[sig] || 0) + 1;
    if (!latest[sig]) latest[sig] = list;
  }
  let best = null;
  for (const sig in counts) if (counts[sig] >= 2 && (!best || counts[sig] > counts[best])) best = sig;
  if (best) return {name: mealName(latest[best]), items: latest[best], times: counts[best]};
  const saved = S.meals.find(m => m.slot === meal);
  if (saved) return {name: saved.name, items: saved.items, saved: true};
  return null;
}
function mealName(items) {
  const n = items.map(i => i.name.split(",")[0]);
  return n.length > 3 ? n.slice(0, 3).join(", ") + " +" + (n.length - 3) : n.join(", ");
}
function recents(limit = 14) {
  const seen = new Set(), out = [];
  for (let i = S.entries.length - 1; i >= 0 && out.length < limit; i--) {
    const e = S.entries[i];
    if (seen.has(e.name)) continue;
    seen.add(e.name); out.push(e);
  }
  return out;
}
function streak() {
  const days = new Set(S.entries.map(e => e.date));
  let d = today(), n = 0;
  if (!days.has(d)) d = addDays(d, -1);
  while (days.has(d)) { n++; d = addDays(d, -1); }
  return n;
}
function nextSlot() {
  const list = dayEntries(today()), now = mealForNow();
  const order = ["Breakfast", "Lunch", "Dinner"];
  if (now === "Snack") return null;
  for (const m of order.slice(order.indexOf(now))) if (!list.some(e => e.meal === m)) return m;
  return null;
}
function pendingChecks(key = today()) {
  const c = S.checks[key] || {};
  return S.settings.checklist.filter(x => !c[x]);
}

// ---------- food parsing (free, on device) ----------
const NUMW = {a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, half: 0.5, quarter: 0.25, couple: 2, few: 3, dozen: 12, some: 1};
const FRAC = {"½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3};
const UNITS = {
  g: "g", gr: "g", gram: "g", grams: "g", kg: "kg", oz: "oz", ounce: "oz", ounces: "oz", lb: "lb", lbs: "lb", pound: "lb", pounds: "lb",
  ml: "ml", l: "l", cup: "cup", cups: "cup", c: "cup", tbsp: "tbsp", tbs: "tbsp", tablespoon: "tbsp", tablespoons: "tbsp",
  tsp: "tsp", teaspoon: "tsp", teaspoons: "tsp", slice: "slice", slices: "slice", piece: "each", pieces: "each", pc: "each", pcs: "each",
  scoop: "scoop", scoops: "scoop", can: "can", cans: "can", serving: "serving", servings: "serving", handful: "handful", handfuls: "handful",
  bowl: "bowl", bowls: "bowl", glass: "glass", glasses: "glass", bottle: "bottle", bottles: "bottle", strip: "strip", strips: "strip",
  link: "link", links: "link", patty: "patty", patties: "patty", bar: "bar", bars: "bar", fillet: "fillet", fillets: "fillet",
  pint: "pint", pints: "pint", packet: "packet", packets: "packet", square: "square", squares: "square", container: "container",
  small: "small", medium: "medium", large: "large", half: "half", wedge: "wedge", ear: "ear", spear: "spear", block: "block",
  roll: "roll", rolls: "roll", stick: "stick", sticks: "stick", pat: "pat", taco: "taco", tacos: "taco", sleeve: "sleeve", box: "box", bag: "bag"
};
const GENERIC = {cup: 240, tbsp: 15, tsp: 5, slice: 30, scoop: 32, can: 355, serving: 100, handful: 28, bowl: 350, glass: 240,
  bottle: 500, strip: 8, link: 25, patty: 113, bar: 50, fillet: 150, pint: 473, packet: 10, square: 10, small: 80, medium: 120,
  large: 160, roll: 200, stick: 28, container: 170, half: 0.5};
const sing = w => w.length > 3 && /ies$/.test(w) ? w.slice(0, -3) + "y" : w.length > 3 && /oes$/.test(w) ? w.slice(0, -2) : w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w;
const words = s => s.toLowerCase().replace(/[^a-z0-9%/ ]+/g, " ").split(/\s+/).filter(Boolean).map(sing);
const STOP = new Set(["of", "the", "some", "with", "my", "fresh", "plain", "cooked", "grilled", "and"]);

function foodIndex() {
  const mine = new Map();
  for (const f of S.foods) mine.set(f.name.toLowerCase(), Object.assign({mine: true}, f));
  const builtBy = new Map(window.FOODS.map(f => [f.name.toLowerCase(), f]));
  for (const e of S.entries) if (!mine.has(e.name.toLowerCase()) && e.per)
    mine.set(e.name.toLowerCase(), {name: e.name, kcal: e.per.kcal, p: e.per.p, c: e.per.c, f: e.per.f, u: e.u || {}, mine: true});
  for (const f of mine.values()) {
    const b = builtBy.get(f.name.toLowerCase());
    if (b) { f.u = Object.assign({}, b.u, f.u); f.a = b.a; }
  }
  const own = [...mine.values()].map(f => ({f, w: new Set(words(f.name + " " + (f.a || "")))}));
  const built = window.FOODS.map(f => ({f, w: new Set(words(f.name + " " + f.a))}));
  return {own, built};
}
function matchFood(q, idx) {
  const qw = words(q).filter(w => !STOP.has(w));
  if (!qw.length) return null;
  const pick = list => {
    let best = null, bestX = 1e9;
    list.forEach((c, i) => {
      if (!qw.every(w => c.w.has(w))) return;
      const nameW = words(c.f.name).filter(w => !STOP.has(w));
      const extra = nameW.filter(w => !qw.includes(w)).length * 100 + i;
      if (extra < bestX) { bestX = extra; best = c.f; }
    });
    return best;
  };
  return pick(idx.own) || pick(idx.built);
}
function lastPortion(name) {
  for (let i = S.entries.length - 1; i >= 0; i--) if (S.entries[i].name === name) return S.entries[i];
  return null;
}
function readQty(tokens) {
  // returns [qty, used]
  let t = tokens[0];
  if (t == null) return [null, 0];
  if (FRAC[t]) return [FRAC[t], 1];
  let m = t.match(/^(\d+(?:\.\d+)?)([½¼¾⅓⅔])?$/);
  if (m) {
    let q = parseFloat(m[1]) + (m[2] ? FRAC[m[2]] : 0), used = 1;
    const n = tokens[1] && tokens[1].match(/^(\d+)\/(\d+)$/);
    if (n) { q += +n[1] / +n[2]; used = 2; }
    return [q, used];
  }
  m = t.match(/^(\d+)\/(\d+)$/);
  if (m) return [+m[1] / +m[2], 1];
  if (t === "half" && tokens[1] === "a") return [0.5, 2];
  if (NUMW[t] != null && tokens.length > 1) {
    if (t === "a" && tokens[1] === "half") return [0.5, 2];
    if ((t === "a" || t === "an") && tokens[1] === "couple") return [2, tokens[2] === "of" ? 3 : 2];
    return [NUMW[t], 1];
  }
  return [null, 0];
}
function parseSegment(seg, idx) {
  let s = seg.toLowerCase().trim().replace(/(\d)(g|oz|lbs?|ml|kg)\b/g, "$1 $2").replace(/fl\.? oz/g, "floz");
  s = s.replace(/^(i (had|ate)|had|ate)\s+/, "");
  let tok = s.split(/\s+/).filter(Boolean);
  if (!tok.length) return null;
  let [qty, used] = readQty(tok);
  tok = tok.slice(used);
  if (qty != null && (tok[0] === "a" || tok[0] === "an") && tok.length > 1) tok.shift();
  let unit = null;
  if (tok[0] === "floz") { unit = "fl oz"; tok.shift(); }
  else if (tok.length > 1 && UNITS[tok[0]]) { unit = UNITS[tok[0]]; tok.shift(); }
  if (tok[0] === "of") tok.shift();
  // trailing quantity: "chicken 6 oz"
  if (qty == null) {
    const m = tok.join(" ").match(/^(.*?)\s+(\d+(?:\.\d+)?)\s*(g|oz|lb|cup|cups|tbsp|tsp|slices?)?$/);
    if (m) { tok = m[1].split(" "); qty = +m[2]; unit = m[3] ? UNITS[m[3]] : unit; }
  }
  const text = tok.join(" ");
  if (!text) return null;
  // saved meal by name
  const sm = S.meals.find(m => m.name.toLowerCase() === text || m.name.toLowerCase() === s);
  if (sm) return {meal: sm, text: seg.trim(), mult: qty || 1};
  const food = matchFood(text, idx);
  if (!food) return {text: seg.trim(), query: text, qty, unit, food: null};
  return Object.assign({text: seg.trim(), food}, portion(food, qty, unit));
}
function portion(food, qty, unit) {
  const u = food.u || {};
  const firstUnit = Object.keys(u)[0];
  if (qty == null && unit == null) {
    const last = food.mine && lastPortion(food.name);
    if (last) return {qty: last.qty, unit: last.unit, grams: last.grams};
    if (u.each) return {qty: 1, unit: "each", grams: u.each};
    if (firstUnit) return {qty: 1, unit: firstUnit, grams: u[firstUnit]};
    return {qty: 100, unit: "g", grams: 100};
  }
  if (["small", "medium", "large", "half"].includes(unit) && !u[unit]) {
    if (unit === "half") qty = (qty || 1) * 0.5;
    unit = null;
    if (qty == null) return portion(food, null, null);
  }
  if (qty == null) qty = 1;
  if (!unit && food.mine) {
    const last = lastPortion(food.name);
    if (last && last.unit !== "g" && last.unit !== "oz" && last.qty) return {qty, unit: last.unit, grams: qty * last.grams / last.qty};
  }
  if (!unit) {
    if (u.each) return {qty, unit: "each", grams: qty * u.each};
    if (firstUnit) return {qty, unit: firstUnit, grams: qty * u[firstUnit]};
    return {qty: qty * 100, unit: "g", grams: qty * 100};
  }
  const w = unitGrams(food, unit);
  return {qty, unit, grams: qty * w, guess: !u[unit] && !["g", "oz", "lb", "kg", "ml", "l"].includes(unit)};
}
function unitGrams(food, unit) {
  const u = food.u || {};
  if (u[unit]) return u[unit];
  if (unit === "g") return 1;
  if (unit === "oz") return 28.35;
  if (unit === "lb") return 453.6;
  if (unit === "kg") return 1000;
  if (unit === "ml") return 1;
  if (unit === "l") return 1000;
  if (unit === "fl oz") return 29.6;
  if (unit === "half") return (u.each || 100) / 2;
  if (unit === "serving") return u.serving || u.each || 100;
  return GENERIC[unit] || u.each || 100;
}
function parseText(txt) {
  const idx = foodIndex();
  return txt.split(/\s*(?:,|;|\n|\+|&|\band\b|\bwith\b|\bplus\b)\s*/i).map(s => s.trim()).filter(Boolean).map(s => parseSegment(s, idx)).filter(Boolean);
}

// ---------- outside data (free) ----------
async function usdaSearch(q) {
  const key = S.settings.usdaKey || "DEMO_KEY";
  const url = "https://api.nal.usda.gov/fdc/v1/foods/search?pageSize=20&dataType=Foundation,SR%20Legacy,Branded&query=" + encodeURIComponent(q) + "&api_key=" + encodeURIComponent(key);
  const r = await fetch(url);
  if (r.status === 429) throw new Error("USDA search limit reached. Add a free key in Settings.");
  if (!r.ok) throw new Error("USDA search failed (" + r.status + ")");
  const j = await r.json();
  return (j.foods || []).map(f => {
    const n = id => (f.foodNutrients || []).find(x => x.nutrientId === id)?.value;
    const kcal = n(1008) ?? n(2047) ?? n(2048);
    if (kcal == null) return null;
    const u = {};
    if (f.servingSize && /^g|grm$/i.test(f.servingSizeUnit || "")) u.serving = f.servingSize;
    const name = titleCase(f.description) + (f.brandName || f.brandOwner ? " (" + titleCase(f.brandName || f.brandOwner) + ")" : "");
    return {name, kcal, p: n(1003) || 0, c: n(1005) || 0, f: n(1004) || 0, u, src: "USDA"};
  }).filter(Boolean);
}
function titleCase(s) {
  s = String(s || "");
  return s === s.toUpperCase() ? s.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()) : s;
}
async function offLookup(code) {
  const r = await fetch("https://world.openfoodfacts.org/api/v2/product/" + encodeURIComponent(code) + ".json?fields=product_name,brands,nutriments,serving_quantity,serving_size");
  if (!r.ok) throw new Error("Lookup failed (" + r.status + ")");
  const j = await r.json();
  if (j.status !== 1 || !j.product) return null;
  const p = j.product, n = p.nutriments || {};
  const kcal = n["energy-kcal_100g"] ?? (n["energy_100g"] ? n["energy_100g"] / 4.184 : null);
  if (kcal == null) return null;
  const u = {};
  if (+p.serving_quantity) u.serving = +p.serving_quantity;
  return {name: (p.product_name || "Product") + (p.brands ? " (" + p.brands.split(",")[0] + ")" : ""), kcal: +kcal,
    p: +n.proteins_100g || 0, c: +n.carbohydrates_100g || 0, f: +n.fat_100g || 0, u, src: "barcode " + code};
}

// ---------- Claude (costs tokens, always asks first) ----------
const PRICES = {"claude-haiku-5-5": [0.10, 0.50], "claude-sonnet-5-5": [2, 10], "claude-opus-5-5": [4, 20]};
const SYS = "You estimate food nutrition for a calorie log. Return every distinct food with the amount eaten in grams and the nutrition for that amount (not per 100 g). US portions. One large egg is 50 g. Be concise.";
const SCHEMA = {type: "object", additionalProperties: false, required: ["items"], properties: {items: {type: "array", items: {
  type: "object", additionalProperties: false, required: ["name", "grams", "kcal", "protein", "carbs", "fat"],
  properties: {name: {type: "string"}, grams: {type: "number"}, kcal: {type: "number"}, protein: {type: "number"}, carbs: {type: "number"}, fat: {type: "number"}}}}}};
function month() { return today().slice(0, 7); }
function tokenStats() { return S.tokens[month()] || {calls: 0, in: 0, out: 0}; }
function costOf(i, o, model = S.settings.model) {
  const p = PRICES[model] || PRICES["claude-haiku-5-5"];
  return (i * p[0] + o * p[1]) / 1e6;
}
function money(x) { return x < 0.01 ? "under 1¢" : "$" + x.toFixed(2); }

function confirmTokens(kind, estIn, extraHTML = "") {
  return new Promise(resolve => {
    const t = tokenStats(), last = S.lastCall;
    if (!S.settings.apiKey) {
      modal(`<h3>✦ Add your Anthropic key</h3><p>${esc(kind)} uses Claude, which bills your Anthropic account. Add an API key in Settings → Advanced first. Everything else in the app is free.</p>
        <div class="btns"><button class="btn" data-x>Not now</button><button class="btn go" data-set>Open Settings</button></div>`,
        m => { m.querySelector("[data-x]").onclick = () => { closeModal(); resolve(null); };
          m.querySelector("[data-set]").onclick = () => { closeModal(); closeSheet(); openSettings(true); resolve(null); }; });
      return;
    }
    modal(`<h3>✦ This uses tokens</h3>
      <p>${esc(kind)} sends a request to Claude. It uses tokens from your Anthropic account.</p>
      ${extraHTML}
      <div class="tok num">
        <div><span>This request</span><b>≈ ${fmt(estIn + 150)} tokens · ${money(costOf(estIn, 150))}</b></div>
        ${last ? `<div><span>Last request</span><span>${fmt(last.in + last.out)} tokens</span></div>` : ""}
        <div><span>This month</span><span>${t.calls} call${t.calls === 1 ? "" : "s"} · ${fmt(t.in + t.out)} tokens · ${money(costOf(t.in, t.out))}</span></div>
      </div>
      <div class="btns"><button class="btn" data-x>Cancel</button><button class="btn ai" data-ok>Use tokens</button></div>`,
      m => {
        m.querySelector("[data-x]").onclick = () => { closeModal(); resolve(null); };
        m.querySelector("[data-ok]").onclick = () => { const note = m.querySelector("#note")?.value || ""; closeModal(); resolve({note}); };
      });
  });
}
async function callClaude(content) {
  const base = {model: S.settings.model, max_tokens: 1024, system: SYS, messages: [{role: "user", content}]};
  const lean = Object.assign({}, base, {thinking: {type: "disabled"}, output_config: {effort: "low", format: {type: "json_schema", schema: SCHEMA}}});
  const send = body => fetch("https://api.anthropic.com/v1/messages", {method: "POST", headers: {
    "content-type": "application/json", "x-api-key": S.settings.apiKey, "anthropic-version": "2026-10-21",
    "anthropic-dangerous-direct-browser-access": "true"}, body: JSON.stringify(body)});
  let r = await send(lean);
  if (r.status === 400) { // a rejected request costs nothing; retry with plain settings
    base.messages[0].content = [].concat(content, {type: "text", text: 'Reply with JSON only: {"items":[{"name","grams","kcal","protein","carbs","fat"}]}'});
    r = await send(base);
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error?.message || ("Claude request failed (" + r.status + ")"));
  const u = j.usage || {}, m = month(), t = S.tokens[m] || {calls: 0, in: 0, out: 0};
  t.calls++; t.in += u.input_tokens || 0; t.out += u.output_tokens || 0; S.tokens[m] = t;
  S.lastCall = {in: u.input_tokens || 0, out: u.output_tokens || 0, at: Date.now()};
  save();
  if (j.stop_reason === "refusal") throw new Error("Claude declined this one. Try typing it instead.");
  const txt = (j.content || []).filter(b => b.type === "text").map(b => b.text).join("");
  const json = JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1));
  toast(`Used ${fmt(S.lastCall.in + S.lastCall.out)} tokens`);
  return (json.items || []).filter(i => i.grams > 0).map(i => {
    const g = i.grams;
    return {food: {name: i.name, kcal: i.kcal / g * 100, p: i.protein / g * 100, c: i.carbs / g * 100, f: i.fat / g * 100, u: {}}, qty: r0(g), unit: "g", grams: g, ai: true};
  });
}
async function shrinkImage(file, max = 800) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement("canvas");
    cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
    cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
    const data = cv.toDataURL("image/jpeg", 0.7);
    return {data: data.split(",")[1], url: data, tokens: Math.ceil(cv.width * cv.height / 750)};
  } finally { URL.revokeObjectURL(url); }
}

// ---------- UI shell ----------
let viewDay = today();
function render() {
  if (viewDay > today()) viewDay = today();
  const list = dayEntries(viewDay), t = totals(list), g = S.settings.goals;
  const left = g.kcal - t.kcal, pct = Math.min(1, t.kcal / g.kcal), C = 2 * Math.PI * 56;
  const isToday = viewDay === today(), st = streak();
  const nx = isToday ? nextSlot() : null, us = nx && usual(nx);
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const pend = pendingChecks(viewDay);

  let h = `<header class="hdr"><h1>${esc(niceDate(viewDay))}<small>${isToday ? new Date().toLocaleDateString("en-US", {weekday: "long", month: "long", day: "numeric"}) : ""}</small></h1>
    ${st ? `<span class="pill" title="Days logged in a row">🔥 ${st}</span>` : ""}
    <button class="iconbtn" data-act="settings" aria-label="Settings">⚙︎</button></header>`;

  h += `<div class="strip" id="strip">`;
  for (let i = 29; i >= 0; i--) {
    const d = addDays(today(), -i), k = totals(dayEntries(d)).kcal, hgt = Math.min(1, k / g.kcal) * 100;
    const [, , dd] = d.split("-");
    h += `<button class="day ${d === viewDay ? "sel" : ""}" data-day="${d}" aria-label="${d}"><span class="b"><i class="${k > g.kcal * 1.05 ? "over" : ""}" style="height:${hgt}%"></i></span>${+dd}</button>`;
  }
  h += `</div>`;

  if (!standalone && !S.settings.hideBanner && /iPhone|iPad|iPod/.test(navigator.userAgent))
    h += `<div class="banner"><div style="flex:1"><b>Add this to your Home Screen</b>Tap Share, then “Add to Home Screen”. Check-in notifications only work from there, and your log lives in that copy.</div><button class="x" data-act="hidebanner" aria-label="Dismiss">✕</button></div>`;

  if (!isToday) h += `<div class="pastnote"><span>Viewing ${esc(niceDate(viewDay))}. New items go to this day.</span><button class="btn sm go" data-day="${today()}">Back to today</button></div>`;

  h += `<div class="card hero"><div class="ring"><svg width="132" height="132"><circle cx="66" cy="66" r="56" fill="none" stroke="var(--line)" stroke-width="13"/>
      <circle cx="66" cy="66" r="56" fill="none" stroke="${left < 0 ? "var(--amber)" : "var(--green)"}" stroke-width="13" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct)}"/></svg>
      <div class="mid"><b class="num">${fmt(Math.abs(left))}</b><span>${left < 0 ? "kcal over" : "kcal left"}</span></div></div>
    <div class="macros">${[["p", "Protein", "--p"], ["c", "Carbs", "--c"], ["f", "Fat", "--f"]].map(([k, n, col]) => {
      const l = g[k] - t[k];
      return `<div class="mac"><div class="top"><b>${n}</b><span class="muted num">${l >= 0 ? fmt(l) + " g left" : fmt(-l) + " g over"}</span></div>
        <div class="bar"><i style="width:${Math.min(100, t[k] / g[k] * 100)}%;background:var(${col})"></i></div></div>`;
    }).join("")}<div class="eaten num">${fmt(t.kcal)} of ${fmt(g.kcal)} kcal eaten</div></div></div>`;

  if (nx) {
    const k = us ? totals(us.items).kcal : 0;
    h += `<div class="card next"><div class="lbl">Up next · ${esc(nx)}</div>`;
    h += us ? `<h3>${esc(us.name)}</h3><p>${fmt(k)} kcal · ${us.saved ? "your saved meal" : "your usual, " + us.times + " times in 3 weeks"}</p>
        <div class="btns"><button class="btn go" data-act="usual" data-meal="${nx}">Log it</button><button class="btn" data-act="log" data-meal="${nx}">Something else</button></div>`
      : `<h3>What's for ${esc(nx.toLowerCase())}?</h3><p>Log it once or twice and it shows up here as a one-tap usual.</p>
        <div class="btns"><button class="btn go" data-act="log" data-meal="${nx}">Log ${esc(nx.toLowerCase())}</button></div>`;
    h += `</div>`;
  }

  if (S.settings.checklist.length) {
    const c = S.checks[viewDay] || {};
    h += `<div class="checks"><span class="t">Daily</span>${S.settings.checklist.map(x =>
      `<button class="chip ${c[x] ? "done" : "todo"}" data-check="${esc(x)}">${c[x] ? "✓" : "○"} ${esc(x)}</button>`).join("")}</div>`;
  }

  for (const m of SLOTS) {
    const items = list.filter(e => e.meal === m), mt = totals(items);
    const yday = S.entries.filter(e => e.date === addDays(viewDay, -1) && e.meal === m);
    h += `<div class="card meal"><div class="mh"><h2>${m}</h2>${items.length ? `<span class="k num">${fmt(mt.kcal)} kcal</span>
      <button class="more" data-act="mealmenu" data-meal="${m}" aria-label="${m} options">•••</button>` : ""}</div>`;
    for (const e of items) h += `<div class="sw" data-sw><button class="row" data-edit="${e.id}"><div class="n"><b>${esc(e.name)}</b>
        <span>${esc(portionLabel(e))} · P ${r0(e.p)} · C ${r0(e.c)} · F ${r0(e.f)}</span></div><span class="kc num">${fmt(e.kcal)}</span></button>
        <div class="acts"><button class="e" data-edit="${e.id}">Edit</button><button class="d" data-del="${e.id}">Delete</button></div></div>`;
    h += items.length ? `<div class="foot"><button class="add" data-act="log" data-meal="${m}">+ Add to ${m.toLowerCase()}</button></div>`
      : `<div class="empty"><button class="btn" data-act="log" data-meal="${m}">+ Add</button>${yday.length ? `<button class="btn" data-act="yday" data-meal="${m}">Same as yesterday</button>` : ""}</div>`;
    h += `</div>`;
  }
  $("#app").innerHTML = h;
  const strip = $("#strip"); strip.scrollLeft = strip.scrollWidth;
  const sel = strip.querySelector(".sel"); if (sel && viewDay !== today()) sel.scrollIntoView({inline: "center", block: "nearest"});
}

// global clicks
document.addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b) return;
  const d = b.dataset;
  if (d.day) { viewDay = d.day; render(); return; }
  if (d.check != null) {
    const c = S.checks[viewDay] = S.checks[viewDay] || {};
    c[d.check] = !c[d.check]; save(); render(); return;
  }
  if (d.edit) { openEdit(d.edit); return; }
  if (d.del) { delEntry(d.del); return; }
  switch (d.act) {
    case "settings": openSettings(); break;
    case "log": openLog(d.meal); break;
    case "meals": openMeals(); break;
    case "scan": openScan(); break;
    case "photo": photoFlow(); break;
    case "usual": logUsual(d.meal); break;
    case "yday": sameAsYesterday(d.meal); break;
    case "mealmenu": mealMenu(d.meal); break;
    case "hidebanner": S.settings.hideBanner = true; save(); render(); break;
  }
});
$("#bar").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  e.stopPropagation();
  ({log: () => openLog(), meals: openMeals, scan: openScan, photo: photoFlow})[b.dataset.act]();
});

// ---------- actions ----------
function addEntries(list, msg) {
  S.entries.push(...list); save(); render();
  const ids = list.map(e => e.id);
  toast(msg || `Added ${list.length === 1 ? list[0].name : list.length + " items"} · ${fmt(totals(list).kcal)} kcal`, () => {
    S.entries = S.entries.filter(e => !ids.includes(e.id)); save(); render();
  });
}
function cloneItems(items, meal, mult = 1) {
  return items.map(i => {
    const per = i.per || {kcal: i.kcal / i.grams * 100, p: i.p / i.grams * 100, c: i.c / i.grams * 100, f: i.f / i.grams * 100};
    return makeEntry(Object.assign({name: i.name, u: i.u}, per), i.grams * mult, (i.qty || i.grams) * mult, i.unit || "g", meal, viewDay);
  });
}
function logUsual(meal) { const u = usual(meal); if (u) addEntries(cloneItems(u.items, meal), `Logged ${meal.toLowerCase()} · ${fmt(totals(u.items).kcal)} kcal`); }
function sameAsYesterday(meal) {
  const y = S.entries.filter(e => e.date === addDays(viewDay, -1) && e.meal === meal);
  addEntries(cloneItems(y, meal), `Copied yesterday's ${meal.toLowerCase()}`);
}
function delEntry(id) {
  const i = S.entries.findIndex(e => e.id === id); if (i < 0) return;
  const [e] = S.entries.splice(i, 1); save(); render(); closeSheet();
  toast(`Deleted ${e.name}`, () => { S.entries.splice(i, 0, e); save(); render(); });
}
function mealMenu(meal) {
  const items = dayEntries(viewDay).filter(e => e.meal === meal);
  sheet(`<div class="sh"><h2>${meal}</h2><button class="x" data-close>✕</button></div>
    <div class="list">
      <button class="li" data-m="save"><div class="n"><b>★ Save as a meal</b><span>Log all ${items.length} items with one tap later</span></div></button>
      ${viewDay !== today() ? `<button class="li" data-m="copy"><div class="n"><b>Copy to today</b><span>Same items, today's ${meal.toLowerCase()}</span></div></button>` : ""}
      <button class="li" data-m="again"><div class="n"><b>Log again</b><span>Add the same items once more</span></div></button>
      <button class="li" data-m="clear"><div class="n"><b style="color:var(--red)">Clear ${meal.toLowerCase()}</b></div></button>
    </div>`, sh => {
    sh.querySelector("[data-m=save]").onclick = () => saveMealPrompt(items, meal);
    sh.querySelector("[data-m=again]").onclick = () => { closeSheet(); addEntries(cloneItems(items, meal)); };
    const cp = sh.querySelector("[data-m=copy]");
    if (cp) cp.onclick = () => { closeSheet(); viewDay = today(); addEntries(cloneItems(items, meal)); };
    sh.querySelector("[data-m=clear]").onclick = () => {
      closeSheet(); const ids = items.map(e => e.id), old = S.entries.slice();
      S.entries = S.entries.filter(e => !ids.includes(e.id)); save(); render();
      toast(`Cleared ${meal.toLowerCase()}`, () => { S.entries = old; save(); render(); });
    };
  });
}
function saveMealPrompt(items, slot) {
  modal(`<h3>★ Save as a meal</h3><p>${esc(mealName(items))} · ${fmt(totals(items).kcal)} kcal</p>
    <input id="mname" class="field wide" placeholder="Name, like “Usual breakfast”" value="${esc(slot ? "My " + slot.toLowerCase() : "")}" style="margin-bottom:12px">
    <div class="btns"><button class="btn" data-x>Cancel</button><button class="btn go" data-ok>Save</button></div>`, m => {
    const inp = m.querySelector("#mname"); inp.select();
    m.querySelector("[data-x]").onclick = closeModal;
    m.querySelector("[data-ok]").onclick = () => {
      const name = inp.value.trim() || mealName(items);
      S.meals = S.meals.filter(x => x.name.toLowerCase() !== name.toLowerCase());
      S.meals.push({id: uid(), name, slot: slot || null, items: items.map(e => ({name: e.name, grams: e.grams, qty: e.qty, unit: e.unit, per: e.per, u: e.u,
        kcal: e.kcal, p: e.p, c: e.c, f: e.f}))});
      save(); closeModal(); closeSheet(); toast(`Saved “${name}”. Type its name or find it under Meals.`);
    };
  });
}

// ---------- sheets / modal / toast ----------
let sheetCleanup = null;
function sheet(html, after) {
  if (sheetCleanup) { sheetCleanup(); sheetCleanup = null; }
  const s = $("#sheet");
  s.innerHTML = `<div class="grab"></div>` + html; s.hidden = false; $("#scrim").hidden = false;
  s.scrollTop = 0;
  s.querySelectorAll("[data-close]").forEach(b => b.onclick = closeSheet);
  s.onclick = e => e.stopPropagation();
  if (after) after(s);
  return s;
}
function closeSheet() {
  if (sheetCleanup) { sheetCleanup(); sheetCleanup = null; }
  $("#sheet").hidden = true; $("#scrim").hidden = true; $("#sheet").innerHTML = "";
}
$("#scrim").onclick = closeSheet;
function modal(html, after) {
  const m = $("#modal"); m.innerHTML = `<div class="dlg">${html}</div>`; m.hidden = false;
  m.onclick = e => { if (e.target === m) closeModal(); e.stopPropagation(); };
  if (after) after(m);
}
function closeModal() { $("#modal").hidden = true; $("#modal").innerHTML = ""; }
let toastT;
function toast(msg, undo) {
  const t = $("#toast");
  t.innerHTML = `<span>${esc(msg)}</span>` + (undo ? `<button>Undo</button>` : "");
  t.hidden = false; clearTimeout(toastT);
  if (undo) t.querySelector("button").onclick = e => { e.stopPropagation(); undo(); t.hidden = true; };
  toastT = setTimeout(() => t.hidden = true, undo ? 5000 : 2600);
}

// ---------- Log sheet ----------
function openLog(meal) {
  let cur = meal || (viewDay === today() ? mealForNow() : "Snack");
  let parsed = [], usdaT, usdaQ = "";
  const rec = recents();
  sheet(`<div class="sh"><h2>Log food</h2><button class="x" data-close>✕</button></div>
    <div class="seg" id="slots">${SLOTS.map(s => `<button data-slot="${s}" class="${s === cur ? "on" : ""}">${s}</button>`).join("")}</div>
    <textarea class="say" id="say" placeholder="Type what you ate. “2 eggs, toast, coffee”" enterkeyhint="done" autocapitalize="off"></textarea>
    <div class="hint">Tip: tap the 🎤 on your keyboard to say it. Saved meal names work too.</div>
    <div id="parsed"></div>
    <div id="usda"></div>
    <div class="tools" id="tools">
      <button data-t="scan"><span class="i">▥</span>Barcode</button>
      <button data-t="photo" class="aiT"><span class="i">◉</span>Photo ✦</button>
      <button data-t="custom"><span class="i">✎</span>Custom</button>
    </div>
    <div id="recent">${rec.length ? `<div class="sec">Recent · tap + to add</div><div class="list">${rec.map((e, i) =>
      `<div class="li"><button class="n" data-r="${i}" style="text-align:left"><b>${esc(e.name)}</b><span>${esc(portionLabel(e))} · ${fmt(e.kcal)} kcal</span></button>
       <button class="plus" data-ra="${i}" aria-label="Add ${esc(e.name)}">+</button></div>`).join("")}</div>` : ""}</div>
    <div class="cta" id="cta" hidden><button class="btn go" id="addAll"></button></div>`, sh => {
    const say = sh.querySelector("#say");
    sh.querySelector("#slots").onclick = e => {
      const b = e.target.closest("[data-slot]"); if (!b) return;
      cur = b.dataset.slot; sh.querySelectorAll("#slots button").forEach(x => x.classList.toggle("on", x === b));
    };
    sh.querySelector("#tools").onclick = e => {
      const t = e.target.closest("[data-t]")?.dataset.t;
      if (t === "scan") openScan(cur); if (t === "photo") photoFlow(cur); if (t === "custom") openCustom(cur, say.value);
    };
    sh.querySelector("#recent").onclick = e => {
      const a = e.target.closest("[data-ra]"), r = e.target.closest("[data-r]");
      if (a) { const x = rec[+a.dataset.ra]; addEntries(cloneItems([x], cur)); a.textContent = "✓"; }
      if (r) { const x = rec[+r.dataset.r]; openPortion(Object.assign({name: x.name, u: x.u, mine: true}, x.per), cur, x); }
    };
    const update = () => {
      const txt = say.value.trim();
      parsed = txt ? parseText(txt) : [];
      sh.querySelector("#recent").hidden = !!txt;
      drawParsed();
      clearTimeout(usdaT);
      const miss = parsed.filter(p => !p.food && !p.meal);
      const q = miss.length === 1 && parsed.length === 1 ? miss[0].query : "";
      if (q && q.length >= 3) usdaT = setTimeout(() => runUsda(q), 700);
      else { usdaQ = ""; sh.querySelector("#usda").innerHTML = ""; }
    };
    const drawParsed = () => {
      const box = sh.querySelector("#parsed"), cta = sh.querySelector("#cta");
      if (!parsed.length) { box.innerHTML = ""; cta.hidden = true; return; }
      box.innerHTML = `<div class="list">${parsed.map((p, i) => {
        if (p.meal) return `<div class="li"><div class="n"><b>★ ${esc(p.meal.name)}</b><span>Saved meal · ${fmt(totals(p.meal.items).kcal * p.mult)} kcal</span></div></div>`;
        if (!p.food) return `<div class="li warn"><div class="n"><b>${esc(p.text)}</b><span>Not in your foods yet</span></div>
          <div class="opts"><button class="btn sm" data-fix="${i}">Search</button><button class="btn sm" data-ai="${i}" style="color:var(--ai)">✦ Ask</button></div></div>`;
        const m = calc(p.food, p.grams);
        return `<button class="li" data-p="${i}"><div class="n"><b>${esc(p.food.name)}</b><span>${esc(portionLabel(p))}${p.unit !== "g" ? " · " + r0(p.grams) + " g" : ""}${p.guess ? " (estimate)" : ""}</span></div><span class="kc num">${fmt(m.kcal)}</span></button>`;
      }).join("")}</div>`;
      const ok = parsed.filter(p => p.food || p.meal);
      const kc = ok.reduce((s, p) => s + (p.meal ? totals(p.meal.items).kcal * p.mult : calc(p.food, p.grams).kcal), 0);
      cta.hidden = !ok.length;
      sh.querySelector("#addAll").textContent = `Add ${ok.length === 1 ? "1 item" : ok.length + " items"} · ${fmt(kc)} kcal`;
      box.onclick = e => {
        const p = e.target.closest("[data-p]"), fx = e.target.closest("[data-fix]"), ai = e.target.closest("[data-ai]");
        if (p) { const it = parsed[+p.dataset.p]; openPortion(it.food, cur, it, np => { Object.assign(it, np); drawParsed(); }); }
        if (fx) runUsda(parsed[+fx.dataset.fix].query, true);
        if (ai) askClaudeText(parsed.filter(x => !x.food && !x.meal).map(x => x.text).join(", "), cur);
      };
    };
    const runUsda = async (q, force) => {
      if (q === usdaQ && !force) return;
      usdaQ = q;
      const box = sh.querySelector("#usda");
      box.innerHTML = `<div class="sec">USDA database · free</div><div class="list"><div class="li"><span class="spin"></span><span class="muted">Searching “${esc(q)}”…</span></div></div>`;
      try {
        const res = await usdaSearch(q);
        if (usdaQ !== q) return;
        box.innerHTML = `<div class="sec">USDA results for “${esc(q)}”</div><div class="list">${res.length ? res.slice(0, 12).map((f, i) =>
          `<button class="li" data-u="${i}"><div class="n"><b>${esc(f.name)}</b><span>${fmt(f.kcal)} kcal per 100 g${f.u.serving ? " · serving " + r0(f.u.serving) + " g" : ""}</span></div><span class="plus">›</span></button>`).join("")
          : `<div class="li"><span class="muted">No matches. Try fewer words, or ✦ Ask Claude.</span></div>`}</div>`;
        box.onclick = e => { const b = e.target.closest("[data-u]"); if (b) openPortion(res[+b.dataset.u], cur); };
      } catch (err) {
        box.innerHTML = `<div class="list"><div class="li"><span class="muted">${esc(err.message === "Failed to fetch" ? "Can't reach USDA right now. Check your connection." : err.message)}</span></div></div>`;
      }
    };
    say.addEventListener("input", update);
    sh.querySelector("#addAll").onclick = () => {
      const out = [];
      for (const p of parsed) {
        if (p.meal) out.push(...cloneItems(p.meal.items, cur, p.mult));
        else if (p.food) out.push(makeEntry(p.food, p.grams, p.qty, p.unit, cur));
      }
      if (!out.length) return;
      closeSheet(); addEntries(out);
    };
    if (!meal) setTimeout(() => say.focus(), 250);
  });
}

// ---------- Portion sheet ----------
function openPortion(food, meal, prev, onDone, entryId) {
  const units = ["oz", "g", ...Object.keys(food.u || {}).filter(u => !["oz", "g"].includes(u))];
  let unit = prev?.unit && units.includes(prev.unit) ? prev.unit : (food.u?.each ? "each" : food.u?.serving ? "serving" : S.settings.oz ? "oz" : "g");
  if (unit === "each" && !units.includes("each")) unit = "g";
  let qty = prev ? (unit === prev.unit ? prev.qty : gramsTo(prev.grams, unit)) : (unit === "oz" ? 4 : unit === "g" ? 100 : 1);
  let cur = meal;
  function gramsTo(g, u) { return r1(g / unitGrams(food, u)); }
  const quick = u => u === "g" ? [50, 100, 150, 200, 250] : u === "oz" ? [2, 3, 4, 6, 8] : [0.5, 1, 1.5, 2, 3];
  const step = u => u === "g" ? 10 : u === "oz" ? 0.5 : 0.5;
  sheet(`<div class="sh"><h2 style="font-size:18px">${esc(food.name)}</h2><button class="x" data-close>✕</button></div>
    ${entryId || onDone ? "" : `<div class="seg" id="slots">${SLOTS.map(s => `<button data-slot="${s}" class="${s === cur ? "on" : ""}">${s}</button>`).join("")}</div>`}
    <div class="big-k"><b class="num" id="kc"></b><div id="gr"></div></div>
    <div class="seg" id="units">${units.map(u => `<button data-u="${esc(u)}" class="${u === unit ? "on" : ""}">${esc(u === "each" ? "each" : u)}</button>`).join("")}</div>
    <div class="amt"><button id="minus" aria-label="Less">−</button><input id="q" type="text" inputmode="decimal" class="num"><button id="plus" aria-label="More">+</button></div>
    <div class="quick" id="quick"></div>
    <div class="mrow num" id="mr"></div>
    ${entryId ? `<div class="sec">Meal</div><div class="seg" id="slots">${SLOTS.map(s => `<button data-slot="${s}" class="${s === cur ? "on" : ""}">${s}</button>`).join("")}</div>` : ""}
    <div class="btns">${entryId ? `<button class="btn danger" id="del">Delete</button>` : ""}<button class="btn go" id="ok" style="flex:2"></button></div>
    <p class="tiny faint" style="text-align:center;margin-top:10px">${fmt(food.kcal)} kcal · P ${r1(food.p)} · C ${r1(food.c)} · F ${r1(food.f)} per 100 g${food.src ? " · " + esc(food.src) : ""}</p>`, sh => {
    const q = sh.querySelector("#q");
    const grams = () => (parseFloat(q.value) || 0) * unitGrams(food, unit);
    const draw = () => {
      const m = calc(food, grams());
      sh.querySelector("#kc").textContent = fmt(m.kcal) + " kcal";
      sh.querySelector("#gr").textContent = unit === "g" ? (r1(grams() / 28.35) + " oz") : (r0(grams()) + " g");
      sh.querySelector("#mr").innerHTML = `<div><b>${r0(m.p)}g</b><span>Protein</span></div><div><b>${r0(m.c)}g</b><span>Carbs</span></div><div><b>${r0(m.f)}g</b><span>Fat</span></div>`;
      sh.querySelector("#ok").textContent = entryId ? "Save" : onDone ? "Done" : `Add to ${cur.toLowerCase()}`;
      sh.querySelector("#quick").innerHTML = quick(unit).map(v => `<button data-q="${v}" class="${+q.value === v ? "on" : ""}">${v}</button>`).join("");
    };
    q.value = r1(qty); draw();
    q.oninput = draw;
    q.onfocus = () => q.select();
    sh.querySelector("#units").onclick = e => {
      const b = e.target.closest("[data-u]"); if (!b) return;
      const g = grams(); unit = b.dataset.u; q.value = gramsTo(g, unit) || (unit === "g" ? 100 : 1);
      sh.querySelectorAll("#units button").forEach(x => x.classList.toggle("on", x === b)); draw();
    };
    sh.querySelector("#quick").onclick = e => { const b = e.target.closest("[data-q]"); if (b) { q.value = b.dataset.q; draw(); } };
    sh.querySelector("#minus").onclick = () => { q.value = Math.max(0, r1((parseFloat(q.value) || 0) - step(unit))); draw(); };
    sh.querySelector("#plus").onclick = () => { q.value = r1((parseFloat(q.value) || 0) + step(unit)); draw(); };
    sh.querySelectorAll("#slots").forEach(el => el.onclick = e => {
      const b = e.target.closest("[data-slot]"); if (!b) return;
      cur = b.dataset.slot; el.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); draw();
    });
    sh.querySelector("#ok").onclick = () => {
      const g = grams(), qv = parseFloat(q.value) || 0;
      if (!(g > 0)) return;
      if (onDone) { onDone({qty: qv, unit, grams: g}); closeSheetTo(); return; }
      if (entryId) {
        const e = S.entries.find(x => x.id === entryId);
        Object.assign(e, {qty: r1(qv), unit, grams: r1(g), meal: cur}, roundM(calc(e.per, g)));
        save(); render(); closeSheet(); toast("Saved"); return;
      }
      if (food.src && !food.mine && !S.foods.some(f => f.name === food.name))
        S.foods.push({name: food.name, kcal: food.kcal, p: food.p, c: food.c, f: food.f, u: food.u || {}});
      closeSheet(); addEntries([makeEntry(food, g, qv, unit, cur)]);
    };
    const del = sh.querySelector("#del"); if (del) del.onclick = () => delEntry(entryId);
  });
  // returning to the log sheet after editing a parsed line is not possible (single sheet); keep it simple
  function closeSheetTo() { closeSheet(); }
}
function openEdit(id) {
  const e = S.entries.find(x => x.id === id); if (!e) return;
  openPortion(Object.assign({name: e.name, u: e.u}, e.per), e.meal, e, null, id);
}

// ---------- Review sheet (photo / Claude results) ----------
function openReview(items, meal, title, thumb) {
  let cur = meal || mealForNow();
  sheet(`<div class="sh"><h2>${esc(title)}</h2><button class="x" data-close>✕</button></div>
    ${thumb ? `<img class="thumb" src="${thumb}" alt="">` : ""}
    <div class="seg" id="slots">${SLOTS.map(s => `<button data-slot="${s}" class="${s === cur ? "on" : ""}">${s}</button>`).join("")}</div>
    <p class="small muted" style="margin:0 4px 8px">Check the amounts. Tap a line to adjust it.</p>
    <div id="items"></div>
    <label class="fr" style="background:var(--card);border-radius:14px;margin-bottom:12px"><span style="flex:1">Also save as a meal</span><input type="checkbox" class="switch" id="sv"></label>
    <div class="cta"><button class="btn go" id="add"></button></div>`, sh => {
    const draw = () => {
      sh.querySelector("#items").innerHTML = `<div class="list">${items.map((p, i) => {
        const m = calc(p.food, p.grams);
        return `<div class="li"><button class="n" data-i="${i}" style="text-align:left"><b>${esc(p.food.name)}</b><span>${esc(portionLabel(p))}${p.unit !== "g" ? " · " + r0(p.grams) + " g" : ""} · P ${r0(m.p)} C ${r0(m.c)} F ${r0(m.f)}</span></button>
          <span class="kc num">${fmt(m.kcal)}</span><button class="x" data-rm="${i}" aria-label="Remove">✕</button></div>`;
      }).join("") || `<div class="li muted">Nothing left.</div>`}</div>`;
      const k = items.reduce((s, p) => s + calc(p.food, p.grams).kcal, 0);
      sh.querySelector("#add").textContent = `Add to ${cur.toLowerCase()} · ${fmt(k)} kcal`;
      sh.querySelector("#add").disabled = !items.length;
    };
    draw();
    sh.querySelector("#slots").onclick = e => {
      const b = e.target.closest("[data-slot]"); if (!b) return;
      cur = b.dataset.slot; sh.querySelectorAll("#slots button").forEach(x => x.classList.toggle("on", x === b)); draw();
    };
    sh.querySelector("#items").onclick = e => {
      const rm = e.target.closest("[data-rm]"), it = e.target.closest("[data-i]");
      if (rm) { items.splice(+rm.dataset.rm, 1); draw(); }
      if (it) {
        const p = items[+it.dataset.i];
        openPortion(p.food, cur, p, np => { Object.assign(p, np); openReview(items, cur, title, thumb); });
      }
    };
    sh.querySelector("#add").onclick = () => {
      const out = items.map(p => makeEntry(p.food, p.grams, p.qty, p.unit, cur));
      for (const p of items) if (!S.foods.some(f => f.name === p.food.name))
        S.foods.push({name: p.food.name, kcal: p.food.kcal, p: p.food.p, c: p.food.c, f: p.food.f, u: p.food.u || {}});
      const saveIt = sh.querySelector("#sv").checked;
      closeSheet(); addEntries(out);
      if (saveIt) saveMealPrompt(out, cur);
    };
  });
}

// ---------- Photo & text through Claude ----------
async function photoFlow(meal) {
  const inp = $("#photoInput");
  inp.value = "";
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    let img;
    try { img = await shrinkImage(f); } catch (e) { toast("Couldn't read that photo."); return; }
    const ok = await confirmTokens("Photo logging", img.tokens + 750,
      `<img class="thumb" src="${img.url}" alt=""><input id="note" class="field wide" placeholder="Optional note, like “half eaten”" style="margin-bottom:12px">`);
    if (!ok) return;
    busy("Looking at your photo…");
    try {
      const content = [{type: "image", source: {type: "base64", media_type: "image/jpeg", data: img.data}},
        {type: "text", text: "What food is in this photo and how much?" + (ok.note ? " Note: " + ok.note : "")}];
      const items = await callClaude(content);
      closeModal();
      if (!items.length) { toast("Claude didn't find food in that photo."); return; }
      openReview(items, meal, "From your photo", img.url);
    } catch (e) { closeModal(); toast(e.message); }
  };
  inp.click();
}
async function askClaudeText(text, meal) {
  const ok = await confirmTokens("Estimating “" + text.slice(0, 40) + "”", 700 + Math.ceil(text.length / 3));
  if (!ok) return;
  busy("Asking Claude…");
  try {
    const items = await callClaude([{type: "text", text}]);
    closeModal();
    if (!items.length) { toast("No food found in that."); return; }
    openReview(items, meal, "Claude's estimate");
  } catch (e) { closeModal(); toast(e.message); }
}
function busy(msg) { modal(`<div style="display:flex;gap:12px;align-items:center"><span class="spin"></span><b>${esc(msg)}</b></div>`); }

// ---------- Barcode ----------
let qrLib = null;
function loadQr() {
  if (qrLib) return qrLib;
  qrLib = new Promise((ok, no) => {
    const s = document.createElement("script"); s.src = "vendor/html5-qrcode.min.js";
    s.onload = () => ok(window.__Html5QrcodeLibrary__); s.onerror = () => { qrLib = null; no(new Error("Scanner failed to load")); };
    document.head.appendChild(s);
  });
  return qrLib;
}
function openScan(meal) {
  let scanner = null, done = false;
  sheet(`<div class="sh"><h2>Scan barcode</h2><button class="x" data-close>✕</button></div>
    <div id="reader"></div>
    <p class="small muted" id="scanMsg" style="text-align:center">Point the camera at the barcode.</p>
    <div class="fr" style="background:var(--card);border-radius:14px"><input id="code" class="field wide" inputmode="numeric" placeholder="Or type the number"><button class="btn sm go" id="look">Look up</button></div>`, async sh => {
    const msg = sh.querySelector("#scanMsg");
    const lookup = async code => {
      if (done) return; done = true;
      if (scanner) { try { await scanner.stop(); } catch (e) {} scanner = null; }
      msg.innerHTML = `<span class="spin"></span> Looking up ${esc(code)}…`;
      try {
        const food = await offLookup(code);
        if (!food) { msg.textContent = "Not found in Open Food Facts. Try searching by name."; done = false; return; }
        openPortion(food, meal || (viewDay === today() ? mealForNow() : "Snack"));
      } catch (e) { msg.textContent = "Couldn't look that up. Check your connection."; done = false; }
    };
    sh.querySelector("#look").onclick = () => { const c = sh.querySelector("#code").value.replace(/\D/g, ""); if (c.length >= 6) lookup(c); };
    try {
      const L = await loadQr();
      if (!document.getElementById("reader")) return;
      const F = L.Html5QrcodeSupportedFormats;
      scanner = new L.Html5Qrcode("reader", {formatsToSupport: [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E], verbose: false,
        experimentalFeatures: {useBarCodeDetectorIfSupported: true}});
      await scanner.start({facingMode: "environment"}, {fps: 10, qrbox: (w, h) => ({width: Math.min(w * 0.85, 320), height: Math.min(h * 0.5, 160)})},
        code => lookup(code), () => {});
    } catch (e) {
      scanner = null; msg.textContent = "Camera not available. Type the number below.";
    }
    sheetCleanup = () => { if (scanner) { try { scanner.stop().catch(() => {}); } catch (e) {} scanner = null; } };
  });
}

// ---------- Custom food ----------
function openCustom(meal, name = "") {
  sheet(`<div class="sh"><h2>Custom food</h2><button class="x" data-close>✕</button></div>
    <p class="small muted" style="margin:0 4px 10px">Enter it from the label, for one serving. It's saved to your foods.</p>
    <div class="form">
      <div class="fr"><input id="cn" class="field wide" placeholder="Name" value="${esc(name)}"></div>
      <div class="fr"><label>Calories</label><input id="ck" class="field" inputmode="decimal" placeholder="kcal"></div>
      <div class="fr"><label>Protein</label><input id="cp" class="field" inputmode="decimal" placeholder="g"></div>
      <div class="fr"><label>Carbs</label><input id="cc" class="field" inputmode="decimal" placeholder="g"></div>
      <div class="fr"><label>Fat</label><input id="cf" class="field" inputmode="decimal" placeholder="g"></div>
      <div class="fr"><label>Serving size<small>Optional, in grams</small></label><input id="cg" class="field" inputmode="decimal" placeholder="g"></div>
    </div>
    <div class="cta"><button class="btn go" id="ok">Add to ${esc((meal || mealForNow()).toLowerCase())}</button></div>`, sh => {
    sh.querySelector("#ok").onclick = () => {
      const v = id => parseFloat(sh.querySelector(id).value) || 0;
      const n = sh.querySelector("#cn").value.trim(); if (!n || !v("#ck")) { toast("Add a name and calories"); return; }
      const g = v("#cg") || 100, k = 100 / g;
      const food = {name: n, kcal: v("#ck") * k, p: v("#cp") * k, c: v("#cc") * k, f: v("#cf") * k, u: {serving: g}};
      S.foods = S.foods.filter(f => f.name.toLowerCase() !== n.toLowerCase()); S.foods.push(food);
      closeSheet(); addEntries([makeEntry(food, g, 1, "serving", meal || mealForNow())]);
    };
  });
}

// ---------- Meals sheet ----------
function suggestions() {
  const counts = {}, ex = {};
  for (let i = 1; i <= 30; i++) {
    const d = addDays(today(), -i);
    for (const m of SLOTS) {
      const l = S.entries.filter(e => e.date === d && e.meal === m);
      if (l.length < 2) continue;
      const sig = signature(l); counts[sig] = (counts[sig] || 0) + 1; ex[sig] = ex[sig] || {items: l, slot: m};
    }
  }
  const saved = new Set(S.meals.map(m => signature(m.items)));
  return Object.keys(counts).filter(s => counts[s] >= 2 && !saved.has(s)).sort((a, b) => counts[b] - counts[a]).slice(0, 5).map(s => Object.assign({n: counts[s]}, ex[s]));
}
function openMeals() {
  const cur = viewDay === today() ? mealForNow() : "Snack";
  const sug = suggestions();
  sheet(`<div class="sh"><h2>Saved meals</h2><button class="x" data-close>✕</button></div>
    ${S.meals.length ? `<div class="list">${S.meals.map((m, i) => `<div class="li"><button class="n" data-ed="${i}" style="text-align:left"><b>★ ${esc(m.name)}</b>
      <span>${esc(mealName(m.items))} · ${fmt(totals(m.items).kcal)} kcal</span></button><button class="plus" data-lg="${i}" aria-label="Log ${esc(m.name)}">+</button></div>`).join("")}</div>
      <p class="tiny faint" style="margin:-4px 4px 10px">+ logs to ${cur.toLowerCase()}. Tap a name to rename or delete.</p>`
      : `<div class="card"><b>No saved meals yet.</b><p class="small muted" style="margin:4px 0 0">On Today, tap ••• next to a meal and choose “Save as a meal”. Then it's one tap, or type its name in Log.</p></div>`}
    ${sug.length ? `<div class="sec">Suggested · you eat these a lot</div><div class="list">${sug.map((s, i) => `<div class="li"><div class="n"><b>${esc(mealName(s.items))}</b>
      <span>${s.slot} · ${s.n} times this month · ${fmt(totals(s.items).kcal)} kcal</span></div><button class="btn sm" data-sg="${i}">Save</button></div>`).join("")}</div>` : ""}`, sh => {
    sh.onclick = e => {
      e.stopPropagation();
      const lg = e.target.closest("[data-lg]"), ed = e.target.closest("[data-ed]"), sg = e.target.closest("[data-sg]");
      if (lg) { const m = S.meals[+lg.dataset.lg]; closeSheet(); addEntries(cloneItems(m.items, cur), `Logged ${m.name} · ${fmt(totals(m.items).kcal)} kcal`); }
      if (sg) { const s = sug[+sg.dataset.sg]; saveMealPrompt(s.items, s.slot); }
      if (ed) {
        const i = +ed.dataset.ed, m = S.meals[i];
        modal(`<h3>★ ${esc(m.name)}</h3><input id="mn" class="field wide" value="${esc(m.name)}" style="margin-bottom:10px">
          <div class="seg" id="ms">${["Any", "Breakfast", "Lunch", "Dinner", "Snack"].map(s => `<button data-s="${s}" class="${(m.slot || "Any") === s ? "on" : ""}">${s === "Breakfast" ? "Bkfst" : s}</button>`).join("")}</div>
          <div class="btns"><button class="btn danger" data-del>Delete</button><button class="btn go" data-ok>Save</button></div>`, md => {
          let slot = m.slot || "Any";
          md.querySelector("#ms").onclick = e => { const b = e.target.closest("[data-s]"); if (!b) return; slot = b.dataset.s; md.querySelectorAll("#ms button").forEach(x => x.classList.toggle("on", x === b)); };
          md.querySelector("[data-del]").onclick = () => { S.meals.splice(i, 1); save(); closeModal(); openMeals(); };
          md.querySelector("[data-ok]").onclick = () => { m.name = md.querySelector("#mn").value.trim() || m.name; m.slot = slot === "Any" ? null : slot; save(); closeModal(); openMeals(); };
        });
      }
    };
  });
}

// ---------- Check-in screen (opened from a notification) ----------
function openCheckin(key) {
  const meal = CHECKIN[key] || mealForNow();
  viewDay = today(); render();
  const el = document.createElement("div"); el.className = "ci";
  const draw = () => {
    const logged = dayEntries(today()).filter(e => e.meal === meal), us = usual(meal), c = S.checks[today()] || {};
    el.innerHTML = `<div class="when">${esc(ampm(S.settings.times[meal] || nowTime()))} check-in</div>
      <h1>${logged.length ? esc(meal) + " is logged ✓" : "Did you eat " + esc(meal.toLowerCase()) + "?"}</h1>
      <div class="stack">
      ${logged.length ? `<div class="card" style="margin:0"><b>${esc(mealName(logged))}</b><div class="small muted">${fmt(totals(logged).kcal)} kcal</div></div>`
        : (us ? `<button class="btn go" data-ci="usual">Log my usual · ${fmt(totals(us.items).kcal)} kcal<br></button><div class="small muted" style="text-align:center;margin-top:-4px">${esc(us.name)}</div>` : "")
        + `<button class="btn ${us ? "" : "go"}" data-ci="other">${us ? "Something else" : "Log " + esc(meal.toLowerCase())}</button>
           <button class="btn" data-ci="photo" style="color:var(--ai)">◉ Snap a photo ✦</button>`}
      ${S.settings.checklist.length ? `<div class="sec" style="margin-top:14px">Today</div>` + S.settings.checklist.map(x =>
        `<div class="tick"><span>${esc(x)}</span><button class="chip ${c[x] ? "done" : "todo"}" data-tk="${esc(x)}">${c[x] ? "✓ Took it" : "Took it"}</button></div>`).join("") : ""}
      <button class="btn" data-ci="done" style="margin-top:12px">${logged.length ? "Done" : "Skip for now"}</button></div>`;
  };
  draw();
  el.onclick = e => {
    e.stopPropagation();
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.tk) { const c = S.checks[today()] = S.checks[today()] || {}; c[b.dataset.tk] = !c[b.dataset.tk]; save(); render(); draw(); return; }
    const a = b.dataset.ci;
    if (a === "usual") { logUsual(meal); draw(); }
    if (a === "other") { el.remove(); openLog(meal); }
    if (a === "photo") { el.remove(); photoFlow(meal); }
    if (a === "done") el.remove();
  };
  document.body.appendChild(el);
}

// ---------- Settings ----------
function timeOptions(sel) {
  let o = "";
  for (let m = 5 * 60; m <= 23 * 60 + 30; m += 30) {
    const v = pad(Math.floor(m / 60)) + ":" + pad(m % 60);
    o += `<option value="${v}" ${v === sel ? "selected" : ""}>${ampm(v)}</option>`;
  }
  return o;
}
function openSettings(advanced) {
  const st = S.settings, g = st.goals, t = tokenStats();
  const perm = "Notification" in window ? Notification.permission : "unsupported";
  sheet(`<div class="sh"><h2>Settings</h2><button class="x" data-close>✕</button></div>
    <div class="sec">Check-ins</div>
    <div class="form">
      ${["Breakfast", "Lunch", "Dinner"].map(m => `<div class="fr"><label>${m}</label><select class="field" data-time="${m}">${timeOptions(st.times[m])}</select></div>`).join("")}
      <div class="fr"><label>Notifications<small id="nstat">${perm === "granted" && S.vapid ? "On for this phone" : perm === "denied" ? "Blocked. Allow them in iPhone Settings → Notifications." : perm === "unsupported" ? "Open from your Home Screen to turn these on" : "Off"}</small></label>
        <button class="btn sm go" id="notif">${perm === "granted" && S.vapid ? "Setup code" : "Turn on"}</button></div>
      <div class="fr"><label>Send a test<small>Shows a check-in on this phone now</small></label><button class="btn sm" id="test">Test</button></div>
    </div>
    <div id="setup"></div>
    <div class="sec">Daily checklist</div>
    <div class="form"><div class="fr"><input id="cl" class="field wide" value="${esc(st.checklist.join(", "))}" placeholder="Medication, Creatine"></div></div>
    <p class="tiny faint" style="margin:-6px 4px 10px">Separate with commas. These show on Today and in each check-in until you tick them.</p>
    <div class="sec">Daily goals</div>
    <div class="form">
      <div class="fr"><label>Calories</label><input class="field num" data-g="kcal" inputmode="numeric" value="${g.kcal}"></div>
      <div class="fr"><label>Protein (g)</label><input class="field num" data-g="p" inputmode="numeric" value="${g.p}"></div>
      <div class="fr"><label>Carbs (g)</label><input class="field num" data-g="c" inputmode="numeric" value="${g.c}"></div>
      <div class="fr"><label>Fat (g)</label><input class="field num" data-g="f" inputmode="numeric" value="${g.f}"></div>
      <div class="fr"><span id="gchk" class="small"></span></div>
    </div>
    <div class="form"><div class="fr"><label>Use ounces<small>Default unit for weighed food</small></label><input type="checkbox" class="switch" id="oz" ${st.oz ? "checked" : ""}></div></div>
    <details ${advanced ? "open" : ""} style="margin-bottom:12px"><summary class="sec" style="cursor:pointer">Advanced</summary>
      <div class="form">
        <div class="fr"><label>Anthropic API key<small>For photos and ✦ Ask only. Stays on this phone.</small></label></div>
        <div class="fr"><input id="ak" class="field wide" type="password" autocomplete="off" placeholder="sk-ant-…" value="${esc(st.apiKey)}"></div>
        <div class="fr"><label>Claude model</label><select id="model" class="field">${Object.keys(PRICES).map(m => `<option ${m === st.model ? "selected" : ""}>${m}</option>`).join("")}</select></div>
        <div class="fr"><label>Tokens this month<small>${t.calls} calls · ${fmt(t.in)} in · ${fmt(t.out)} out</small></label><b class="num">${money(costOf(t.in, t.out))}</b></div>
        <div class="fr"><label>USDA key<small>Free at api.data.gov. DEMO_KEY allows about 30 searches an hour.</small></label></div>
        <div class="fr"><input id="uk" class="field wide" autocomplete="off" value="${esc(st.usdaKey)}"></div>
      </div>
      <div class="form">
        <div class="fr"><label>Backup<small>Your log lives only on this phone</small></label><button class="btn sm" id="exp">Export</button><button class="btn sm" id="imp">Import</button></div>
      </div>
    </details>`, sh => {
    const goalCheck = () => {
      const s = 4 * g.p + 4 * g.c + 9 * g.f, d = s - g.kcal;
      sh.querySelector("#gchk").innerHTML = Math.abs(d) <= g.kcal * 0.05 ? `<span class="ok">✓ Macros add up to ${fmt(s)} kcal</span>`
        : `<span class="bad">Macros add up to ${fmt(s)} kcal, ${fmt(Math.abs(d))} ${d > 0 ? "over" : "under"} your calorie goal</span>`;
    };
    goalCheck();
    sh.querySelectorAll("[data-time]").forEach(s => s.onchange = () => {
      st.times[s.dataset.time] = s.value; save();
      if (S.vapid) toast("Times changed. Update the PUSH_CONFIG secret with the new setup code.");
    });
    sh.querySelectorAll("[data-g]").forEach(i => i.oninput = () => { const v = parseFloat(i.value); if (v > 0) { g[i.dataset.g] = v; save(); render(); goalCheck(); } });
    sh.querySelector("#cl").onchange = e => { st.checklist = e.target.value.split(",").map(x => x.trim()).filter(Boolean); save(); render(); };
    sh.querySelector("#oz").onchange = e => { st.oz = e.target.checked; save(); };
    sh.querySelector("#ak").onchange = e => { st.apiKey = e.target.value.trim(); save(); };
    sh.querySelector("#uk").onchange = e => { st.usdaKey = e.target.value.trim() || "DEMO_KEY"; save(); };
    sh.querySelector("#model").onchange = e => { st.model = e.target.value; save(); };
    sh.querySelector("#notif").onclick = () => enablePush(sh);
    sh.querySelector("#test").onclick = async () => {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (!reg || Notification.permission !== "granted") { toast("Turn on notifications first"); return; }
      const meal = mealForNow() === "Snack" ? "Dinner" : mealForNow();
      reg.showNotification(meal + " check-in", {body: notifBody(meal), tag: "checkin", icon: "icons/icon-192.png", data: {meal: meal.toLowerCase()}});
    };
    sh.querySelector("#exp").onclick = () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(Object.assign({}, S, {settings: Object.assign({}, S.settings, {apiKey: ""})}), null, 1)], {type: "application/json"}));
      a.download = "calories-backup-" + today() + ".json"; a.click();
    };
    sh.querySelector("#imp").onclick = () => {
      const inp = $("#importInput"); inp.value = "";
      inp.onchange = async () => {
        try {
          const d = JSON.parse(await inp.files[0].text());
          if (!Array.isArray(d.entries)) throw 0;
          const key = S.settings.apiKey;
          localStorage.setItem(KEY, JSON.stringify(d)); S = load(); if (!S.settings.apiKey) S.settings.apiKey = key;
          save(); closeSheet(); render(); toast(`Imported ${d.entries.length} entries`);
        } catch (e) { toast("That file isn't a Calories backup"); }
      };
      inp.click();
    };
  });
}

// ---------- Push notifications ----------
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), c => c.charCodeAt(0));
async function enablePush(sh) {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    toast("Add this app to your Home Screen first, then open it from there."); return;
  }
  const perm = await Notification.requestPermission();
  if (perm !== "granted") { toast("Notifications are off. Allow them in iPhone Settings → Notifications → Calories."); return; }
  try {
    if (!S.vapid) {
      const kp = await crypto.subtle.generateKey({name: "ECDSA", namedCurve: "P-256"}, true, ["sign", "verify"]);
      const pub = await crypto.subtle.exportKey("raw", kp.publicKey), jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
      S.vapid = {publicKey: b64u(pub), privateKey: jwk.d};
    }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (sub) {
      const k = sub.options?.applicationServerKey;
      if (k && b64u(k) !== S.vapid.publicKey) { await sub.unsubscribe(); sub = null; }
    }
    if (!sub) sub = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: unb64u(S.vapid.publicKey)});
    S.pushSub = sub.toJSON(); save();
    showSetup(sh);
  } catch (e) { toast("Couldn't turn on notifications: " + e.message); }
}
function pushConfig() {
  const t = S.settings.times;
  return JSON.stringify({subscription: S.pushSub, publicKey: S.vapid.publicKey, privateKey: S.vapid.privateKey,
    subject: location.origin + location.pathname.replace(/[^/]*$/, ""), tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    times: {breakfast: t.Breakfast, lunch: t.Lunch, dinner: t.Dinner}});
}
function showSetup(sh) {
  if (!S.pushSub || !S.vapid) return;
  const code = pushConfig();
  sh.querySelector("#setup").innerHTML = `<div class="card"><b>Last step: give GitHub this setup code</b>
    <ol class="small" style="padding-left:18px;margin:8px 0">
      <li>Tap <b>Copy</b>.</li>
      <li>On GitHub, open your <b>calorie-counter</b> repo → Settings → Secrets and variables → Actions.</li>
      <li>New repository secret. Name: <b>PUSH_CONFIG</b>. Paste. Save.</li></ol>
    <textarea class="code" readonly>${esc(code)}</textarea>
    <div class="btns" style="margin-top:8px"><button class="btn go" id="copy">Copy setup code</button></div>
    <p class="tiny faint" style="margin:8px 0 0">Change a check-in time later? Copy this again and update the secret.</p></div>`;
  sh.querySelector("#copy").onclick = async () => {
    try { await navigator.clipboard.writeText(code); toast("Copied"); }
    catch (e) { const ta = sh.querySelector(".code"); ta.focus(); ta.select(); toast("Select all and copy"); }
  };
  sh.querySelector("#nstat").textContent = "On for this phone";
}
function notifBody(meal) {
  const logged = dayEntries(today()).some(e => e.meal === meal), us = usual(meal), pend = pendingChecks();
  let b = logged ? meal + " is logged." : us ? `Usual: ${us.name} · ${fmt(totals(us.items).kcal)} kcal. Tap to log it.` : `Tap to log ${meal.toLowerCase()}.`;
  if (pend.length) b += " Taken " + pend.join(" and ").toLowerCase() + " yet?";
  return b;
}

// Summary the service worker reads to word each notification
function idb() {
  return new Promise((ok, no) => {
    const r = indexedDB.open("cc", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
async function syncSummary() {
  try {
    const sum = {date: today(), logged: {}, usual: {}, pending: pendingChecks(), list: S.settings.checklist};
    for (const m of ["Breakfast", "Lunch", "Dinner"]) {
      sum.logged[m] = dayEntries(today()).some(e => e.meal === m);
      const u = usual(m); if (u) sum.usual[m] = {name: u.name, kcal: r0(totals(u.items).kcal)};
    }
    const db = await idb();
    db.transaction("kv", "readwrite").objectStore("kv").put(sum, "summary");
  } catch (e) {}
}

// ---------- boot ----------
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
  navigator.serviceWorker.addEventListener("message", e => { if (e.data?.checkin) openCheckin(e.data.checkin); });
}
render(); syncSummary();
const params = new URLSearchParams(location.search);
if (params.get("checkin")) { const c = params.get("checkin"); history.replaceState(null, "", location.pathname); openCheckin(c); }
document.addEventListener("visibilitychange", () => { if (!document.hidden && $("#sheet").hidden) { render(); syncSummary(); } });
