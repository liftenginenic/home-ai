// Home dashboard widget for iPhone (runs in the free "Scriptable" app).
//
// WHAT IT SHOWS: a short version of the dashboard's Overview page:
//   date, weather, gaming PC on/off, bin day, heads-up banners (MOT, service, backups)
//   the next events from the three calendars (Nico, Caity, Shared) and your KitchenOwl to-dos,
//   in the dashboard's own dark themes (pick one in SETTINGS: THEME_NAME).
// WHERE THE DATA COMES FROM: the same places the dashboard uses, over Tailscale only:
//   http://maschine/cal/*.ics          calendars (nginx /cal proxy)
//   http://maschine/lube/api/...       LubeLogger reminders (nginx /lube proxy)
//   http://maschine/ko/api/...         KitchenOwl to-do list (nginx /ko proxy)
//   http://maschine/backup-status.json backups (once the home server writes it)
//   https://maschine.tail5e5cca.ts.net/power/status  gaming PC (power helper)
//   api.open-meteo.com                 weather (public, no key)
// KEYS: the PC power key, the LubeLogger login and a Kitchen sign-in are typed in once, when you run this
//   script inside the Scriptable app. They are saved in the iPhone Keychain, never in this file
//   (for Kitchen only a long-lived token is kept, not the password).
//   To change them, run the script in the app and pick "Change keys".
// OFFLINE: when the dashboard can't be reached (PC off, Tailscale off), the widget shows the
//   last good data in grey, with "Offline" and how old it is.
//
// HOW TO EDIT (for a person or a local AI): change the SETTINGS block first. Each part below has
// its own commented block. Keep a copy of the last working version before you change anything.

// ========================= SETTINGS =========================
const DASHBOARD = "http://maschine";                       // when the dashboard moves to the mini PC, change this
const PC_STATUS = "https://maschine.tail5e5cca.ts.net/power/status";
const LAT = 52.608, LON = 1.729;                            // Great Yarmouth (weather)
const CALENDARS = [                                         // same names, files and colours as the dashboard
  { name: "Nico",   file: "/cal/nico.ics",   color: "#60a5fa" },
  { name: "Caity",  file: "/cal/caity.ics",  color: "#f472b6" },
  { name: "Shared", file: "/cal/shared.ics", color: "#facc15" },
];
const BINS = { day: 2, list: ["Black bin", "Green bin"], from: "2026-12-22", first: "Black bin" };  // Tuesday, alternating
const ALERT_DAYS = 7;                                       // banners for things due within this many days
const GARAGE_EARLY = [{ match: /\bMOT\b/i, days: 30 }, { match: /servic/i, days: 60 }];  // like the dashboard
const DAYS_AHEAD = 14;                                      // how far ahead to look for events
const REFRESH_MINUTES = 15;                                 // iOS decides the real timing; this is a hint
const TALL_HEIGHT = 610;                                    // usable height of the tall widget in points (measured on Nico's iPhone); lower it if the bottom gets cut off
const TODO_LIST_NAME = "To-do";                             // the KitchenOwl list that holds your to-dos (same as the dashboard)
const SHOW = { weather: true, pc: true, bins: true, alerts: true, events: true, todo: true, scene: true };  // switch parts off here
const THEME_NAME = "smoke";                                  // glow, wine, aurora, smoke, dusk or liftengine (the dashboard's themes)
// Colours copied from the dashboard's themes. glowA/glowB are the two soft lights in the background
// (colour, opacity, where: x and y from 0 to 1). glass = the see-through cards, edge = their thin border.
const THEMES = {
  glow:   { base: "#0a0910", glowA: ["#ec4899", 0.42, 0.85, 0.08], glowB: ["#8b5cf6", 0.33, 0.2, 1], text: "#f5f0f7", muted: "#b8adbf", faint: "#8a7f92", accent: "#f9a8d4", glass: ["#ffffff", 0.06], edge: ["#ffffff", 0.12] },
  wine:   { base: "#12070b", glowA: ["#9f1239", 0.55, 0.85, 0.05], glowB: ["#581c87", 0.4, 0.1, 1],  text: "#f8ecee", muted: "#c9aab1", faint: "#94767d", accent: "#fda4af", glass: ["#ffe6eb", 0.06], edge: ["#ffd2dc", 0.13] },
  aurora: { base: "#060b12", glowA: ["#14b8a6", 0.35, 0.75, 0],    glowB: ["#4f46e5", 0.4, 0.2, 1],   text: "#eaf6f5", muted: "#a5bcbd", faint: "#72898a", accent: "#5eead4", glass: ["#dcfffa", 0.05], edge: ["#c8f0eb", 0.13] },
  smoke:  { base: "#0b0b0c", glowA: ["#ffffff", 0.12, 0.8, 0.05],  glowB: ["#ffffff", 0.07, 0.15, 1],  text: "#f2f2f3", muted: "#acacb2", faint: "#7c7c83", accent: "#ececef", glass: ["#ffffff", 0.05], edge: ["#ffffff", 0.11] },
  dusk:   { base: "#0d0a14", glowA: ["#6d28d9", 0.42, 0.2, 0],     glowB: ["#fb923c", 0.42, 0.7, 1.05], text: "#f7efe9", muted: "#c2b1aa", faint: "#8f7f79", accent: "#fdba74", glass: ["#fff0e6", 0.06], edge: ["#ffe6d7", 0.13] },
  liftengine: { base: "#141414", glowA: null, glowB: null,                                          text: "#F4EFE6", muted: "#C9C1B4", faint: "#9a9388", accent: "#E5482F", glass: ["#1b1b1b", 1], edge: ["#F4EFE6", 0.25] },
};
const STATUS = { warn: "#fb923c", good: "#4ade80", bad: "#fb7185" };  // the same in every theme
// ============================================================

