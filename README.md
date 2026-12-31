# Home AI: setup guide

One app on your iPhone: turn the PC on and off, see and control its screen, and chat with your
local AI, all without leaving the app (no Shortcuts, no Moonlight app).
Chats stay on your phone and travel to your PC only through Tailscale's encrypted connection.

How the pieces fit:
- Gaming PC: the AI, chat sync, a small power helper (shutdown) and Moonlight Web (the screen).
- Mini PC (always on): the home bridge, which wakes the gaming PC. Later it runs Home Assistant,
  which takes over the same job without any change to the app.


## Try it today on the PC (2 minutes)

1. Install Ollama and run: ollama run huihui_ai/Qwen3.8-abliterated:27b-q2_K
   For coding, photos and picture models, see [MODELS.md](MODELS.md). Switch models in the app by tapping the status bar.
2. Open index.html from this folder in Chrome on the PC.
3. It connects to http://localhost:11434 by default, so you can chat straight away.


## 1. Ollama on the PC

1. Ollama app → Settings → turn on "Expose Ollama to the network".
2. Allow the app to talk to Ollama:
   Windows search → "Edit environment variables for your account" → New
   Name:  OLLAMA_ORIGINS
   Value: https://YOUR-GITHUB-USERNAME.github.io
3. Quit Ollama from the system tray and open it again.


## 2. Tailscale (secure access from anywhere)

1. Install Tailscale on the PC and the iPhone, sign in to the same account on both.
2. In the Tailscale admin console (login.tailscale.com) → DNS:
   turn on MagicDNS and HTTPS Certificates.
3. On the PC, open PowerShell as administrator and run:
   tailscale serve --bg 11434
4. Then run:
   tailscale serve status
   It shows your PC's address, e.g. https://gaming-pc.tail1234.ts.net
   That is the "PC address" for the app.


## 3. Put the app online (free, GitHub Pages)

1. On github.com create a new repository called home-ai.
2. Upload every file in this folder (index.html, manifest.json, sw.js, the icons).
3. Repository → Settings → Pages → Source: "Deploy from a branch" → main → Save.
4. After a minute your app lives at https://YOUR-GITHUB-USERNAME.github.io/home-ai/

The hosted app only contains the buttons and chat screen. No chats or personal data are stored there.


## 4. Install it on the iPhone

1. Open the GitHub Pages link in Safari.
2. Share → Add to Home Screen.
3. Open Home AI → menu (top left) → Settings.
4. Paste your PC address from step 2, tap "Test connection", then Save.


## 5. Power on and off from the app

### 5a. Shut down: power helper on the gaming PC (works today)

1. Make a folder C:\HomeAI and put pc\home-ai-power.ps1 from this repository in it.
   If your GitHub Pages address isn't https://liftenginenic.github.io, change it at the top of the file.
2. Open PowerShell as administrator and run:

   $a = New-ScheduledTaskAction -Execute powershell.exe -Argument '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File C:\HomeAI\home-ai-power.ps1'
   Register-ScheduledTask -TaskName "Home AI power" -Action $a -Trigger (New-ScheduledTaskTrigger -AtStartup) -User SYSTEM -RunLevel Highest
   Start-ScheduledTask "Home AI power"
   tailscale serve --bg --set-path /power http://localhost:11600

3. The helper creates a secret key in C:\HomeAI\power-key.txt on first start. Open it and paste the key
   into the app: Settings → PC power key → Save. Without the key the helper refuses to shut down.
4. Check: in the app, Settings → Test connection says "Shutdown from the app: working".

The power button then shuts the PC down straight away (open programs are closed without asking).
The helper only answers through Tailscale Serve (so only your own Tailscale devices can reach it, never
the internet or your home Wi-Fi), only from the Home AI app's web address, and only with the key.

PC status for the Home dashboard: the helper also answers `GET /power/status` (with the same key) with
the GPU temperature and use, VRAM, RAM, free disk space and the loaded AI model. To let the dashboard's
"Gaming PC" card read it, put the dashboard's address (as shown in the browser bar, for example
http://maschine:8085) on its own line in C:\HomeAI\allowed-origins.txt, then run
`Stop-ScheduledTask "Home AI power"; Start-Sleep 2; Start-ScheduledTask "Home AI power"` in PowerShell as administrator. Paste the power key into the
dashboard under At a glance → Connections.

### 5b. Turn on: Wake-on-LAN from the mini PC

The gaming PC can't answer while it's off, so the always-on mini PC wakes it. The gaming PC must be
on an Ethernet cable; the mini PC can be on Wi-Fi as long as both are on the same home network.

