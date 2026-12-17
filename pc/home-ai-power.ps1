# Home AI power helper for the gaming PC.
# Lets the Home AI app shut the PC down from inside the app (no Shortcuts, no SSH).
# Runs in the background at startup and only answers requests that come through
# Tailscale Serve on this PC (path /power), so nothing is open to your home network.
#
# Install: see "PC power helper" in README.md. It runs as a startup task:
#   tailscale serve --bg --set-path /power http://localhost:11600

$Port = 11600
# Web addresses allowed to use this helper (your GitHub Pages address, no trailing slash).
$AllowedOrigins = @("https://liftenginenic.github.io")

$listener = New-Object System.Net.HttpListener
# "+" is needed because Tailscale Serve passes on your PC's ts.net name as the host.
# Requests that don't come from this PC itself are refused below.
$listener.Prefixes.Add("http://+:$Port/")
$listener.Start()

function Send($ctx, [int]$status, [string]$json) {
  $res = $ctx.Response
  $res.StatusCode = $status
  $res.ContentType = "application/json"
  $bytes = [Text.Encoding]::UTF8.GetBytes($json)
  $res.ContentLength64 = $bytes.Length
  $res.OutputStream.Write($bytes, 0, $bytes.Length)
  $res.Close()
}

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  try {
    $req = $ctx.Request
    if (-not [Net.IPAddress]::IsLoopback($req.RemoteEndPoint.Address)) { Send $ctx 403 '{"error":"local only"}'; continue }

    $origin = $req.Headers["Origin"]
    if ($origin) {
      if ($AllowedOrigins -notcontains $origin) { Send $ctx 403 '{"error":"origin not allowed"}'; continue }
      $ctx.Response.AddHeader("Access-Control-Allow-Origin", $origin)
      $ctx.Response.AddHeader("Vary", "Origin")
      $ctx.Response.AddHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
      $ctx.Response.AddHeader("Access-Control-Allow-Headers", "X-Requested-With, Content-Type")
      $ctx.Response.AddHeader("Access-Control-Max-Age", "600")
    }
    if ($req.HttpMethod -eq "OPTIONS") { Send $ctx 204 ''; continue }

    # Tailscale Serve strips "/power", but accept both forms.
    $path = $req.Url.AbsolutePath -replace '^/power', ''
    if ($path -eq "" ) { $path = "/" }

    if ($req.HttpMethod -eq "GET" -and ($path -eq "/health" -or $path -eq "/")) { Send $ctx 200 '{"ok":true}'; continue }

    # A browser page can only send this header after the origin check above,
    # so other websites can't trigger a shutdown.
    if ($req.Headers["X-Requested-With"] -ne "HomeAI") { Send $ctx 403 '{"error":"missing X-Requested-With: HomeAI"}'; continue }

    if ($req.HttpMethod -eq "POST" -and $path -eq "/shutdown") {
      Send $ctx 200 '{"ok":true,"action":"shutdown"}'
      Start-Sleep -Seconds 1
      shutdown.exe /s /t 0 /f
      continue
    }
    if ($req.HttpMethod -eq "POST" -and $path -eq "/restart") {
      Send $ctx 200 '{"ok":true,"action":"restart"}'
      Start-Sleep -Seconds 1
      shutdown.exe /r /t 0 /f
      continue
    }
    Send $ctx 404 '{"error":"not found"}'
  } catch {
    try { Send $ctx 500 '{"error":"internal"}' } catch {}
  }
}