const KEY_PC = "homeWidget.pcKey", KEY_LUBE = "homeWidget.lubeLogin", KEY_KO = "homeWidget.kitchenToken", KEY_GYM = "homeWidget.gymToken";
const T = THEMES[THEME_NAME] || THEMES.glow;
const fm = FileManager.local();
const CACHE = fm.joinPath(fm.documentsDirectory(), "home-widget-cache.json");
const DAY = 864e5;
const col = (hex, a = 1) => new Color(hex, a);
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const daysTo = (d) => Math.round((new Date(d).setHours(0, 0, 0, 0) - startOfToday()) / DAY);
const hhmm = (d) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const whenText = (n) => n < -1 ? `${-n} days late` : n === -1 ? "1 day late" : n === 0 ? "today" : n === 1 ? "tomorrow"
  : n < 14 ? `in ${n} days` : n < 60 ? `in ${Math.round(n / 7)} weeks` : `in ${Math.round(n / 30.4)} months`;
const dayLabel = (d) => { const n = daysTo(d); return n === 0 ? "Today" : n === 1 ? "Tomorrow" : d.toLocaleDateString("en-GB", { weekday: "short" }); };

// ---------- Keys (iPhone Keychain) ----------
async function askKeys() {
  const a = new Alert();
  a.title = "Home widget keys";
  a.message = "Saved in this iPhone's Keychain only. Leave a box empty to skip that part. Kitchen: your password is only used once to get a token and is not saved.";
  a.addSecureTextField("Gaming PC power key", Keychain.contains(KEY_PC) ? Keychain.get(KEY_PC) : "");
  a.addSecureTextField("LubeLogger username:password", Keychain.contains(KEY_LUBE) ? Keychain.get(KEY_LUBE) : "");
  a.addSecureTextField("openGym token (same as the dashboard's)", Keychain.contains(KEY_GYM) ? Keychain.get(KEY_GYM) : "");
  a.addTextField(key(KEY_KO) ? "Kitchen: connected (type to sign in again)" : "Kitchen (KitchenOwl) username", "");
  a.addSecureTextField("Kitchen password", "");
  a.addAction("Save"); a.addCancelAction("Cancel");
  if (await a.presentAlert() === -1) return;
  const save = (k, v) => v.trim() ? Keychain.set(k, v.trim()) : (Keychain.contains(k) && Keychain.remove(k));
  save(KEY_PC, a.textFieldValue(0)); save(KEY_LUBE, a.textFieldValue(1)); save(KEY_GYM, a.textFieldValue(2));
  const user = a.textFieldValue(3).trim(), pass = a.textFieldValue(4);
  if (user && pass) {
    try { Keychain.set(KEY_KO, await kitchenLogin(user, pass)); }
    catch (e) { const x = new Alert(); x.title = "Kitchen"; x.message = e.message; x.addAction("OK"); await x.presentAlert(); }
  }
}
// Same sign-in as the dashboard's "Connect Kitchen": a short token, swapped for a long-lived one.
async function kitchenLogin(user, pass) {
  const post = async (path, body, token) => {
    const r = new Request(DASHBOARD + "/ko/api" + path); r.method = "POST"; r.timeoutInterval = 10;
    r.headers = { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) };
    r.body = JSON.stringify(body);
    const text = await r.loadString(), code = r.response?.statusCode;
    if (code === 401 || code === 400) throw new Error("Wrong username or password.");
    if (!code || code >= 300) throw new Error("Couldn't reach Kitchen. Is the dashboard running?");
    return JSON.parse(text);
  };
  const { access_token } = await post("/auth", { username: user, password: pass, device: "Home widget (iPhone)" });
  try { return (await post("/auth/llt", { device: "Home widget (iPhone)" }, access_token)).longlived_token; }
  catch { return access_token; }
}
const key = (k) => Keychain.contains(k) ? Keychain.get(k) : "";

// ---------- Fetch helper (8 second limit, throws on a bad status) ----------
async function get(url, headers = {}, as = "json") {
  const r = new Request(url); r.headers = headers; r.timeoutInterval = 8;
  const body = await r.loadString();
  const code = r.response?.statusCode;
  if (code && code >= 400) { const e = new Error("HTTP " + code); e.status = code; throw e; }
  return as === "json" ? JSON.parse(body) : body;  // an HTML page here (proxy missing) throws, which counts as "can't reach"
}

// ---------- Weather (Open-Meteo, public) ----------
function wInfo(c) {
  if (c === 0) return ["Clear", "sun.max.fill"]; if (c <= 2) return ["Partly cloudy", "cloud.sun.fill"]; if (c === 3) return ["Overcast", "cloud.fill"];
  if (c <= 48) return ["Foggy", "cloud.fog.fill"]; if (c <= 67 || (c >= 80 && c <= 82)) return ["Rain", "cloud.rain.fill"];
  if (c <= 77 || c === 85 || c === 86) return ["Snow", "cloud.snow.fill"]; return ["Storms", "cloud.bolt.rain.fill"];
}
async function loadWeather() {
  const j = await get(`https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&timezone=Europe%2FLondon`);
  const [cond, icon] = wInfo(j.current.weather_code);
  return { temp: Math.round(j.current.temperature_2m), cond, icon, hi: Math.round(j.daily.temperature_2m_max[0]), lo: Math.round(j.daily.temperature_2m_min[0]) };
}

// ---------- Gaming PC (power helper GET /status) ----------
async function loadPc() {
  if (!key(KEY_PC)) return null;
  try {
    const s = await get(PC_STATUS, { Authorization: "Bearer " + key(KEY_PC), "X-Requested-With": "HomeAI" });
    const disk = (s.disks || []).filter((d) => d.size).sort((a, b) => a.free / a.size - b.free / b.size)[0];  // the fullest drive
    return { on: true, temp: s.gpu?.temp, use: s.gpu?.use, ollama: !!s.ollama,
      model: s.models?.[0]?.name?.split("/").pop().replace(/-abliterated/i, "").replace(":", " "),
      disk: disk ? { name: disk.name, free: disk.free, low: disk.free / disk.size < 0.1 } : null };
  } catch (e) { return { on: false, why: e.status === 401 ? "Key refused" : "Off" }; }
}

