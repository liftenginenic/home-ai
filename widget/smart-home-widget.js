// Smart home widget for iPhone (runs in the free "Scriptable" app), in the Lull style.
//
// WHAT IT SHOWS: from Home Assistant: how many lights are on, the temperature inside, the house mode
//   (Normal, Gaming, Movie night, Party, Stealth, Goodnight), each room with its lights and temperature
//   (lit rooms first, a dot when someone is there), and anything playing, plus how many cameras there are.
// WHERE THE DATA COMES FROM: Home Assistant through the dashboard's /ha/ link on the home server, over
//   Tailscale only:  https://docker.tail5e5cca.ts.net/ha/api/states  (+ /ha/api/template for room names)
//   Room names come from Home Assistant areas, so they must be the real room names (Lounge, Nico room, ...).
// KEY: a Home Assistant long-lived access token (Home Assistant: your profile > Security > Long-lived
//   access tokens > Create token). Run this script in the Scriptable app and pick "Change key". It's saved
//   in the iPhone Keychain, never in this file. Best: make a token just for the widget, so you can delete it alone.
// UNTIL HOME ASSISTANT HAS LIGHTS the widget says so, instead of showing empty boxes.
// TAP: opens the dashboard's Smart home tab in Safari.
//
// HOW TO EDIT (for a person or a local AI): change SETTINGS first. Each part has its own
// // ---------- Name ---------- banner. Keep a copy of the last working version first.

// ========================= SETTINGS =========================
const DASHBOARD = "https://docker.tail5e5cca.ts.net";
const OPEN_URL = DASHBOARD + "/#smart";                      // the dashboard's Smart home tab
const REFRESH_MINUTES = 15;                                 // iOS decides the real timing; this is a hint
const SHOW = { rooms: true, media: true, cameras: true };
// Lull colours (same as the Home widget's "lull" style)
const T = { base: "#282424", card: "#343030", text: "#f1e9e6", muted: "#9b8f8b", faint: "#6d6360", accent: "#ff7a6b", good: "#7bd8a3", warm: "#ffc97a" };
const MODE_NAMES = { normal: "Normal", gaming: "Gaming", movie: "Movie night", movie_night: "Movie night", party: "Party", stealth: "Stealth", goodnight: "Goodnight", panic: "Panic" };
// ============================================================

const KEY_HA = "homeWidget.haToken";
const fm = FileManager.local(), CACHE = fm.joinPath(fm.documentsDirectory(), "smart-home-widget-cache.json");
const col = (hex, a = 1) => new Color(hex, a);
const key = (k) => Keychain.contains(k) ? Keychain.get(k) : "";
const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// ---------- Key (iPhone Keychain) ----------
async function askKey() {
  const a = new Alert(); a.title = "Home Assistant token";
  a.message = "A long-lived access token from Home Assistant (your profile > Security). Saved in this iPhone's Keychain only.";
  a.addSecureTextField("Token", key(KEY_HA)); a.addAction("Save"); a.addCancelAction("Cancel");
  if (await a.presentAlert() === -1) return;
  const v = a.textFieldValue(0).trim(); v ? Keychain.set(KEY_HA, v) : (Keychain.contains(KEY_HA) && Keychain.remove(KEY_HA));
}

