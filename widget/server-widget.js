// Home server widget for iPhone (runs in the free "Scriptable" app), in the Lull style.
//
// WHAT IT SHOWS: how the mini PC "homeserver" is doing: an overall status (All good / Needs a look /
//   No news), processor temperature and load, memory, how long it has been up, free space on each drive,
//   which apps are running (Dashboard, Kitchen, Garage, Gym, Pi-hole, ...), the last nightly backup,
//   and whether the gaming PC is on.
// WHERE THE DATA COMES FROM (over Tailscale only, nothing new is opened up):
//   https://docker.tail5e5cca.ts.net/server-status.json  written once a minute by the "homestatus" service
//                                                        on the Proxmox host (the same file the dashboard's
//                                                        Computers tab reads). No key needed.
//   https://docker.tail5e5cca.ts.net/backup-status.json  written by the nightly "homebackup" job. No key.
//   https://maschine.tail5e5cca.ts.net/power/status      gaming PC, only if the PC power key is saved
//                                                        (the same Keychain entry as the Home widget).
// UNTIL THOSE ARE INSTALLED the widget says "Waiting for the server" and "Backups not set up yet".
// TAP: opens the dashboard's Computers tab in Safari.
//
// HOW TO EDIT (for a person or a local AI): change SETTINGS first. Each part has its own
// // ---------- Name ---------- banner. Keep a copy of the last working version first.

// ========================= SETTINGS =========================
const DASHBOARD = "https://docker.tail5e5cca.ts.net";     // where server-status.json and backup-status.json live
const OPEN_URL = DASHBOARD + "/#machines";                  // the dashboard's Computers tab
const PC_STATUS = "https://maschine.tail5e5cca.ts.net/power/status";
const STALE_MINUTES = 5;                                    // no news for this long = "No news" (like the dashboard)
const HOT = 90;                                             // °C: warn above this
const LOW_DISK = 0.1;                                       // warn when a drive has less than 10% free
const REFRESH_MINUTES = 15;                                 // iOS decides the real timing; this is a hint
const SHOW = { pc: true, backups: true, drives: true, apps: true };
// Lull colours (same as the Home widget's "lull" style)
const T = { base: "#282424", card: "#343030", text: "#f1e9e6", muted: "#9b8f8b", faint: "#6d6360", accent: "#ff7a6b", good: "#7bd8a3", well: "#1f1c1c" };
// ============================================================