Gaming PC, once:
1. BIOS: turn on "Wake on LAN" (sometimes "Power On By PCI-E" or "Resume by LAN").
2. Windows: Device Manager → Network adapters → your Ethernet adapter → Properties →
   Power Management: tick "Allow this device to wake the computer" and "Only allow a magic packet".
   Advanced tab: set "Wake on Magic Packet" to Enabled.
3. Control Panel → Power Options → "Choose what the power buttons do" → untick "Turn on fast startup".
4. Note the Ethernet adapter's address: PowerShell → Get-NetAdapter → MacAddress (e.g. 2C-F0-5D-12-34-56).

Mini PC (needs Python 3 and Tailscale signed in to the same account):
1. Copy home-bridge/home_bridge.py to the mini PC.
2. Make a secret key:  python3 -c "import secrets; print(secrets.token_urlsafe(32))"
3. Start the bridge with the gaming PC's address and the key:
     Linux/macOS:  PC_MAC=2C:F0:5D:12:34:56 HOME_KEY=your-key python3 home_bridge.py
     Windows:      set PC_MAC=2C:F0:5D:12:34:56 && set HOME_KEY=your-key && python home_bridge.py
   To keep it running, use a systemd service (Linux) or a startup task (Windows), like step 5a.
   If the PC doesn't wake, also set BROADCAST to your network's broadcast address, e.g. 192.168.1.255.
4. Run: tailscale serve --bg --https=8445 http://localhost:8124
5. In the app: Settings → Home server address → https://YOUR-MINI-PC.ts.net:8445,
   Home server key → the same key → Test connection → Save.

Like the power helper, the bridge only listens on the mini PC itself and is reachable only through
Tailscale, only from the app's address and only with the key.

The app never power-cycles or wakes a PC that is already on.

### 5c. Later: switch to Home Assistant

When Home Assistant runs on the mini PC, it takes over turning the PC on:
1. Add the Wake on LAN integration, and a script with the id start_pc that runs
   "Wake on LAN: Send magic packet" with the gaming PC's MAC address.
2. Let the app talk to it. In configuration.yaml:
     http:
       cors_allowed_origins:
         - https://liftenginenic.github.io
   then restart Home Assistant.
3. Stop the home bridge and point the same address at Home Assistant:
     tailscale serve --bg --https=8445 http://localhost:8123
4. In the app: Settings → Home server key → paste a Home Assistant long-lived access token instead → Save.
Nothing else in the app changes.


## 6. Make the AI start on its own after power-on

Windows stops at the login screen after a boot, and Ollama only starts after you sign in.
Fix: download Microsoft's free "Autologon" tool, enter your Windows password, enable it.
Ollama starts at sign-in by default. Tailscale already runs before sign-in.


## 7. See and control the PC screen inside the app (Sunshine + Moonlight Web)

Moonlight Web streams the PC screen into the app, so the Moonlight app isn't needed.

