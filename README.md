# Home AI: setup guide

One app on your iPhone: power button to start the PC, then chat with your local AI.
Chats stay on your phone and travel to your PC only through Tailscale's encrypted connection.

The app is finished. The power and shutdown buttons start working as soon as the two
iPhone shortcuts in step 5 exist (after the Tapo plug arrives). Everything else works now.


## Try it today on the PC (2 minutes)

1. Install Ollama and run: ollama run huihui_ai/Qwen3.8-abliterated:27b-q2_K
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


## 5. Power shortcuts (once the Tapo plug arrives)

First: in the PC's BIOS set "Restore on AC Power Loss" to Power On, and add the plug in the Tapo app.

Shortcut 1, named exactly: Start PC
  - Tapo → Turn on/off a device → PC plug → Off
  - Wait → 10 seconds
  - Tapo → Turn on/off a device → PC plug → On

Shortcut 2, named exactly: Shut down PC
  PC: Settings → System → Optional features → add "OpenSSH Server",
      then in Services set "OpenSSH SSH Server" to Automatic.
  iPhone shortcut:
  - Run Script Over SSH
    Host: your PC's Tailscale name (e.g. gaming-pc)
    User and password: your Windows login
    Script: shutdown /s /t 0

Once the home server is running, the power buttons can go through Home Assistant instead, with no
Shortcuts app opening: fill in "Home Assistant address" and "Home Assistant token" in Settings. The app
then runs the Home Assistant scripts script.start_pc and script.shutdown_pc. The shortcuts below are
only used while those two fields are empty.

Run each shortcut once by hand so iOS asks for permissions. After that the app's power button
runs them for you (iOS flicks to Shortcuts for a second, then you come back).
If you name them differently, change the names in the app's Settings.

The app won't power-cycle the PC if it's already on, so the plug can't cut power on a running PC.


## 6. Make the AI start on its own after power-on

Windows stops at the login screen after a boot, and Ollama only starts after you sign in.
Fix: download Microsoft's free "Autologon" tool, enter your Windows password, enable it.
Ollama starts at sign-in by default. Tailscale already runs before sign-in.


## 7. Control the PC screen (Sunshine + Moonlight)

PC: winget install LizardByte.Sunshine, then open https://localhost:47990 and create a login.
iPhone: install Moonlight Game Streaming, tap +, enter "maschine", type the PIN into Sunshine's PIN tab.
Shortcut named exactly "PC Screen" with one action: Open App → Moonlight.
The monitor button in Home AI (shown when the PC is online) runs it.
Sunshine runs as a Windows service, so it works from the lock screen after a remote power-on.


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