// ---------- Bins (worked out here, like the dashboard) ----------
function nextBins() {
  const now = new Date(), d = startOfToday();
  if (now.getDay() === BINS.day && now.getHours() >= 12) d.setDate(d.getDate() + 1);  // after midday, look to next week
  while (d.getDay() !== BINS.day) d.setDate(d.getDate() + 1);
  const weeks = Math.round((d - new Date(BINS.from + "T00:00")) / (7 * DAY)), start = BINS.list.indexOf(BINS.first);
  const n = BINS.list.length;
  return { date: d, which: BINS.list[(((start + weeks) % n) + n) % n] };
}

// ---------- Garage banners (LubeLogger reminders) ----------
async function loadGarage() {  // every reminder, soonest first; "alert" marks the ones that become banners
  const login = key(KEY_LUBE); if (!login) return null;
  const h = { "culture-invariant": "1", Authorization: login.includes(":") ? "Basic " + Data.fromString(login).toBase64String() : undefined, "x-api-key": login.includes(":") ? undefined : login };
  Object.keys(h).forEach((k) => h[k] === undefined && delete h[k]);
  const pick = (o, k) => o?.[k] ?? o?.[k[0].toUpperCase() + k.slice(1)];
  const [vs, rs] = await Promise.all([get(DASHBOARD + "/lube/api/vehicles", h), get(DASHBOARD + "/lube/api/vehicle/reminders/all", h)]);
  const names = {};
  for (const v of vs) names[String(pick(v, "id"))] = [pick(v, "make"), pick(v, "model")].filter(Boolean).join(" ") || "car";
  const rank = { PastDue: 0, VeryUrgent: 1, Urgent: 2, NotUrgent: 3 };
  return rs.map((r) => {
    const what = pick(r, "description") || "Reminder", days = parseInt(pick(r, "dueDays"), 10), u = rank[String(pick(r, "urgency"))] ?? 3;
    const early = (GARAGE_EARLY.find((g) => g.match.test(what)) || { days: ALERT_DAYS }).days;
    return { alert: u <= 1 || (!isNaN(days) && days <= early), text: `${what}${names[String(pick(r, "vehicleId"))] ? " · " + names[String(pick(r, "vehicleId"))] : ""}`, when: u === 0 ? "overdue" : isNaN(days) ? "due soon" : "due " + whenText(days), icon: "wrench.and.screwdriver.fill", sort: isNaN(days) ? 0 : days };
  }).sort((a, b) => a.sort - b.sort);
}

// ---------- Backup banner (backup-status.json, once the home server writes it) ----------
async function loadBackup() {
  try {
    const b = await get(DASHBOARD + "/backup-status.json");
    if (!b?.last) return [];
    const at = new Date(b.last).getTime(), late = Date.now() - at > (b.everyHours || 24) * 1.5 * 36e5;
    if (b.ok !== false && !late) return [{ ok: true, text: "Backups up to date", when: "", icon: "externaldrive.fill", sort: 99 }];
    return [{ text: b.ok === false ? "Last backup failed" : "Backup overdue", when: "check backups", icon: "externaldrive.badge.exclamationmark", sort: -1 }];
  } catch { return []; }  // not set up yet
}

// ---------- Calendars (.ics files through the dashboard's /cal proxy) ----------
// A small iCal reader: plain events, all-day events, and simple repeats (daily, weekly incl. BYDAY,
// monthly on the same date, yearly), with EXDATE and moved single occurrences (RECURRENCE-ID).
function icsDate(v, params) {
  if (/VALUE=DATE(;|$)/.test(params) || /^\d{8}$/.test(v)) return { d: new Date(+v.slice(0, 4), +v.slice(4, 6) - 1, +v.slice(6, 8)), allDay: true };
  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)/); if (!m) return null;
  const p = m.slice(1, 7).map(Number);
  const d = m[7] ? new Date(Date.UTC(p[0], p[1] - 1, p[2], p[3], p[4], p[5])) : new Date(p[0], p[1] - 1, p[2], p[3], p[4], p[5]);  // TZID times are read as phone time (UK)
  return { d, allDay: false };
}
function parseIcs(text, cal, from, to) {
  const lines = text.replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "").split(/\r?\n/);
  const evs = []; let cur = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") { cur = { exdates: [] }; continue; }
    if (line === "END:VEVENT") { if (cur) evs.push(cur); cur = null; continue; }
    if (!cur) continue;
    const i = line.indexOf(":"); if (i < 0) continue;
    const [name, ...ps] = line.slice(0, i).split(";"), params = ps.join(";"), val = line.slice(i + 1);
    if (name === "SUMMARY") cur.title = val.replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\n/gi, " ");
    else if (name === "DTSTART") cur.start = icsDate(val, params);
    else if (name === "DTEND") cur.end = icsDate(val, params);
    else if (name === "RRULE") cur.rrule = Object.fromEntries(val.split(";").map((x) => x.split("=")));
    else if (name === "EXDATE") val.split(",").forEach((x) => { const e = icsDate(x, params); if (e) cur.exdates.push(e.d.getTime()); });
    else if (name === "RECURRENCE-ID") cur.recId = icsDate(val, params);
    else if (name === "UID") cur.uid = val;
  }
  const moved = new Set(evs.filter((e) => e.recId).map((e) => e.uid + "|" + e.recId.d.getTime()));
  const out = [];
  for (const e of evs) {
    if (!e.start) continue;
    const len = (e.end ? e.end.d : e.start.d) - e.start.d;
    const add = (s) => {
      if (e.exdates.includes(s.getTime()) || (!e.recId && moved.has(e.uid + "|" + s.getTime()))) return;
      const en = new Date(s.getTime() + len);
      if (en > from && s < to) out.push({ title: e.title || "Untitled", start: s, end: en, allDay: e.start.allDay, cal });
    };
    if (!e.rrule || e.recId) { add(e.start.d); continue; }
    const r = e.rrule, step = +(r.INTERVAL || 1), max = r.COUNT ? +r.COUNT : 1e9;
    const until = r.UNTIL ? icsDate(r.UNTIL, "").d : null;
    const days = r.BYDAY ? r.BYDAY.split(",").map((x) => ["SU", "MO", "TU", "WE", "TH", "FR", "SA"].indexOf(x.slice(-2))) : null;
    let n = 0;
    for (let k = 0; k < 5000 && n < max; k++) {
      const base = new Date(e.start.d);
      if (r.FREQ === "DAILY") base.setDate(base.getDate() + k * step);
      else if (r.FREQ === "WEEKLY") base.setDate(base.getDate() + k * 7 * step);
      else if (r.FREQ === "MONTHLY") base.setMonth(base.getMonth() + k * step);
      else if (r.FREQ === "YEARLY") base.setFullYear(base.getFullYear() + k * step);
      else break;
      const list = r.FREQ === "WEEKLY" && days ? days.map((wd) => { const x = new Date(base); x.setDate(x.getDate() - x.getDay() + wd); return x; }).sort((a, b) => a - b) : [base];
      let past = false;
      for (const s of list) {
        if (s < e.start.d) continue;
        if ((until && s > until) || s >= to || n >= max) { past = true; break; }
        n++; add(s);
      }
      if (past) break;
    }
  }
  return out;
}
async function loadEvents() {
  const from = startOfToday(), to = new Date(from.getTime() + DAYS_AHEAD * DAY), now = new Date();
  const res = await Promise.allSettled(CALENDARS.map(async (c) => parseIcs(await get(DASHBOARD + c.file, {}, "text"), c, from, to)));
  if (res.every((r) => r.status === "rejected")) throw new Error("calendars offline");
  return res.flatMap((r) => r.status === "fulfilled" ? r.value : [])
    .filter((e) => e.allDay || e.end > now)                       // hide today's events that are over
    .sort((a, b) => a.start - b.start || b.allDay - a.allDay)
    .map((e) => ({ title: e.title, start: e.start.getTime(), allDay: e.allDay, color: e.cal.color }));
}

