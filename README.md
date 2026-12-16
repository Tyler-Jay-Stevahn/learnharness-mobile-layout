# Mobile Layout for LearnHarness (Beta — v0.3.8)

> **Status: Beta (`v0.3.8`)** — Built and verified for [`amosblomqvist/learnharness`](https://github.com/amosblomqvist/learnharness) **v0.9.1** (commit [`d283aa11`](https://github.com/amosblomqvist/learnharness/commit/d283aa11)). If you report an issue on a newer LearnHarness release, please include your LearnHarness version/commit.

Responsive mobile browser layout for [LearnHarness](https://learnharness.ai) so you can access your LearnHarness server cleanly from an Android or iOS phone browser while keeping your LearnHarness checkout **100% vanilla** and leaving desktop browsers completely untouched.

## Features

- **Automatic Mobile site vs. Desktop site detection:**
  - Automatically activates on phone browsers (portrait and landscape) and switches right back to LearnHarness's standard desktop layout whenever you check **Desktop site** in Android Brave, Chrome, or Firefox (or open LearnHarness on a PC).
  - Includes an explicit **Display mode** selector in Settings (**Auto**, **Always Desktop**, or **Always Mobile** for desktop previewing).
- **Full-width slide-over sidebar drawer & Graph home screen:**
  - Keeps LearnHarness's session sidebar at its full readable `288px` width so chat titles stay legible, floating over the screen with a tap-to-close dimmed backdrop instead of crushing the chat beside it.
  - Starts collapsed on first mobile load so you land cleanly on the **Graph** view, with a dismissible one-time tip pointing to the top-left sidebar pop-out button.
  - Keeps the top-left sidebar button visible and easy to tap on the Graph screen while **Search**, **Chains**, **Extract files**, and **Settings** wrap cleanly on the right.
  - Optional auto-close after tapping a chat or Settings.
- **Two-screen Master/Detail Settings dialog:**
  - Opening Settings on a phone displays the full-width list of Settings categories first; tapping any category switches full-screen to that settings page with a **`← Settings`** back button in the header for maximum legibility.
- **Phone-friendly Chat, Questions, Composer, StatsBar & Right Panels:**
  - Full-width transcript and question cards with a consistent bottom-sheet drag handle (**Drag down to view chat**) and deliberate pull-up at the bottom of the chat (**Pull up here or at bottom for question**) so reading through prior explanations never accidentally pops the question card open.
  - Prevents accidental browser pull-to-refresh (`overscroll-behavior`) while scrolling inside chats or question cards.
  - Wrapping `StatsBar`, `16px` input text to prevent mobile zoom, touch-visible inline speaker/side-question icons (`@media (hover: none)`), optional larger touch targets (`40–44px`), and full-screen overlay sheets for right side panels.

## Requirements & Tested Baseline

- LearnHarness **0.9.0** or newer (uses native `ctx.ui` settings controls).
- Built and verified against [`amosblomqvist/learnharness`](https://github.com/amosblomqvist/learnharness) **v0.9.1** (commit [`d283aa11`](https://github.com/amosblomqvist/learnharness/commit/d283aa11)).
- For Option 1 (Prebuilt ZIP): `curl` and `unzip` (Linux/macOS) or PowerShell (Windows).
- For Option 2 (Build from source): `git`, Node.js 22+, and `npm`.

## Installation

Find your LearnHarness **Plugins directory** in LearnHarness under **Settings → Community plugins** (for a standard git clone in your home folder, it is `$HOME/learnharness/data/plugins`).

### Option 1: Install from a Prebuilt Release ZIP (Recommended — no build tools needed)

#### Linux / macOS

Set `PLUGINS_DIR` on the first line if your LearnHarness folder is in a different location, then copy and paste the entire block:

```bash
PLUGINS_DIR="$HOME/learnharness/data/plugins"
mkdir -p "$PLUGINS_DIR"
curl -fsSL "https://github.com/Tyler-Jay-Stevahn/learnharness-mobile-layout/releases/download/v0.3.8/mobile-layout-0.3.8.zip" -o /tmp/mobile-layout.zip
rm -rf "$PLUGINS_DIR/mobile-layout/dist"
unzip -qo /tmp/mobile-layout.zip -d "$PLUGINS_DIR"
rm -f /tmp/mobile-layout.zip
```

#### Windows (PowerShell)

```powershell
$PluginsDir = "$HOME\learnharness\data\plugins"
New-Item -ItemType Directory -Force -Path $PluginsDir | Out-Null
$ZipPath = Join-Path $env:TEMP "mobile-layout.zip"
Invoke-WebRequest -Uri "https://github.com/Tyler-Jay-Stevahn/learnharness-mobile-layout/releases/download/v0.3.8/mobile-layout-0.3.8.zip" -OutFile $ZipPath
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue (Join-Path $PluginsDir "mobile-layout\dist")
Expand-Archive -Path $ZipPath -DestinationPath $PluginsDir -Force
Remove-Item -Force $ZipPath
```

### Option 2: Build and Install from Source

#### Linux / macOS

Set `PLUGINS_DIR` on the first line if your LearnHarness folder is in a different location, then copy and paste the entire block:

```bash
PLUGINS_DIR="$HOME/learnharness/data/plugins"
mkdir -p "$PLUGINS_DIR"
rm -rf /tmp/learnharness-mobile-layout
git clone --branch v0.3.8 --depth 1 https://github.com/Tyler-Jay-Stevahn/learnharness-mobile-layout.git /tmp/learnharness-mobile-layout
cd /tmp/learnharness-mobile-layout
npm ci
npm run install:local -- "$PLUGINS_DIR"
cd "$HOME"
rm -rf /tmp/learnharness-mobile-layout
```

#### Windows (PowerShell)

```powershell
$PluginsDir = "$HOME\learnharness\data\plugins"
New-Item -ItemType Directory -Force -Path $PluginsDir | Out-Null
$BuildDir = Join-Path $env:TEMP "learnharness-mobile-layout"
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $BuildDir
git clone --branch v0.3.8 --depth 1 https://github.com/Tyler-Jay-Stevahn/learnharness-mobile-layout.git $BuildDir
Push-Location $BuildDir
npm ci
npm run install:local -- "$PluginsDir"
Pop-Location
Remove-Item -Recurse -Force $BuildDir
```

### Enable and Use

1. Open LearnHarness and go to **Settings → Community plugins**.
2. Enable **Community plugins** if it is off, click **Refresh**, and toggle **Mobile Layout** on. *(If you are updating an already-loaded version, restart LearnHarness first.)*
3. Open your LearnHarness URL from your phone browser — you'll land on the Graph view with the sidebar collapsed and a one-time tip pointing to the top-left sidebar button. *(To reach your LearnHarness server from a phone on the same Wi-Fi — especially with microphone dictation — pair this with [`learnharness-lan-https`](https://github.com/Tyler-Jay-Stevahn/learnharness-lan-https), a reverse proxy, or Tailscale.)*
4. Toggle **Desktop site** in your phone browser's menu anytime to switch back and forth automatically, or open **Settings → Mobile Layout** to adjust preferences.

> **Note:** Upgrading the plugin replaces only `mobile-layout/dist/` — your saved settings in `mobile-layout/data/` are preserved.

## Packaging a Release ZIP (Maintainers)

```bash
npm run pack
```

This creates `release/mobile-layout-<version>.zip` (structured as `mobile-layout/dist/...` for LearnHarness's community plugin verifier) and prints its SHA-256 checksum.

## Credits & License

- **Created by:** Designed and implemented 100% by **Antigravity** (Google DeepMind).
- **Plugin license:** **MIT License** (see [LICENSE](LICENSE)).
- **Built for:** [LearnHarness](https://github.com/amosblomqvist/learnharness) (`v0.9.1`, commit `d283aa11`).
