// Home dashboard widget for iPhone (runs in the free "Scriptable" app).
//
// WHAT IT SHOWS: a short version of the dashboard's Overview page:
//   date, weather, gaming PC on/off, bin day, heads-up banners (MOT, service, backups)
//   and the next events from the three calendars (Nico, Caity, Shared).
// WHERE THE DATA COMES FROM: the same places the dashboard uses, over Tailscale only:
//   http://maschine/cal/*.ics          calendars (nginx /cal proxy)
//   http://maschine/lube/api/...       LubeLogger reminders (nginx /lube proxy)
//   http://maschine/backup-status.json backups (once the home server writes it)
//   https://maschine.tail5e5cca.ts.net/power/status  gaming PC (power helper)
//   api.open-meteo.com                 weather (public, no key)
// KEYS: the PC power key and the LubeLogger login are typed in once, when you run this
//   script inside the Scriptable app. They are saved in the iPhone Keychain, never in this file.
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
const DAYS_AHEAD = 8;                                       // how far ahead to look for events
const REFRESH_MINUTES = 15;                                 // iOS decides the real timing; this is a hint
const SHOW = { weather: true, pc: true, bins: true, alerts: true, events: true };  // switch parts off here
const THEME = {                                             // colours (dark, like the dashboard)
  bgTop: "#1a1626", bgBottom: "#0a0910",
  text: "#f4f2fa", dim: "#9a95ab", faint: "#5d586c",
  accent: "#a78bfa", warn: "#fb923c", good: "#4ade80", bad: "#f87171",
};
// ============================================================

const KEY_PC = "homeWidget.pcKey", KEY_LUBE = "homeWidget.lubeLogin";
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
  a.message = "Saved in this iPhone's Keychain only. Leave a box empty to skip that card.";
  a.addSecureTextField("Gaming PC power key", Keychain.contains(KEY_PC) ? Keychain.get(KEY_PC) : "");
  a.addSecureTextField("LubeLogger username:password", Keychain.contains(KEY_LUBE) ? Keychain.get(KEY_LUBE) : "");
  a.addAction("Save"); a.addCancelAction("Cancel");
  if (await a.presentAlert() === -1) return;
  const save = (k, v) => v.trim() ? Keychain.set(k, v.trim()) : (Keychain.contains(k) && Keychain.remove(k));
  save(KEY_PC, a.textFieldValue(0)); save(KEY_LUBE, a.textFieldValue(1));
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
    return { on: true, temp: s.gpu?.temp, model: s.models?.[0]?.name?.split("/").pop().replace(/-abliterated/i, "").replace(":", " ") };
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
async function loadGarage() {
  const login = key(KEY_LUBE); if (!login) return [];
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
    if (!(u <= 1 || (!isNaN(days) && days <= early))) return null;
    return { text: `${what}${names[String(pick(r, "vehicleId"))] ? " · " + names[String(pick(r, "vehicleId"))] : ""}`, when: u === 0 ? "overdue" : isNaN(days) ? "due soon" : "due " + whenText(days), icon: "wrench.and.screwdriver.fill", sort: isNaN(days) ? 0 : days };
  }).filter(Boolean).sort((a, b) => a.sort - b.sort);
}