// ---------- Kitchen: to-dos (the list called TODO_LIST_NAME), shopping list and tonight's dinner ----------
async function loadKitchen() {
  if (!key(KEY_KO)) return null;
  const h = { Authorization: "Bearer " + key(KEY_KO) };
  const norm = (s) => String(s).toLowerCase().replace(/[\s\-_]/g, "");
  const households = await get(DASHBOARD + "/ko/api/household", h);
  const lists = await get(`${DASHBOARD}/ko/api/household/${households[0]?.id}/shoppinglist`, h);
  const list = lists.find((l) => norm(l.name) === norm(TODO_LIST_NAME)), shop = lists.find((l) => l !== list);
  let dinner = null;
  try {
    const today = new Date(), k = (d) => d.toISOString().slice(0, 10);
    const local = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    const meals = await get(`${DASHBOARD}/ko/api/household/${households[0]?.id}/planner`, h);
    dinner = meals.filter((m) => m.cooking_date && k(new Date(m.cooking_date)) === local).map((m) => m.recipe?.name || "Meal").join(", ") || null;
  } catch {}
  return { todo: list ? (list.items || []).map((it) => it.name) : [], shop: shop ? (shop.items || []).map((it) => it.name) : null, dinner };
}

// ---------- Gym this week (openGym, through the dashboard's /gym proxy) ----------
async function loadGym() {
  if (!key(KEY_GYM)) return null;
  const d = await get(DASHBOARD + "/gym/api/token/data", { Authorization: "Bearer " + key(KEY_GYM) });
  const ws = (d.state?.workouts || []).filter((x) => x?.d).sort((a, b) => a.d.localeCompare(b.d));
  const mon = startOfToday(); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
  const keys = [...Array(7)].map((_, i) => { const x = new Date(mon); x.setDate(mon.getDate() + i);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; });
  const done = new Set(ws.map((x) => x.d)), last = ws.at(-1);
  return { days: keys.map((k) => done.has(k)), today: (new Date().getDay() + 6) % 7, count: keys.filter((k) => done.has(k)).length,
    last: last ? `${last.name || "Workout"}, ${dayLabel(new Date(last.d + "T12:00"))}` : null };
}

// ---------- Load everything (and keep the last good copy) ----------
async function loadAll() {
  let cache = {}; try { if (fm.fileExists(CACHE)) cache = JSON.parse(fm.readString(CACHE)); } catch {}
  const [weather, pc, garage, backup, events, kitchen, gym] = await Promise.allSettled([loadWeather(), loadPc(), loadGarage(), loadBackup(), loadEvents(), loadKitchen(), loadGym()]);
  const kit = kitchen.status === "fulfilled" ? kitchen.value : null, car = garage.status === "fulfilled" ? garage.value : null;
  const ok = events.status === "fulfilled";                       // "connected" = the dashboard answered
  const data = {
    online: ok,
    at: ok ? Date.now() : cache.at,
    weather: weather.status === "fulfilled" ? weather.value : cache.weather,
    pc: pc.status === "fulfilled" ? pc.value : null,
    backup: backup.value?.[0] || null,
    alerts: ok ? [...(backup.value || []).filter((b) => !b.ok), ...(car ? car.filter((r) => r.alert) : cache.alerts?.filter((a) => a.icon.startsWith("wrench")) || [])] : (cache.alerts || []),
    garage: car ? car.slice(0, 2) : (cache.garage ?? null),       // the next reminders, for the tall size
    gym: gym.status === "fulfilled" ? gym.value : (cache.gym ?? null),
    events: ok ? events.value : (cache.events || []),
    todo: kitchen.status === "fulfilled" ? kit?.todo ?? null : (cache.todo ?? null),   // null = Kitchen not connected
    shop: kitchen.status === "fulfilled" ? kit?.shop ?? null : (cache.shop ?? null),
    dinner: kitchen.status === "fulfilled" ? kit?.dinner ?? null : (cache.dinner ?? null),
  };
  if (ok) fm.writeString(CACHE, JSON.stringify(data));
  return data;
}