1. Sunshine: winget install LizardByte.Sunshine, then open https://localhost:47990 and create a login.
2. Download the latest Windows release of Moonlight Web
   (https://github.com/MrCreativ3001/moonlight-web-stream/releases/latest) and extract it to C:\HomeAI\moonlight-web.
3. In that folder run: .\web-server.exe config generate
   Then open server\config.json and set these parts (keep everything else as it is):
     "web_server": {
       "bind_address": "127.0.0.1:8080",
       "forwarded_header": { "username_header": "Tailscale-User-Login", "auto_create_missing_user": true }
     }
   This signs you in with your Tailscale account, so the app opens straight to your PC with no login.
4. Start web-server.exe at startup (a startup task like step 5a), then run:
     tailscale serve --bg --https=8446 http://localhost:8080
5. First time only, on the PC: open http://localhost:8080 and create the first user with your Tailscale
   login name (the email you sign in to Tailscale with). Add a PC with the address localhost, click it
   and type the PIN into Sunshine's PIN tab.
6. In Home AI the monitor button (shown when the PC is online) now opens the PC screen inside the app.
   It uses your PC address with :8446; change it in Settings → PC screen address if needed.

If the picture doesn't connect, allow web-server.exe through Windows Firewall, or add your PC's
Tailscale IP (100.x.x.x) to "webrtc" → "nat_1to1" → "ips" in config.json.
For serious gaming the native Moonlight app is still smoother; the in-app view is for everyday control.


## 8. Synced chats and memory

Chats and memory are stored on the PC by a small background program (home-ai-storage.exe),
so the phone and the PC browser show the same chats and the AI remembers things about you.
Everything stays in %LOCALAPPDATA%\HomeAI on the PC.

Setup: extract "Home AI storage.zip" in Downloads, then run the setup block from the chat
in an administrator PowerShell. It copies the program, starts it at boot, and runs:
   tailscale serve --bg --set-path /store http://localhost:11500

Check: https://YOUR-PC.ts.net/store/api/health should show {"ok":true}.

Memory: Settings → Memory. Add or delete facts. "Learn from chats" lets the AI add new facts
after each reply (it skips passwords, health and money details).

Remove: Unregister-ScheduledTask -TaskName "Home AI storage" -Confirm:$false
        tailscale serve --set-path /store off
        then delete %LOCALAPPDATA%\HomeAI

## Troubleshooting

- "Couldn't connect": PC on? Tailscale connected on the phone? Address starts with https://?
- Test connection fails but the PC is on: check OLLAMA_ORIGINS matches your GitHub Pages
  address exactly (no trailing slash), then restart Ollama.
- "Model not found": pick the model in Settings → Model while the PC is online.
- Chats are saved on the phone. Deleting Safari website data or the app removes them.

## 9. Extras: web search, image creation and read-aloud voice

These come from Open WebUI, which runs on the same PC (see the homelab "Local AI setup" guide).
Chats, memory and the power button work exactly as before; the app only borrows these three parts.

1. In Open WebUI (https://YOUR-PC.ts.net:8444): your name → Admin Panel → Settings → Authentication
   → switch on "API Keys" → Save.
2. Your name → Settings → Account → API keys → Create new key. Copy it.
3. In Home AI: menu → Settings → paste it into "Extras key (Open WebUI)" → Test connection → Save.

Two switches appear above the message box:
- Web search: searches privately through SearXNG on your PC, then answers with numbered sources.
- Create image: describe a picture and ComfyUI makes it (ComfyUI must be open on the PC).
Every reply gets a "Read aloud" button that speaks it with the Kokoro voice.

Voice chat (the wave button next to Send, like Claude's voice mode):
talk, and it answers out loud while it's still writing the reply. It notices when you stop
talking (about a second of quiet). Tap the circle to cut it off or to send early; the mic button
pauses listening. The conversation is saved in the current chat (and uses its project, if any).
- Listening uses Open WebUI's built-in Whisper (speech to text), so your voice stays on your machines.
  Check it once: Admin Panel → Settings → Audio → Speech-to-Text Engine "Whisper (Local)",
  model "base" (fast) or "small" (more accurate). The first use downloads the model.
- Speaking uses the same Kokoro voice as Read aloud.
- The phone asks for the microphone the first time. In the Home dashboard the AI panel already
  allows the microphone.

## Projects

Like Claude Projects: menu → Projects → New project. A project has a name, instructions and
files. Every chat started in the project ("New chat in this project") gets the instructions and
the files sent along with your normal About me and memory.
- Files: text files (txt, md, csv, json, code) or pasted text ("Add text"). For a PDF or Word file,
  copy its text into Add text. Up to 200K characters per file.
- About 9,000 characters of files fit in one message (the bar under Files shows how much). Longer
  files are cut into pieces and the AI gets the pieces that best match what you're asking.
- Projects sync between devices through the same chat sync on the PC (section 8), saved as one
  extra record called "homeai-projects". No update to home-ai-storage.exe is needed.
- Deleting a project keeps its chats, as normal chats.


## Inside the Home dashboard

The Lull + house dashboard shows this app as its own AI page, by opening it with `?embed` at the end of
the address. It then wears the dashboard's colours and leaves the PC screen to the dashboard's PCs page.
The dashboard's Turn on / Turn off buttons go through this app, because the turn-on service, the power
helper and Ollama only answer this app's address. It only listens to a dashboard on a trusted home or
Tailscale address, after the settings handshake. Opened on its own, the app is unchanged.


## 10. Later: host the app on the mini PC (private, Tailscale only)

GitHub Pages only holds the buttons and chat screen, never your chats. For the most private setup, the
mini PC can host the app itself, so it's only reachable from your own Tailscale devices.

1. Copy this folder (index.html, manifest.json, sw.js, the icons and fonts) to the mini PC, e.g. ~/home-ai.
2. Run: tailscale serve --bg --https=443 ~/home-ai
   The app now lives at https://YOUR-MINI-PC.ts.net/ (only on your Tailscale devices).
3. Allow the new address everywhere the GitHub address is allowed:
   - OLLAMA_ORIGINS on the gaming PC (step 1): https://liftenginenic.github.io,https://YOUR-MINI-PC.ts.net
   - $AllowedOrigins in C:\HomeAI\home-ai-power.ps1, then restart the "Home AI power" task
   - ALLOWED_ORIGINS for the home bridge (comma-separated), or cors_allowed_origins in Home Assistant
   - Open WebUI and chat sync, if they check the address
4. On the iPhone, open the new address in Safari → Share → Add to Home Screen, and fill in Settings again
   (settings are stored per address). Then remove the old icon.
