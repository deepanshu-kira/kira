# KIRA v3.4 → Dashboard v4 Update

## What changed

### 1. Cooler multi-AI Home screen
- Home page now shows **3 live AI cards**: **Friday**, **Jarvis**, **Edith**
- Each has unique color, role, animation and personality
- Click any card → it becomes active, greets you (offline voice), and opens Chat so you can talk immediately

### 2. Offline-first voice (much faster)
- Browser **SpeechSynthesis** is used by default (works offline, near-instant)
- Server neural TTS is only used if you set `localStorage.kira_tts_mode = 'server'`
- Pitch / rate adapt to the selected AI (Friday warm & quick, Jarvis calmer, Edith focused)

### 3. Visual redesign
- Deep-space background with soft radial glows
- Glassmorphism cards + stronger hierarchy
- AI-specific accent colors that tint the whole UI when selected
- Cleaner top bar, better mobile bottom nav

### 4. Speed
- Voice no longer waits on the network for most replies
- Home still loads all data in parallel (state / life / approvals / fitness)

## How to apply

Replace the contents of your project's `public/dashboard/` folder with the files in this `public/dashboard/` folder.

Or from the project root:

```bash
cp -r public/dashboard/* /path/to/your/kira-main/public/dashboard/
```

Then hard-refresh the dashboard (or clear service worker cache if needed).

## Persona selection
- Stored in `localStorage.kira_ai` (`friday` | `jarvis` | `edith`)
- Voice mode: leave default for offline, or set `localStorage.kira_tts_mode = 'server'` for cloud neural voice

## Android app
The Android app already has offline brain / TTS paths. The web dashboard changes above do not require an Android rebuild for the multi-AI home experience. A future Android UI pass can mirror the same 3-AI selector.

---
KIRA Team · Dashboard v4
