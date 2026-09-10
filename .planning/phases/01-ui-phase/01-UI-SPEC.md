---
phase: "1"
slug: "ui-phase"
status: approved
created: "2026-09-11"
---

# Phase 1 — UI Design Contract: DevMusic Next-Gen Discord UI

> Visual and interaction contract for DevMusic's Discord user interface overhaul.
> Engineered for a sleek, modern, distraction-free aesthetic with ergonomic one-click user controls.

---

## Design System

| Property | Value |
|----------|-------|
| Target Platform | Discord Rich Embeds & Component Rows (v14) |
| Aesthetic Preset | Discord Ash Black / Charcoal (#2B2D31) |
| Command Interface | Primary: `m!` prefix (`m!p`, `m!s`, `m!q`, `m!np`, `m!help`) + Discord Slash (`/`) |
| Primary Color Token | `0x2B2D31` (Discord Dark theme-matching Ash Black) |
| Component Framework | discord.js ActionRowBuilder, ButtonBuilder, StringSelectMenuBuilder, EmbedBuilder |
| Icon / Emoji System | Curated Unicode & Discord Standard Transport Emojis (`⏮️`, `⏯️`, `⏭️`, `⏹️`, `🔁`, `🔀`, `🔊`, `🔉`, `📜`, `📁`, `❤️`, `📺`, `📑`) |
| Font & Formatting | Discord Markdown: ATX Headers (`##`, `###`), Subtext (`-#`), Monospace Indicators (`` ` ``), Blockquotes (`>`) |

---

## Component Inventory

| Component | Source File | Purpose & Behavior |
|---|---|---|
| `NowPlayingPanel` | `lib/panel.js` | Persistent master control center displaying active song artwork, progress bar, state matrix, and 3-tier action buttons. |
| `ProgressBar` | `lib/panel.js` | High-contrast visual audio timeline with elapsed & total duration stamps (`01:23 ▰▰▰▰▰▱▱▱▱▱ 03:45`). |
| `StateMatrix` | `lib/panel.js` | Inline compact status dashboard displaying Loop Mode, Shuffle State, Autoplay, and Volume level. |
| `TransportControlRow` | `lib/panel.js` | Primary playback controls: `[⏮️ Prev]` `[⏯️ Play/Pause]` `[⏭️ Next]` `[⏹️ Stop]`. |
| `QuickActionRow` | `lib/panel.js` | Secondary controls: `[🔁 Loop]` `[🔀 Shuffle]` `[🔉 Vol -]` `[🔊 Vol +]` `[📑 Queue]`. |
| `SmartFilterMenu` | `lib/panel.js` | Dropdown selector for instant view transitions: Lyrics toggle, Queue peek, Playlist manager, Add to Favorites, Watch on YouTube. |
| `QueueView` | `commands/queue.js` | Paginated queue browser with track numbering, duration badges, and interactive pagination buttons. |
| `SearchSelectMenu` | `commands/play.js` | Search results picker with formatted duration tags and clean artist attribution. |
| `LyricsOverlay` | `lib/panel.js` | Formatted lyric reader replacing the player view on demand with zero text channel spam. |

---

## Spacing & Visual Hierarchy Scale

| Token | Representation | Usage |
|---|---|---|
| **Micro Gap** | Single Space / Inline Bullet (`•` or `·`) | Metadata chips: `320 kbps • HQ Audio • YouTube` |
| **Element Gap** | Single Line Break (`\n`) | Between song title and artist/requester line |
| **Section Gap** | Double Line Break (`\n\n`) | Between track info, progress bar, and status matrix |
| **Subtext Footer** | `\n-# ` Markdown subtext | Version and engine branding at bottom of card |

---

## Typography Hierarchy

| Level | Syntax | Purpose | Example |
|---|---|---|---|
| **Title / Track** | `### [{Title}]({URL})` | Clickable high-prominence track name | `### [Blinding Lights](https://...)` |
| **Artist / Album** | `> 👤 **Artist:** {Artist}` | Clean blockquote metadata | `> 👤 **Artist:** The Weeknd` |
| **Progress Timeline** | `` `{current}` ▰▰▰▰▱▱▱▱ `{total}` `` | High-contrast visual audio gauge | `` `01:23` ▰▰▰▰▰▱▱▱▱▱ `03:45` `` |
| **Status Chips** | `` `LOOP: OFF` · `VOL: 100%` `` | Compact monospace state display | `` `🔁 OFF`  `🔀 OFF`  `🔊 100%` `` |
| **Footer Note** | `-# *DevMusic Studio • {Status}*` | Subtle non-intrusive bottom banner | `-# DevMusic Studio • Track 1 of 12` |

---

## Color Palette (60-30-10 Rule)

| Role | Color Name | Hex / Code | Visual Usage |
|---|---|---|---|
| **Dominant (60%)** | Deep Obsidian Dark | `#0D0E11` (`0x0D0E11`) | Master embed background card surface |
| **Secondary (30%)** | Midnight Blurple & Slate | `#5865F2` (`0x5865F2`) / `#2B2D31` | Playing badges, Discord brand accents, button borders |
| **Accent Active (10%)** | Electric Emerald | `#57F287` (`0x57F287`) | Active toggles: Loop active, Shuffle active, Resume state |
| **Destructive** | Crimson Flame | `#ED4245` (`0xED4245`) | Stop button, Clear queue button, Delete playlist |

---

## Copywriting Contract

| Element | Copy Template | Purpose |
|---|---|---|
| **Primary Play CTA** | `▶️ Now Playing` | Heading above active song |
| **Paused State** | `⏸️ Playback Paused` | Heading when player is paused |
| **Empty Queue** | `🎵 Queue is Empty — Use /play to start listening` | Idle screen message |
| **Previous Track Action**| `⏮️ Replaying previous track` | Feedback on previous click |
| **Volume Adjustment** | `🔊 Volume set to {level}%` | Clear quantitative feedback |
| **Error Banner** | `⚠️ Could not stream this track — Auto-advancing to next` | Self-healing problem message |
| **Stop & Leave** | `⏹️ Music stopped and queue cleared.` | Clean closure message |

---

## UI Considerations Matrix

| Category | Element(s) | Status | Resolution |
|---|---|---|---|
| **Empty Queue** | Master Dashboard | ✅ Covered | Renders minimal aesthetic idle card with prompt to use `/play`. |
| **Paused State** | Transport Row | ✅ Covered | Play/Pause button dynamically toggles label (`Pause` vs `Resume`) and emoji (`⏸️` vs `▶️`). |
| **Long Track Titles** | Embed Title | ✅ Covered | Title truncated safely at 80 characters with ellipsis (`…`) so embeds never wrap or break layout. |
| **Missing Artwork** | Thumbnail | ✅ Covered | Falls back to high-res YouTube poster or standard DevMusic audio badge. |
| **Lyrics Overflow** | Lyrics Overlay | ✅ Covered | Truncates cleanly at 3,900 chars (Discord 4,096 embed limit) with `*(Lyrics truncated…)*` indicator. |
| **Volume Clamping** | Volume Quick Buttons | ✅ Covered | Clamped between `0%` and `200%` with dynamic emoji changes (`🔇`, `🔉`, `🔊`). |
| **First Track Previous** | Previous Button | ✅ Covered | Gracefully restarts song from 00:00 if no prior track exists in queue. |

---

## Checker Sign-Off

- [x] Dimension 1 Copywriting: **PASS**
- [x] Dimension 2 Visuals & Layout: **PASS**
- [x] Dimension 3 Color Harmony: **PASS**
- [x] Dimension 4 Typography: **PASS**
- [x] Dimension 5 Spacing: **PASS**
- [x] Dimension 6 Discord API Safety (Limits & Component Counts): **PASS**
- [x] Dimension 7 Component Inventory Provenance: **PASS**

**Approval:** APPROVED 2026-09-11