// ---------- Drawing ----------
// The look follows the dashboard: a dark base with two soft coloured lights, see-through "glass"
// cards with a thin border, small uppercase labels and the theme's accent colour.
function txt(stack, s, size, color, weight = "regular", lines = 1) {
  const t = stack.addText(String(s));
  t.font = weight === "bold" ? Font.boldSystemFont(size) : weight === "semibold" ? Font.semiboldSystemFont(size) : weight === "medium" ? Font.mediumSystemFont(size) : Font.systemFont(size);
  t.textColor = col(color); t.lineLimit = lines;
  return t;
}
function icon(stack, name, size, color) {
  const sym = SFSymbol.named(name); if (!sym) return;
  sym.applyFont(Font.systemFont(size));
  const img = stack.addImage(sym.image); img.imageSize = new Size(size, size); img.tintColor = col(color);
}
function row(parent, spacing = 6) { const s = parent.addStack(); s.layoutHorizontally(); s.centerAlignContent(); s.spacing = spacing; return s; }

// Background picture: the base colour plus two soft lights (many see-through ellipses on top of each other)
function background(family) {
  const W = 680, H = family === "small" ? 320 : family === "medium" ? 320 : 710;
  const dc = new DrawContext(); dc.size = new Size(W, H); dc.opaque = true; dc.respectScreenScale = false;
  dc.setFillColor(col(T.base)); dc.fillRect(new Rect(0, 0, W, H));
  for (const g of [T.glowA, T.glowB]) {
    if (!g) continue;
    const [hex, alpha, x, y] = g, steps = 30, rx = W * 0.6, ry = H * 0.55;
    for (let i = steps; i > 0; i--) {
      const f = i / steps;
      dc.setFillColor(col(hex, alpha / steps * 1.6));
      dc.fillEllipse(new Rect(x * W - rx * f, y * H - ry * f, 2 * rx * f, 2 * ry * f));
    }
  }
  return dc.getImage();
}
// A glass card with a small uppercase title and an optional count on the right
function card(parent, title, count, pad = 12) {
  const c = parent.addStack(); c.layoutVertically(); c.spacing = 5;
  c.backgroundColor = col(T.glass[0], T.glass[1]); c.borderColor = col(T.edge[0], T.edge[1]); c.borderWidth = 1;
  c.cornerRadius = 16; c.setPadding(pad, pad + 2, pad, pad + 2);
  const h = row(c, 6); const dot = h.addStack(); dot.size = new Size(6, 6); dot.cornerRadius = 3; dot.backgroundColor = col(T.text);
  txt(h, title.toUpperCase(), 11, T.text, "bold"); h.addSpacer();
  if (count) txt(h, count, 11, T.faint, "medium");
  return c;
}
function eventRow(parent, it, dim, wide) {
  const r = row(parent, 8);
  if (it.kind === "alert") {
    icon(r, it.icon, 12, STATUS.warn);
    const t = txt(r, it.text, 13, dim ? T.muted : T.text, "semibold"); t.minimumScaleFactor = 0.8;
    r.addSpacer(); if (wide) txt(r, it.when, 12, STATUS.warn, "medium");
    return;
  }
  const bar = r.addStack(); bar.size = new Size(3, 15); bar.backgroundColor = col(it.color, dim ? 0.4 : 1); bar.cornerRadius = 1.5;
  const s = new Date(it.start), when = it.allDay ? (wide ? dayLabel(s) : "") : (wide ? `${dayLabel(s)} ${hhmm(s)}` : daysTo(s) === 0 ? hhmm(s) : `${s.toLocaleDateString("en-GB", { weekday: "short" })} ${hhmm(s)}`);
  if (wide) { const w = r.addStack(); w.size = new Size(104, 0); const t = txt(w, when, 13, dim ? T.muted : it.color, "semibold"); t.minimumScaleFactor = 0.8; w.addSpacer(); }
  else if (when) txt(r, when, 12, T.muted, "medium");
  txt(r, it.title, 13, dim ? T.muted : T.text, "medium");
  r.addSpacer();
}
function todoRows(parent, todo, max, dim) {
  if (!todo.length) { txt(parent, "Nothing to do. Nice.", 13, T.muted); return; }
  for (const name of todo.slice(0, max)) {
    const r = row(parent, 8); icon(r, "circle", 12, T.faint);
    txt(r, name, 13, dim ? T.muted : T.text, "medium"); r.addSpacer();
  }
}