// ---------- Home Assistant (through the dashboard's /ha/ link) ----------
async function ha(path, body) {
  const r = new Request(DASHBOARD + "/ha/api" + path); r.timeoutInterval = 8;
  r.headers = { Authorization: "Bearer " + key(KEY_HA), "Content-Type": "application/json" };
  if (body) { r.method = "POST"; r.body = JSON.stringify(body); }
  const text = await r.loadString(), code = r.response?.statusCode;
  if (code && code >= 400) { const e = new Error("HTTP " + code); e.status = code; throw e; }
  return text;
}
async function loadHome() {
  const states = JSON.parse(await ha("/states"));
  // Which room (area) each thing is in. Same template as the dashboard.
  let areas = {};
  try { areas = JSON.parse(await ha("/template", { template: "{% set o = namespace(m={}) %}{% for s in states if s.domain in ['light','media_player','sensor','binary_sensor','climate','camera'] %}{% set a = area_name(s.entity_id) %}{% if a %}{% set o.m = dict(o.m, **{s.entity_id: a}) %}{% endif %}{% endfor %}{{ o.m | tojson }}" })); } catch {}
  const lights = states.filter((s) => s.entity_id.startsWith("light.") && !s.attributes?.entity_id && s.state !== "unavailable")
    .map((s) => ({ name: s.attributes?.friendly_name || s.entity_id, room: areas[s.entity_id] || "", on: s.state === "on" }));
  const roomsBy = {};
  const room = (n) => (roomsBy[n] ||= { name: n, lights: 0, on: 0, temps: [], here: false });
  for (const l of lights) if (l.room) { const r = room(l.room); r.lights++; if (l.on) r.on++; }
  for (const s of states) {
    const a = s.attributes || {}, n = areas[s.entity_id]; if (!n) continue;
    const v = parseFloat(s.state);
    if (s.entity_id.startsWith("sensor.") && a.device_class === "temperature" && isFinite(v)) room(n).temps.push(v);
    if (s.entity_id.startsWith("climate.") && isFinite(a.current_temperature)) room(n).temps.push(+a.current_temperature);
    if (s.entity_id.startsWith("binary_sensor.") && ["motion", "occupancy", "presence"].includes(a.device_class) && s.state === "on") room(n).here = true;
  }
  const rooms = Object.values(roomsBy).map((r) => ({ name: r.name, lights: r.lights, on: r.on, temp: r.temps.length ? Math.round(avg(r.temps) * 10) / 10 : null, here: r.here }))
    .sort((a, b) => (b.on > 0) - (a.on > 0) || b.here - a.here || a.name.localeCompare(b.name));
  const temps = rooms.map((r) => r.temp).filter((t) => t != null);
  const playing = states.filter((s) => s.entity_id.startsWith("media_player.") && s.state === "playing").map((s) => s.attributes?.friendly_name || s.entity_id);
  const mode = states.find((s) => s.entity_id === "input_select.house_mode")?.state || "";
  return { lights: lights.length, on: lights.filter((l) => l.on).length, inside: temps.length ? Math.round(avg(temps) * 10) / 10 : null,
    mode, rooms, playing, cams: states.filter((s) => s.entity_id.startsWith("camera.")).length };
}
async function loadAll() {
  let cache = null; try { if (fm.fileExists(CACHE)) cache = JSON.parse(fm.readString(CACHE)); } catch {}
  if (!key(KEY_HA)) return { state: "nokey" };
  try { const home = await loadHome(); const data = { state: "ok", home, at: Date.now() }; fm.writeString(CACHE, JSON.stringify(data)); return data; }
  catch (e) {
    if (e.status === 401 || e.status === 403) return { state: "badkey" };
    if (e.status === 404 || e.status === 502 || e.status === 400) return { state: "noha" };   // dashboard up, Home Assistant link not there yet
    return cache ? { ...cache, state: "offline" } : { state: "offline" };
  }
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
  const s = txt(t, sub, 11, T.muted); s.minimumScaleFactor = 0.8;
}
const modeName = (m) => !m ? "Normal" : MODE_NAMES[m.toLowerCase().replace(/\s+/g, "_")] || m;

