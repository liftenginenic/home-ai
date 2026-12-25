# iPhone widget

This is the same text as CHUNK 16 of the local AI handover guide.


**What it is.** One JavaScript file, `widget/home-widget.js` in the `home-ai` repo (copy in project
files `widget/home-widget.js`), run by the free iPhone app **Scriptable**. It shows a short version of
the dashboard's Overview on the Home Screen. Tapping it opens the dashboard (`https://docker.tail5e5cca.ts.net/`, `OPEN_URL`) in Safari.

**Why Scriptable (decided 18 Dec).**
- It doesn't depend on Claude. A widget made in the Claude app would stop working without Claude.
- It's plain JavaScript in one file, so the local AI can read and edit it (paste a part into Open WebUI).
- Keys stay in the iPhone Keychain. Nothing secret is in the file.
- Everything runs on the phone over Tailscale. Nothing is exposed publicly.

**Where the data comes from** (the same sources as the dashboard, over Tailscale):

| Part | Address | Key |
|---|---|---|
| Calendars (Nico, Caity, Shared) | `https://docker.tail5e5cca.ts.net/cal/*.ics` | none (links live in `.env`) |
| Garage reminders | `https://docker.tail5e5cca.ts.net/lube/api/...` | LubeLogger `username:password` |
| To-do, shopping list, tonight's dinner | `https://docker.tail5e5cca.ts.net/ko/api/...` | Kitchen long-lived token |
| Gym this week | `https://docker.tail5e5cca.ts.net/gym/api/token/data` | openGym token (`ogt_…`), its own token for the widget |
| Gaming PC | `https://maschine.tail5e5cca.ts.net/power/status` | PC power key + header `X-Requested-With: HomeAI` |
| Backups | `https://docker.tail5e5cca.ts.net/backup-status.json` | none (once the home server writes it) |
| Weather | `api.open-meteo.com` | none |

**Keys.** On the iPhone: Scriptable → run "Home" → **Change keys**. There are boxes for the PC power key,
the LubeLogger login, the openGym token, and a Kitchen username and password. The Kitchen password is used
once to get a long-lived token. Only that token is saved, not the password. Everything is saved in the
iPhone Keychain under `homeWidget.*`. Get the PC key on the gaming PC with
`Get-Content C:\HomeAI\power-key.txt | Set-Clipboard`. Never paste keys into a chat.

**Sizes and layouts (final, 18 Dec).**
- **Tall (full-height iPhone size, iOS 27; `buildTall()`)**, Nico's main one. From top to bottom:
  - the date and weather
  - a status line (PC on/off and temperature, next bin day)
  - a **Coming up** card (up to 6 events, 2 weeks ahead, times coloured by calendar)
  - a full-width **To-do** card (up to 3)
  - an **At a glance** card (dinner, shopping, PC model/temperature/free space, next garage reminder, gym week dots)
  - an **Urgent** box at the bottom. It is orange when something needs attention (MOT/service banners,
    failed or late backup, bins out tonight, drive almost full, GPU ≥ 80°C). Otherwise it is a calm
    green "All clear".
  Spare height is shared out as spacing inside and between the cards, so it always fills the widget.
- **Medium (`buildMedium()`)**, also used by Nico. It has the date and weather, then **This week** (next 3,
  left) and **To-do** (up to 3, right) side by side. The two cards are the same height and reach the
  bottom. Long titles are cut short on purpose (Nico preferred this to one full-width card).
- **Large and Small** still work (Large: status line, then This week and To-do stacked; Small: the next 3 things).

**Look.** It copies the dashboard's themes. `THEME_NAME` is `"lull"` (Nico picked Lull for the widgets on 25 Dec; before that it was Smoke).
`THEMES` also has glow, wine, aurora, dusk and liftengine, with colours taken from the dashboard CSS. It has
glass cards with a thin border, small uppercase headings with a white dot, and a background drawn in
`background()`.