const KEY_PC = "homeWidget.pcKey";
const fm = FileManager.local(), CACHE = fm.joinPath(fm.documentsDirectory(), "server-widget-cache.json");
const col = (hex, a = 1) => new Color(hex, a);
const key = (k) => Keychain.contains(k) ? Keychain.get(k) : "";
const agoText = (ms) => { const m = (Date.now() - ms) / 6e4; return m < 2 ? "just now" : m < 90 ? `${Math.round(m)} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
const upText = (h) => h < 1 ? "just started" : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} days`;
const downText = (m) => m < 90 ? `${m} min` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`;

// ---------- Fetch helper (8 second limit, throws on a bad status) ----------
async function get(url, headers = {}) {
  const r = new Request(url); r.headers = headers; r.timeoutInterval = 8;
  const body = await r.loadString(), code = r.response?.statusCode;
  if (code && code >= 400) { const e = new Error("HTTP " + code); e.status = code; throw e; }
  // The dashboard answers a missing file with its own page (200, HTML), so treat that like "not there yet"
  if (/^\s*</.test(body || "")) { const e = new Error("not installed"); e.status = 404; throw e; }
  return JSON.parse(body);
}

// ---------- Load (and keep the last good copy for when Tailscale is off) ----------
async function loadAll() {
  let cache = {}; try { if (fm.fileExists(CACHE)) cache = JSON.parse(fm.readString(CACHE)); } catch {}
  const [st, bk, pc] = await Promise.allSettled([
    get(DASHBOARD + "/server-status.json"),
    get(DASHBOARD + "/backup-status.json"),
    key(KEY_PC) ? get(PC_STATUS, { Authorization: "Bearer " + key(KEY_PC), "X-Requested-With": "HomeAI" }) : Promise.reject(new Error("no key")),
  ]);
  const reached = st.status === "fulfilled" || (st.reason && st.reason.status === 404);   // 404 = dashboard up, status file not there yet
  const data = {
    reached,
    server: st.status === "fulfilled" && st.value?.at ? st.value : reached ? null : cache.server ?? null,
    backup: bk.status === "fulfilled" && bk.value?.last ? bk.value : reached ? null : cache.backup ?? null,
    pc: !key(KEY_PC) ? null : pc.status === "fulfilled" ? { on: true, temp: pc.value.gpu?.temp } : { on: false },
  };
  if (reached) fm.writeString(CACHE, JSON.stringify(data));
  return data;
}

// What needs a look, in plain words (same rules as the dashboard's banners)
function problems(s, b) {
  const out = [];
  if (!s) return out;
  const stale = Date.now() - new Date(s.at).getTime() > STALE_MINUTES * 6e4;
  if (stale) out.push(`No news for ${agoText(new Date(s.at).getTime()).replace(" ago", "")}`);
  if (s.cpu?.temp >= HOT) out.push(`Running hot, ${s.cpu.temp}°C`);
  for (const d of s.disks || []) if (d.size && d.free / d.size < LOW_DISK) out.push(`${d.name} drive almost full`);
  for (const x of s.services || []) if (!x.ok && x.downMins >= 5) out.push(`${x.name} down for ${downText(x.downMins)}`);
  if (b) { const late = Date.now() - new Date(b.last).getTime() > (b.everyHours || 24) * 1.5 * 36e5; if (b.ok === false) out.push("Last backup failed"); else if (late) out.push("Backup overdue"); }
  return out;
}

// ---------- Drawing ----------
function txt(stack, s, size, color, weight = "regular") {
  const t = stack.addText(String(s));
  t.font = weight === "bold" ? Font.boldSystemFont(size) : weight === "semibold" ? Font.semiboldSystemFont(size) : weight === "medium" ? Font.mediumSystemFont(size) : Font.systemFont(size);
  t.textColor = col(color); t.lineLimit = 1; return t;
}
function icon(stack, name, size, color) { const sym = SFSymbol.named(name); if (!sym) return; sym.applyFont(Font.systemFont(size)); const i = stack.addImage(sym.image); i.imageSize = new Size(size, size); i.tintColor = col(color); }
function row(parent, spacing = 6) { const s = parent.addStack(); s.layoutHorizontally(); s.centerAlignContent(); s.spacing = spacing; return s; }
function dot(parent, color, size = 8) { const d = parent.addStack(); d.size = new Size(size, size); d.cornerRadius = size / 2; d.backgroundColor = col(color); }
function card(parent, title, right) {
  const c = parent.addStack(); c.layoutVertically(); c.spacing = 7; c.setPadding(11, 14, 12, 14); c.cornerRadius = 22; c.backgroundColor = col(T.card);
  const h = row(c, 6); txt(h, title, 13, T.muted, "medium"); h.addSpacer(); if (right) txt(h, right, 11, T.faint, "medium");
  return c;
}
function tile(parent, label, value, sub, valueColor, width) {
  const t = parent.addStack(); t.layoutVertically(); t.spacing = 2; t.setPadding(10, 12, 10, 12); t.cornerRadius = 20; t.backgroundColor = col(T.card);
  if (width) t.size = new Size(width, 0);
  txt(t, label, 11, T.muted); const v = txt(t, value, 22, valueColor || T.text, "medium"); v.minimumScaleFactor = 0.6;
  const s = txt(t, sub, 11, T.muted); s.minimumScaleFactor = 0.8; t.addSpacer(0);
}
function bar(parent, share, color, width) {   // a thin meter: share 0..1 filled
  const b = parent.addStack(); b.size = new Size(width, 6); b.cornerRadius = 3; b.backgroundColor = col(T.well); b.layoutHorizontally();
  const f = b.addStack(); f.size = new Size(Math.max(3, Math.round(width * Math.min(1, share))), 6); f.cornerRadius = 3; f.backgroundColor = col(color); b.addSpacer();
}

function build(data, family) {
  const w = new ListWidget(); w.backgroundColor = col(T.base); w.url = OPEN_URL;
  w.refreshAfterDate = new Date(Date.now() + REFRESH_MINUTES * 6e4);
  const small = family === "small", medium = family === "medium", big = !small && !medium, tall = big && family !== "large";
  w.setPadding(medium ? 12 : 14, 14, medium ? 12 : 14, 14);
  const s = data.server, b = SHOW.backups ? data.backup : null, issues = problems(s, b);
  const width = Math.max(290, Device.screenSize().width - 91), third = Math.floor((width - 16) / 3);
  const status = !s ? ["Waiting", T.faint] : issues.length ? ["Needs a look", T.accent] : ["All good", T.good];

  // Header: title, how long it's been up, and the status
  const top = row(w, 8); const left = top.addStack(); left.layoutVertically();
  txt(left, small ? "Server" : "Home server", small ? 17 : 20, T.text, "medium");
  txt(left, !s ? (data.reached ? "Status not installed yet" : "Can't reach it") : `Up ${upText(s.uptimeHours ?? 0)} · ${agoText(new Date(s.at).getTime())}${family === "large" && SHOW.pc && data.pc ? (data.pc.on ? " · PC on" : " · PC off") : ""}`, 11, T.muted);
  top.addSpacer();
  if (!small) { const chip = row(top, 5); chip.setPadding(4, 10, 4, 10); chip.cornerRadius = 12; chip.backgroundColor = col(status[1], 0.16); dot(chip, status[1], 7); txt(chip, status[0], 12, status[1], "semibold"); }
  w.addSpacer(small ? 8 : 10);

  if (!s) {   // nothing to show yet
    const c = card(w, "Not set up yet");
    txt(c, data.reached ? "Install the server status (home-status.zip) and this fills in." : "Is Tailscale on? Last data shows here once it connects.", 13, T.text).lineLimit = 3;
    w.addSpacer(); return w;
  }
  const apps = SHOW.apps ? (s.services || []) : [], up = apps.filter((x) => x.ok).length, cpu = s.cpu || {}, ram = s.ram || {};

  if (small) {   // status, temperature, apps
    const r = row(w, 6); dot(r, status[1], 9); txt(r, status[0], 15, status[1], "semibold");
    w.addSpacer(6);
    txt(w, `${cpu.temp ?? "–"}°C`, 30, T.text, "medium");
    txt(w, apps.length ? `${up} of ${apps.length} apps running` : `${cpu.use ?? 0}% busy`, 12, T.muted);
    if (issues[0]) { w.addSpacer(4); txt(w, issues[0], 11, T.accent, "medium").minimumScaleFactor = 0.8; }
    w.addSpacer(); return w;
  }

  // Tiles: processor, memory, backups (or apps when backups are off)
  const tiles = row(w, 8); tiles.topAlignContent();
  tile(tiles, "Processor", `${cpu.temp ?? "–"}°`, `${cpu.use ?? 0}% busy`, cpu.temp >= HOT ? T.accent : null, third);
  tile(tiles, "Memory", ram.total ? `${ram.used}` : "–", ram.total ? `of ${ram.total} GB` : "", null, third);
  if (b) { const late = Date.now() - new Date(b.last).getTime() > (b.everyHours || 24) * 1.5 * 36e5, bad = b.ok === false || late;
    tile(tiles, "Backup", bad ? (b.ok === false ? "Failed" : "Late") : "OK", agoText(new Date(b.last).getTime()), bad ? T.accent : T.good, third); }
  else tile(tiles, SHOW.backups ? "Backup" : "Apps", SHOW.backups ? "–" : `${up}/${apps.length}`, SHOW.backups ? "Not set up yet" : "running", null, third);

  if (medium) {   // one line under the tiles: the first problem, or the apps count
    w.addSpacer();
    const r = row(w, 6); r.setPadding(0, 4, 0, 4);
    if (issues.length) { icon(r, "exclamationmark.circle.fill", 12, T.accent); txt(r, issues[0], 13, T.text, "medium"); }
    else { icon(r, "checkmark.circle.fill", 12, T.good); txt(r, apps.length ? `All ${apps.length} apps running` : "Everything looks fine", 13, T.muted, "medium"); }
    r.addSpacer(); if (data.pc) txt(r, data.pc.on ? "PC on" : "PC off", 12, data.pc.on ? T.good : T.faint, "medium");
    w.addSpacer(); return w;
  }

  // Large and tall: needs a look, drives, apps, gaming PC
  w.addSpacer();
  if (issues.length && tall) {   // large shows problems in red on the tiles, drives and apps instead
    const c = card(w, "Needs a look", issues.length > 3 ? `${issues.length}` : "");
    for (const i of issues.slice(0, 3)) { const r = row(c, 8); dot(r, T.accent); txt(r, i, 13, T.text, "medium"); r.addSpacer(); }
    w.addSpacer();
  }
  if (SHOW.drives && (s.disks || []).length) {
    const c = card(w, "Drives");
    for (const d of s.disks.filter((x) => x.size)) {
      const low = d.free / d.size < LOW_DISK, r = row(c, 8);
      const n = r.addStack(); n.size = new Size(110, 0); txt(n, d.name, 13, T.text, "medium").minimumScaleFactor = 0.8; n.addSpacer();
      bar(r, (d.size - d.free) / d.size, low ? T.accent : T.text, width - 110 - 28 - 86 - 16);
      r.addSpacer(); txt(r, `${d.free} GB free`, 12, low ? T.accent : T.muted, "medium");
    }
    w.addSpacer();
  }
  if (apps.length) {
    const c = card(w, "Apps", `${up} of ${apps.length} running`);
    const seen = [], list = apps.filter((x) => !seen.includes(x.name) && seen.push(x.name));
    for (let i = 0; i < list.length; i += 2) {          // two columns
      const r = row(c, 8);
      for (const x of list.slice(i, i + 2)) {
        const cell = r.addStack(); cell.layoutHorizontally(); cell.centerAlignContent(); cell.spacing = 7; cell.size = new Size(Math.floor((width - 28 - 8) / 2), 0);
        dot(cell, x.ok ? T.good : T.accent); txt(cell, x.name, 13, x.ok ? T.text : T.accent, "medium");
        if (!x.ok) txt(cell, downText(x.downMins || 0), 11, T.accent); cell.addSpacer();
      }
    }
    w.addSpacer();
  }
  if (SHOW.pc && data.pc && tall) {
    const r = row(w, 8); r.setPadding(0, 6, 0, 6); icon(r, "desktopcomputer", 13, data.pc.on ? T.good : T.faint);
    txt(r, data.pc.on ? `Gaming PC on${data.pc.temp != null ? ` · GPU ${data.pc.temp}°C` : ""}` : "Gaming PC off", 13, T.muted, "medium"); r.addSpacer();
  }
  if (!data.reached) { w.addSpacer(6); const r = row(w, 6); r.setPadding(0, 6, 0, 6); icon(r, "wifi.slash", 11, T.accent); txt(r, "Offline, showing the last data", 11, T.accent, "medium"); }
  return w;
}

// ---------- Run ----------
if (config.runsInApp && !config.runsInWidget) {
  const a = new Alert(); a.title = "Home server widget";
  a.addAction("Preview large"); a.addAction("Preview medium"); a.addAction("Preview small"); a.addCancelAction("Close");
  const pick = await a.presentSheet();
  if (pick >= 0) { const w = build(await loadAll(), ["large", "medium", "small"][pick]); await [() => w.presentLarge(), () => w.presentMedium(), () => w.presentSmall()][pick](); }
} else {
  Script.setWidget(build(await loadAll(), config.widgetFamily || "large"));
}
Script.complete();