// ---------- Backup banner (backup-status.json, once the home server writes it) ----------
async function loadBackup() {
  try {
    const b = await get(DASHBOARD + "/backup-status.json");
    if (!b?.last) return [];
    const at = new Date(b.last).getTime(), late = Date.now() - at > (b.everyHours || 24) * 1.5 * 36e5;
    if (b.ok !== false && !late) return [];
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

// ---------- Load everything (and keep the last good copy) ----------
async function loadAll() {
  let cache = {}; try { if (fm.fileExists(CACHE)) cache = JSON.parse(fm.readString(CACHE)); } catch {}
  const [weather, pc, garage, backup, events] = await Promise.allSettled([loadWeather(), loadPc(), loadGarage(), loadBackup(), loadEvents()]);
  const ok = events.status === "fulfilled";                       // "connected" = the dashboard answered
  const data = {
    online: ok,
    at: ok ? Date.now() : cache.at,
    weather: weather.status === "fulfilled" ? weather.value : cache.weather,
    pc: pc.status === "fulfilled" ? pc.value : null,
    alerts: ok ? [...(backup.value || []), ...(garage.status === "fulfilled" ? garage.value : cache.alerts?.filter((a) => a.icon.startsWith("wrench")) || [])] : (cache.alerts || []),
    events: ok ? events.value : (cache.events || []),
  };
  if (ok) fm.writeString(CACHE, JSON.stringify(data));
  return data;
}

// ---------- Drawing ----------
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

function build(data, family) {
  const w = new ListWidget(), dim = !data.online;
  const g = new LinearGradient(); g.colors = [col(THEME.bgTop), col(THEME.bgBottom)]; g.locations = [0, 1]; w.backgroundGradient = g;
  w.setPadding(14, 16, 14, 16); w.url = DASHBOARD + "/";
  w.refreshAfterDate = new Date(Date.now() + REFRESH_MINUTES * 6e4);
  const main = dim ? THEME.dim : THEME.text;
  const large = family === "large" || family === "extraLarge", small = family === "small";

  // Top line: date, weather
  const top = row(w, 8);
  const left = top.addStack(); left.layoutVertically();
  txt(left, new Date().toLocaleDateString("en-GB", { weekday: "long" }), small ? 13 : 15, THEME.dim, "medium");
  txt(left, new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long" }), small ? 17 : 22, main, "bold");
  top.addSpacer();
  if (SHOW.weather && data.weather) {
    const wx = top.addStack(); wx.layoutVertically();
    const t = row(wx, 4); icon(t, data.weather.icon, small ? 16 : 20, THEME.accent); txt(t, data.weather.temp + "°", small ? 20 : 26, main, "semibold");
    if (!small) txt(wx, `H ${data.weather.hi}°  L ${data.weather.lo}°`, 12, THEME.dim);
  }
  w.addSpacer(small ? 6 : 10);

  // Status chips: PC, bins, offline
  if (!small) {
    const chips = row(w, 12);
    if (SHOW.pc && data.pc) {
      const c = row(chips, 5); icon(c, "desktopcomputer", 13, data.pc.on ? THEME.good : THEME.faint);
      txt(c, data.pc.on ? `PC on${data.pc.temp != null ? " · " + data.pc.temp + "°C" : ""}` : `PC ${data.pc.why.toLowerCase()}`, 13, THEME.dim, "medium");
    }
    if (SHOW.bins) {
      const b = nextBins(), n = daysTo(b.date), soon = n <= 1;
      const c = row(chips, 5); icon(c, "trash.fill", 13, soon ? THEME.warn : THEME.faint);
      txt(c, `${b.which} ${n === 0 ? "today" : n === 1 ? "tomorrow" : b.date.toLocaleDateString("en-GB", { weekday: "short" })}`, 13, soon ? THEME.warn : THEME.dim, "medium");
    }
    chips.addSpacer();
    if (dim) { const c = row(chips, 4); icon(c, "wifi.slash", 12, THEME.bad); txt(c, "Offline", 12, THEME.bad, "semibold"); }
    w.addSpacer(10);
  }

  // Rows: banners first, then events. How many fit depends on the size.
  const maxRows = small ? 3 : large ? 9 : 3;
  const alerts = SHOW.alerts ? data.alerts : [];
  const items = [...alerts.map((a) => ({ kind: "alert", ...a })), ...(SHOW.events ? data.events : []).map((e) => ({ kind: "event", ...e }))].slice(0, maxRows);
  if (large && items.length) { txt(w, alerts.length ? "Heads up & this week" : "This week", 12, THEME.faint, "semibold"); w.addSpacer(6); }
  for (const it of items) {
    const r = row(w, 8);
    if (it.kind === "alert") {
      icon(r, it.icon, 13, THEME.warn);
      const t = txt(r, it.text, small ? 12 : 14, main, "semibold"); t.minimumScaleFactor = 0.8;
      r.addSpacer(); if (!small) txt(r, it.when, 12, THEME.warn, "medium");
    } else {
      const bar = r.addStack(); bar.size = new Size(3, small ? 14 : 16); bar.backgroundColor = col(it.color, dim ? 0.4 : 1); bar.cornerRadius = 1.5;
      const s = new Date(it.start);
      if (!small) { const when = r.addStack(); when.size = new Size(86, 0); txt(when, `${dayLabel(s)} ${it.allDay ? "" : hhmm(s)}`.trim(), 13, THEME.dim, "medium"); }
      txt(r, small ? `${it.allDay ? dayLabel(s) : hhmm(s)} ${it.title}` : it.title, small ? 12 : 14, main, "medium");
      r.addSpacer();
    }
    w.addSpacer(large ? 7 : 5);
  }
  if (!items.length) txt(w, dim ? "Dashboard offline" : "Nothing planned", 14, THEME.dim, "medium");
  w.addSpacer();

  // Footer: only when the data is old
  if (dim && data.at && !small) {
    const f = row(w, 4); txt(f, "Last updated", 11, THEME.faint); const d = f.addDate(new Date(data.at)); d.applyRelativeStyle(); d.font = Font.systemFont(11); d.textColor = col(THEME.faint);
  }
  return w;
}

// ---------- Run ----------
if (config.runsInApp && !config.runsInWidget) {                 // opened in the Scriptable app: keys or preview
  const a = new Alert(); a.title = "Home widget";
  a.addAction("Preview large"); a.addAction("Preview medium"); a.addAction("Change keys"); a.addCancelAction("Close");
  const pick = await a.presentSheet();
  if (pick === 2) await askKeys();
  else if (pick === 0 || pick === 1) {
    if (!key(KEY_PC) && !key(KEY_LUBE)) await askKeys();
    const w = build(await loadAll(), pick === 0 ? "large" : "medium");
    pick === 0 ? await w.presentLarge() : await w.presentMedium();
  }
} else {
  Script.setWidget(build(await loadAll(), config.widgetFamily || "large"));
}
Script.complete();