function build(data, family) {
  const w = new ListWidget(); w.backgroundColor = col(T.base); w.url = OPEN_URL;
  w.refreshAfterDate = new Date(Date.now() + REFRESH_MINUTES * 6e4);
  const small = family === "small", medium = family === "medium", tall = !["small", "medium", "large"].includes(family);
  w.setPadding(medium ? 12 : 14, 14, medium ? 12 : 14, 14);
  const width = Math.max(290, Device.screenSize().width - 91), third = Math.floor((width - 16) / 3);
  const h = data.home, mode = h ? modeName(h.mode) : "";

  // Header: title and the house mode
  const top = row(w, 8); const left = top.addStack(); left.layoutVertically();
  txt(left, small ? "Home" : "Smart home", small ? 17 : 20, T.text, "medium");
  txt(left, data.state === "offline" ? (h ? "Offline, last data" : "Can't reach it") : h ? `${h.on} of ${h.lights} lights on` : "Home Assistant", 11, data.state === "offline" ? T.accent : T.muted);
  top.addSpacer();
  if (!small && h) { const chip = row(top, 5); chip.setPadding(4, 10, 4, 10); chip.cornerRadius = 12; const on = mode !== "Normal"; chip.backgroundColor = col(on ? T.accent : "#ffffff", on ? 0.18 : 0.07); txt(chip, mode, 12, on ? T.accent : T.muted, "semibold"); }
  w.addSpacer(small ? 8 : 10);

  if (!h) {   // not set up yet: say what's missing, not empty boxes
    const msg = { nokey: ["Add your Home Assistant token", "Run this script in Scriptable and pick Change key."],
      badkey: ["Token not accepted", "Make a new long-lived token in Home Assistant and pick Change key."],
      noha: ["Home Assistant isn't set up yet", "Lights, rooms and the house mode show here once it runs and the dashboard's /ha/ link works."],
      offline: ["Can't reach Home Assistant", "Is Tailscale on? It fills in once it connects."] }[data.state] || ["Loading", ""];
    const c = card(w, msg[0]); const t = txt(c, msg[1], 13, T.text); t.lineLimit = 4;
    w.addSpacer(); return w;
  }
  if (!h.lights && !h.rooms.length) {
    const c = card(w, "No lights yet"); const t = txt(c, "Home Assistant is running. Lights and rooms show here once the bulbs are paired and given rooms.", 13, T.text); t.lineLimit = 4;
    w.addSpacer(); return w;
  }

  if (small) {
    txt(w, `${h.on}`, 34, h.on ? T.warm : T.text, "medium");
    txt(w, h.on === 1 ? "light on" : "lights on", 12, T.muted);
    w.addSpacer(4);
    const r = row(w, 5); dot(r, mode !== "Normal" ? T.accent : T.faint, 7); txt(r, mode, 13, mode !== "Normal" ? T.accent : T.muted, "medium");
    if (h.inside != null) txt(w, `${h.inside}° inside`, 12, T.muted);
    w.addSpacer(); return w;
  }

  // Tiles: lights, inside, rooms with someone in them (or lit rooms)
  const tiles = row(w, 8); tiles.topAlignContent();
  tile(tiles, "Lights", `${h.on}`, `of ${h.lights} on`, h.on ? T.warm : null, third);
  tile(tiles, "Inside", h.inside != null ? `${h.inside}°` : "–", h.inside != null ? "average" : "no sensors yet", null, third);
  const lit = h.rooms.filter((r) => r.on > 0), here = h.rooms.filter((r) => r.here);
  tile(tiles, here.length ? "Someone in" : "Rooms lit", `${here.length || lit.length}`, (here[0] || lit[0])?.name || "none", null, third);

  if (medium) {
    w.addSpacer();
    const r = row(w, 6); r.setPadding(0, 4, 0, 4);
    if (h.playing.length && SHOW.media) { icon(r, "play.fill", 11, T.accent); txt(r, `${h.playing[0]} playing`, 13, T.text, "medium"); }
    else if (lit.length) { icon(r, "lightbulb.fill", 11, T.warm); txt(r, lit.map((x) => x.name).join(", "), 13, T.text, "medium"); }
    else { icon(r, "moon.fill", 11, T.faint); txt(r, "All lights off", 13, T.muted, "medium"); }
    r.addSpacer(); w.addSpacer(); return w;
  }

  // Large and tall: rooms, then what's playing and cameras
  w.addSpacer();
  if (SHOW.rooms && h.rooms.length) {
    const max = tall ? 12 : 6, c = card(w, "Rooms", h.rooms.length > max ? `${max} of ${h.rooms.length}` : "");
    for (const rm of h.rooms.slice(0, max)) {
      const r = row(c, 8);
      icon(r, rm.on ? "lightbulb.fill" : "lightbulb", 12, rm.on ? T.warm : T.faint);
      txt(r, rm.name, 13, T.text, "medium"); if (rm.here) dot(r, T.good, 6);
      r.addSpacer();
      if (rm.lights) txt(r, `${rm.on}/${rm.lights} on`, 12, rm.on ? T.warm : T.muted, "medium");
      if (rm.temp != null) { const t = r.addStack(); t.size = new Size(46, 0); t.addSpacer(); txt(t, `${rm.temp}°`, 12, T.muted, "medium"); }
    }
    w.addSpacer();
  }
  const extras = [];
  if (SHOW.media) for (const p of h.playing.slice(0, 2)) extras.push(["play.fill", `${p} playing`, T.accent]);
  if (SHOW.cameras && h.cams) extras.push(["video.fill", `${h.cams} camera${h.cams === 1 ? "" : "s"}`, T.muted]);
  if (extras.length) {
    const c = card(w, "Also");
    for (const [ic, text, color] of extras) { const r = row(c, 8); icon(r, ic, 12, color); txt(r, text, 13, T.text, "medium"); r.addSpacer(); }
  }
  return w;
}

// ---------- Run ----------
if (config.runsInApp && !config.runsInWidget) {
  const a = new Alert(); a.title = "Smart home widget";
  a.addAction("Preview large"); a.addAction("Preview medium"); a.addAction("Preview small"); a.addAction("Change key"); a.addCancelAction("Close");
  const pick = await a.presentSheet();
  if (pick === 3) await askKey();
  else if (pick >= 0) {
    if (!key(KEY_HA)) await askKey();
    const w = build(await loadAll(), ["large", "medium", "small"][pick]); await [() => w.presentLarge(), () => w.presentMedium(), () => w.presentSmall()][pick]();
  }
} else {
  Script.setWidget(build(await loadAll(), config.widgetFamily || "large"));
}
Script.complete();