**Styles (25 Dec).** Besides the dashboard themes there are two layout styles copied from the new
dashboard designs. Pick one per widget by holding the widget, tapping Edit Widget and typing it in
**Parameter**. Leave it empty to use `THEME_NAME`.
- `domus`: warm stone background, a greeting, sage-green pills at the top for urgent things, a black
  "Today" card with a big count, and plain headings.
- `lull`: dark cocoa, soft cards with no borders, a coral accent, and a row of tiles at the top
  (Outside, Bins, Needs you). The urgent box only shows up when something is urgent.
- Any theme name works too (smoke, glow, wine, aurora, dusk, liftengine). `GREET_NAME` is the name in
  the greeting.


**Offline.** If the calendars can't be fetched (PC off or Tailscale off), it shows the last good data in
grey, with "Offline" and "Last updated … ago". The cache is `home-widget-cache.json` in Scriptable's folder.

**Decided against (don't add back unless Nico asks).**
- Fun scenes in the spare space (a seaside scene, then a pixel-game hero). Nico didn't like them. Fill
  space with spacing instead.
- Opening the Home Screen web app from the widget. `webapp://` links open it from Notes but not from Scriptable
  (tested 19 Dec), so the widget opens Safari, which keeps its own logins (set it up once there too).
- More data on the widget. Nico said it has everything they need.
- Homebox warranties. Its token expires, and checking every item is too slow for a widget.

**How to tweak** (all at the top of the file, in `SETTINGS`):
- `DASHBOARD`: change it when the dashboard moves to the mini PC (for example `http://homeserver`).
  `PC_STATUS` stays on the gaming PC.
- `THEME_NAME`, `THEMES`, `STATUS` set the colours. `SHOW` switches parts off. `CALENDARS` holds the names
  and colours. `BINS` holds the rota. `ALERT_DAYS` and `GARAGE_EARLY` set when banners show.
  `DAYS_AHEAD` is 14. `TODO_LIST_NAME` is `"To-do"`.
- `TALL_HEIGHT` (610) and `MEDIUM_HEIGHT` (152) are the usable heights measured on Nico's iPhone. Lower
  one by a few points if the bottom gets cut off. Raise it if there's a gap.
- Each part has its own `// ---------- Name ----------` banner (Weather, Gaming PC, Bins, Garage,
  Backup, Calendars, Kitchen, Gym, Drawing, Run). Paste only the part you're changing into the AI.

**Install or update.** In Scriptable, open "Home", replace all the text with the new file, then run it once.
The menu has Preview large, medium and tall, plus Change keys. To add it: hold the Home Screen, tap Edit,
then Add Widget, Scriptable, and pick a size. Tap the widget while the icons wiggle and set Script to "Home".

### Home server and Smart home widgets (25 Dec)
Two extra Scriptable widgets in the Lull style. Each is its own script, so they can sit on the Home Screen next to "Home".
- **`widget/server-widget.js`** ("Home server"). Reads `server-status.json` (home-status.zip, homestatus service) and
  `backup-status.json` (home-safe.zip) from the dashboard, plus the gaming PC's power status (same Keychain key
  `homeWidget.pcKey` as the Home widget). Shows All good / Needs a look, processor temperature, memory, last backup,
  drives with bars, each app with a green or red dot, and the gaming PC. Problems follow the dashboard's rules: 90 °C+,
  drive under 10% free, app down 5+ min, data older than 5 min, backup failed or late. Until home-status.zip is installed
  it says "Not set up yet". Tap opens Computers (`#machines`).
- **`widget/smart-home-widget.js`** ("Smart home"). Reads Home Assistant through the dashboard's `/ha/api` link with a
  long-lived token in the Keychain key `homeWidget.haToken` (run the script, pick Change key). Shows lights on, average
  inside temperature, rooms with someone in, the house mode chip (`input_select.house_mode`), rooms (lit first, with
  temperature), what's playing and how many cameras. Rooms are Home Assistant areas, so name areas with the real room
  names. Until the /ha/ nginx fix and lights are in, it says "Home Assistant isn't set up yet" or "No lights yet".
  Tap opens Smart home (`#smart`).
- Sizes: small, medium, large, and tall (extra large). Settings at the top: `DASHBOARD`, `SHOW`, colours `T`.