function build(data, family) {
  const w = new ListWidget(), dim = !data.online;
  w.backgroundImage = background(family);
  w.setPadding(family === "medium" ? 12 : 14, 14, family === "medium" ? 12 : 14, 14); w.url = DASHBOARD + "/";
  w.refreshAfterDate = new Date(Date.now() + REFRESH_MINUTES * 6e4);
  const main = dim ? T.muted : T.text;
  // "tall" = the iPhone's full-height size (iOS 27). Any size this script doesn't know is drawn as tall on an iPhone.
  const tall = !["small", "medium", "large"].includes(family) && Device.isPhone();
  const large = family !== "small" && family !== "medium", small = family === "small";
  const alerts = SHOW.alerts ? data.alerts.map((a) => ({ kind: "alert", ...a })) : [];
  const events = SHOW.events ? data.events.map((e) => ({ kind: "event", ...e })) : [];
  const todo = SHOW.todo && Array.isArray(data.todo) ? data.todo : null;

  // Top line: date on the left, weather on the right
  const top = row(w, 8);
  const left = top.addStack(); left.layoutVertically();
  txt(left, new Date().toLocaleDateString("en-GB", { weekday: "long" }).toUpperCase(), 11, T.muted, "bold");
  txt(left, new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long" }), small ? 18 : 22, main, "bold");
  top.addSpacer();
  if (SHOW.weather && data.weather) {
    const wx = top.addStack(); wx.layoutVertically();
    const t = row(wx, 4); icon(t, data.weather.icon, small ? 16 : 20, T.accent); txt(t, data.weather.temp + "°", small ? 20 : 26, main, "semibold");
    if (!small) txt(wx, `H ${data.weather.hi}°  L ${data.weather.lo}°`, 11, T.muted);
  }
  w.addSpacer(large ? 10 : 8);

  // Small: just the next three things
  if (small) {
    for (const it of [...alerts, ...events].slice(0, 3)) { eventRow(w, it, dim, false); w.addSpacer(4); }
    if (!alerts.length && !events.length) txt(w, dim ? "Dashboard offline" : "Nothing planned", 13, T.muted);
    w.addSpacer();
    return w;
  }

  // Status line (large only): PC, bins, offline
  if (large) {
    const chips = row(w, 12);
    if (SHOW.pc && data.pc) {
      const c = row(chips, 5); icon(c, "desktopcomputer", 12, data.pc.on ? STATUS.good : T.faint);
      txt(c, data.pc.on ? `PC on${data.pc.temp != null ? " · " + data.pc.temp + "°C" : ""}` : `PC ${data.pc.why.toLowerCase()}`, 12, T.muted, "medium");
    }
    if (SHOW.bins) {
      const b = nextBins(), n = daysTo(b.date), soon = n <= 1;
      const c = row(chips, 5); icon(c, "trash.fill", 12, soon ? STATUS.warn : T.faint);
      txt(c, `${b.which} ${n === 0 ? "today" : n === 1 ? "tomorrow" : b.date.toLocaleDateString("en-GB", { weekday: "short" })}`, 12, soon ? STATUS.warn : T.muted, "medium");
    }
    chips.addSpacer();
    if (dim) { const c = row(chips, 4); icon(c, "wifi.slash", 11, STATUS.bad); txt(c, "Offline", 11, STATUS.bad, "semibold"); }
    w.addSpacer(10);
  }

  // Cards: "This week" (heads-up banners first) and "To-do"
  const weekRows = tall ? 12 : large ? (todo ? 4 : 8) : 2, todoMax = tall ? 3 : large ? 3 : 2;
  const items = [...alerts, ...events].slice(0, weekRows);
  const holder = large ? w : row(w, 8);                       // large: cards stacked; medium: side by side
  if (!large) holder.topAlignContent();
  if (tall) return buildTall(w, data, items, todo, todoMax, events.length, alerts.length, dim);
  const wk = card(holder, alerts.length ? "Heads up · this week" : "This week", large && events.length ? `${events.length} coming up` : "", large ? 10 : 8);
  if (!large) wk.size = new Size(todo ? 190 : 0, 0);
  for (const it of items) eventRow(wk, it, dim, large);
  if (!items.length) txt(wk, dim ? "Dashboard offline" : "Nothing planned", 13, T.muted);
  if (todo) {
    if (large) w.addSpacer(8);
    const td = card(holder, "To-do", todo.length > todoMax ? `${todo.length} in all` : "", large ? 10 : 8);
    todoRows(td, todo, todoMax, dim);
  }
  w.addSpacer();

  // Footer: only when the data is old
  if (dim && data.at && large) {
    const f = row(w, 4); txt(f, "Last updated", 11, T.faint); const d = f.addDate(new Date(data.at)); d.applyRelativeStyle(); d.font = Font.systemFont(11); d.textColor = col(T.faint);
  }
  return w;
}

// The tall iPhone size: Coming up, To-do, At a glance (dinner, shopping, PC, garage, gym, bins), then an Urgent box
function glanceRow(parent, sym, symColor, label, value, valueColor, dim) {
  const x = row(parent, 8); const ic = x.addStack(); ic.size = new Size(16, 0); icon(ic, sym, 12, symColor);
  const t = txt(x, label, 13, dim ? T.muted : T.text, "medium"); t.minimumScaleFactor = 0.85;
  x.addSpacer(); if (value) txt(x, value, 12, valueColor || T.muted, "medium");
  return x;
}
// ---------- Seaside scene (just for fun) ----------
// Drawn fresh at each refresh: the sun crosses the sky in the day, the moon and stars come out at
// night, the boat sails across the bay as the day goes on, and clouds or rain follow the weather.
function scene(W, H, weather) {
  const S = 2, dc = new DrawContext(); dc.size = new Size(W * S, H * S); dc.opaque = false; dc.respectScreenScale = false;
  const w = W * S, h = H * S, now = new Date(), hr = now.getHours() + now.getMinutes() / 60;
  let seed = Math.floor(now.getTime() / 6e5); const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  const ink = (a) => col(T.text, a), P = (x, y) => new Point(x, y);
  dc.setFillColor(col(T.glass[0], T.glass[1])); dc.fillRect(new Rect(0, 0, w, h));
  const sea = h * 0.62, day = hr >= 8 && hr < 16.5;                     // Great Yarmouth in winter: about 8 am to 4:30 pm
  if (day) {                                                             // the sun follows an arc across the sky
    const t = (hr - 8) / 8.5, x = w * (0.08 + 0.84 * t), y = sea - Math.sin(Math.PI * t) * sea * 0.75;
    dc.setFillColor(col(T.accent, 0.25)); dc.fillEllipse(new Rect(x - 26, y - 26, 52, 52));
    dc.setFillColor(col(T.accent, 0.9)); dc.fillEllipse(new Rect(x - 16, y - 16, 32, 32));
  } else {                                                               // night: moon and stars
    for (let i = 0; i < 40; i++) { const r = rnd() * 2.5 + 1; dc.setFillColor(ink(0.25 + rnd() * 0.5)); dc.fillEllipse(new Rect(rnd() * w, rnd() * sea * 0.9, r, r)); }
    const mx = w * 0.78, my = sea * 0.3;
    dc.setFillColor(ink(0.9)); dc.fillEllipse(new Rect(mx - 18, my - 18, 36, 36));
    dc.setFillColor(col(T.base, 1)); dc.fillEllipse(new Rect(mx - 9, my - 22, 36, 36));
  }
  const cloudy = weather && /cloud|fog/.test(weather.icon), wet = weather && /rain|snow|bolt/.test(weather.icon);
  if (cloudy || wet) for (let i = 0; i < 3; i++) {                     // clouds (and rain under them)
    const cx = rnd() * w, cy = 20 + rnd() * sea * 0.35;
    dc.setFillColor(ink(0.18));
    [[0, 0, 60], [30, -14, 50], [55, 0, 56]].forEach(([dx, dy, d]) => dc.fillEllipse(new Rect(cx + dx, cy + dy, d, d * 0.7)));
    if (wet) { dc.setStrokeColor(ink(0.3)); dc.setLineWidth(2);
      for (let j = 0; j < 8; j++) { const x = cx + 10 + rnd() * 90, y = cy + 40 + rnd() * 30; const p = new Path(); p.move(P(x, y)); p.addLine(P(x - 5, y + 14)); dc.addPath(p); dc.strokePath(); } }
  }
  dc.setStrokeColor(ink(0.55)); dc.setLineWidth(3);                    // gulls
  for (let i = 0; i < 3; i++) { const x = 30 + rnd() * (w - 60), y = 15 + rnd() * sea * 0.5, s2 = 8 + rnd() * 6;
    const p = new Path(); p.move(P(x - s2, y)); p.addQuadCurve(P(x, y), P(x - s2 / 2, y - s2 * 0.7)); p.addQuadCurve(P(x + s2, y), P(x + s2 / 2, y - s2 * 0.7)); dc.addPath(p); dc.strokePath(); }
  dc.setFillColor(ink(0.1)); dc.fillRect(new Rect(0, sea, w, h - sea));  // sea
  const phase = now.getMinutes() / 60 * Math.PI * 2;
  for (let k = 0; k < 3; k++) {                                          // waves
    const y0 = sea + 14 + k * (h - sea) / 3.2, p = new Path(); p.move(P(0, y0));
    for (let x = 0; x <= w; x += 20) p.addLine(P(x, y0 + Math.sin(x / 40 + phase + k) * 4));
    dc.setStrokeColor(ink(0.18 + k * 0.08)); dc.setLineWidth(2.5); dc.addPath(p); dc.strokePath();
  }
  const bx = w * (0.1 + 0.8 * ((hr % 24) / 24)), by = sea + 6;            // the boat sails across as the day goes on
  const hull = new Path(); hull.move(P(bx - 30, by)); hull.addLine(P(bx + 30, by)); hull.addLine(P(bx + 20, by + 14)); hull.addLine(P(bx - 20, by + 14)); hull.closeSubpath();
  dc.setFillColor(ink(0.85)); dc.addPath(hull); dc.fillPath();
  const sail = new Path(); sail.move(P(bx, by - 4)); sail.addLine(P(bx, by - 52)); sail.addLine(P(bx + 26, by - 8)); sail.closeSubpath();
  dc.setFillColor(col(T.accent, 0.95)); dc.addPath(sail); dc.fillPath();
  dc.setStrokeColor(ink(0.85)); dc.setLineWidth(2.5); const mast = new Path(); mast.move(P(bx - 2, by)); mast.addLine(P(bx - 2, by - 56)); dc.addPath(mast); dc.strokePath();
  return dc.getImage();
}

// How many events fit (at most 6, so the scene gets the room when nothing is urgent). Each card is about 38 pt plus 22 per line.
function fitEvents(todo, urgent) {
  const cardH = (n) => 38 + 22 * n;
  const used = 77 + 38 + cardH(Math.max(1, Math.min(3, todo?.length || 0))) + cardH(5) + (urgent.length ? cardH(Math.min(3, urgent.length)) : 40);
  const n = Math.max(2, Math.min(6, Math.floor((TALL_HEIGHT - used) / 22)));
  return n;
}
function buildTall(w, data, items, todo, todoMax, nEvents, nAlerts, dim) {
  const b = nextBins(), bn = daysTo(b.date), pc = data.pc;
  // Urgent things go in a box at the bottom, only when there are any
  const urgent = [...(SHOW.alerts ? data.alerts : [])];
  if (bn === 0 || (bn === 1 && new Date().getHours() >= 17)) urgent.unshift({ icon: "trash.fill", text: `${b.which} out ${bn === 0 ? "this morning" : "tonight"}`, when: "" });
  if (pc?.on && pc.disk?.low) urgent.push({ icon: "internaldrive.fill", text: `Drive ${pc.disk.name} almost full`, when: `${pc.disk.free} GB free` });
  if (pc?.on && pc.temp >= 80) urgent.push({ icon: "thermometer.high", text: "Graphics card running hot", when: `${pc.temp}°C` });

  const events = items.filter((it) => it.kind === "event").slice(0, fitEvents(todo, urgent)), nShown = Math.max(1, events.length);
  const wk = card(w, "Coming up", nEvents ? `${nEvents} in 2 weeks` : "", 10);
  for (const it of events) eventRow(wk, it, dim, true);
  if (!events.length) txt(wk, dim ? "Dashboard offline" : "Nothing planned", 13, T.muted);
  w.addSpacer();   // flexible: spare height is shared out evenly between the cards

  const td = card(w, "To-do", todo && todo.length > todoMax ? `${todo.length} in all` : "", 10);
  if (todo) todoRows(td, todo, todoMax, dim); else txt(td, "Add your Kitchen login in Change keys", 12, T.muted);
  w.addSpacer();   // flexible: spare height is shared out evenly between the cards

  // At a glance: one line each, with a hint where a key is missing
  const gc = card(w, "At a glance", "", 10);
  glanceRow(gc, "fork.knife", T.faint, data.dinner ? `Dinner: ${data.dinner}` : "No dinner planned", "", null, dim || !data.dinner);
  if (data.shop) glanceRow(gc, "cart.fill", T.faint, data.shop.length ? `Shopping: ${data.shop.slice(0, 3).join(", ")}` : "Shopping list empty", data.shop.length > 3 ? `${data.shop.length} items` : "", null, dim || !data.shop.length);
  if (pc?.on) glanceRow(gc, "desktopcomputer", STATUS.good, pc.model ? `AI: ${pc.model}` : pc.ollama ? "PC on, no AI model loaded" : "PC on, Ollama is off",
      `${pc.temp != null ? pc.temp + "°C" : ""}${pc.disk ? ` · ${pc.disk.free} GB free` : ""}`, null, dim);
  else glanceRow(gc, "desktopcomputer", T.faint, pc ? "Gaming PC" : "Gaming PC (add the power key)", pc ? pc.why : "", null, true);
  if (data.garage?.length) { const r = data.garage[0]; glanceRow(gc, "car.fill", r.alert ? STATUS.warn : T.faint, r.text, r.when, r.alert ? STATUS.warn : null, dim); }
  else glanceRow(gc, "car.fill", T.faint, data.garage ? "No garage reminders" : "Garage (add the LubeLogger login)", "", null, true);
  if (data.gym) {
    const x = glanceRow(gc, "dumbbell.fill", T.faint, `${data.gym.count} workout${data.gym.count === 1 ? "" : "s"} this week`, "", null, dim);
    const dots = row(x, 4);
    data.gym.days.forEach((on, i) => {
      const c = dots.addStack(); c.size = new Size(15, 15); c.cornerRadius = 7.5; c.centerAlignContent();
      c.backgroundColor = on ? col(T.text) : col(T.text, 0.12);
      if (i === data.gym.today) { c.borderColor = col(T.text, 0.8); c.borderWidth = 1; }
      txt(c, "MTWTFSS"[i], 8, on ? T.base : T.muted, "bold");
    });
  } else glanceRow(gc, "dumbbell.fill", T.faint, "Gym (add the openGym token)", "", null, true);
  // (the bin day is already in the status line at the top, so it isn't repeated here)

  // Urgent box: orange with up to 3 items, or a calm "All clear" line when nothing needs you
  w.addSpacer();   // flexible: spare height is shared out evenly between the cards
  if (urgent.length) {
    const u = card(w, "Urgent", urgent.length > 3 ? `${urgent.length}` : "", 10);
    u.borderColor = col(STATUS.warn, 0.6); u.backgroundColor = col(STATUS.warn, 0.12);
    for (const a of urgent.slice(0, 3)) glanceRow(u, a.icon, STATUS.warn, a.text, a.when, STATUS.warn, dim);
  } else {
    const ok = row(w, 8); ok.setPadding(10, 14, 10, 14); ok.cornerRadius = 16;
    ok.backgroundColor = col(T.glass[0], T.glass[1]); ok.borderColor = col(T.edge[0], T.edge[1]); ok.borderWidth = 1;
    icon(ok, "checkmark.circle.fill", 14, dim ? T.faint : STATUS.good);
    txt(ok, dim ? "Offline, can't check for urgent things" : "All clear, nothing urgent", 13, T.muted, "medium"); ok.addSpacer();
  }

  // Fun bit: a little seaside scene in the spare space. It changes at every refresh (boat, sun or moon,
  // gulls, waves, clouds, rain) and is left out when urgent things need the room.
  const spare = TALL_HEIGHT - (77 + 38 + 22 * nShown + 38 + 22 * Math.max(1, Math.min(3, todo?.length || 0)) + 38 + 22 * 5 + (urgent.length ? 38 + 22 * Math.min(3, urgent.length) : 40)) - 24;
  if (SHOW.scene && spare >= 45) {
    w.addSpacer();
    const width = Math.max(260, Device.screenSize().width - 95), h = Math.min(spare, 150);
    const img = w.addImage(scene(width, h, data.weather)); img.imageSize = new Size(width, h); img.cornerRadius = 16;
  }
  if (dim && data.at) { w.addSpacer(6); const f = row(w, 4); txt(f, "Last updated", 11, T.faint); const d = f.addDate(new Date(data.at)); d.applyRelativeStyle(); d.font = Font.systemFont(11); d.textColor = col(T.faint); }
  return w;
}

// ---------- Run ----------
if (config.runsInApp && !config.runsInWidget) {                 // opened in the Scriptable app: keys or preview
  const a = new Alert(); a.title = "Home widget";
  a.addAction("Preview large"); a.addAction("Preview medium"); a.addAction("Change keys"); a.addAction("Preview tall"); a.addCancelAction("Close");
  const pick = await a.presentSheet();
  if (pick === 2) await askKeys();
  else if (pick === 0 || pick === 1 || pick === 3) {
    if (!key(KEY_PC) && !key(KEY_LUBE)) await askKeys();
    const w = build(await loadAll(), pick === 0 ? "large" : pick === 1 ? "medium" : "tall");
    pick === 0 ? await w.presentLarge() : pick === 1 ? await w.presentMedium() : await (w.presentExtraLarge ? w.presentExtraLarge() : w.presentLarge());
  }
} else {
  Script.setWidget(build(await loadAll(), config.widgetFamily || "large"));
}
Script.complete();
