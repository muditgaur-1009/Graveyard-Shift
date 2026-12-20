# DESIGN.md: Night Freight dashboard

The single source of truth for how Night Freight looks. If the CSS or a
component drifts from this file, this file wins. Made with the
`frontend-design-deslop` skill (samber/cc-skills, MIT). The reference build is
[`docs/design/dashboard-prototype.html`](docs/design/dashboard-prototype.html).

## Discovery

- **What:** an operational dashboard (live monitoring of one night) with a
  short onboarding flow in front of it (paste a fork, preview, start).
- **Who:** the developer who owns the fork, checking in before bed and in
  the morning; hackathon judges watching a demo.
- **The decision it supports:** "Is the night going well, and does anything
  need me?" Everything else is one click away.
- **Adjectives:** watchful, exact, calm, legible, dry-humoured.
- **Essence:** night station board.
- **Proposition:** your fork's tech debt leaves on a timetable that runs by
  itself overnight.

## Aesthetic commitment

A railway station at night. The form is borrowed from two real graphic systems:

- **The split-flap departures board** (Solari boards in European stations):
  amber characters in dark cells, fixed columns, status remarks in caps.
- **The transit line diagram** (Beck and Vignelli maps): one straight line,
  stations as round markers, branches at right angles, termini drawn heavier.

The category default it refuses: the AI-dashboard look of rounded glass cards,
Inter, an indigo accent, a hero sentence at display size and a drawn
illustration. There is no illustration: the board is the picture.

**Signature move:** the departures board. Every issue is a departure with a
platform (the agent holding it) and a remark (`ON TIME`, `DELAYED · TRY 2`,
`MERGED`, `SKIPPED`, `HELD · NEEDS YOU`), and the four key figures are
split-flap cells that flip when their value changes.

## Typography

| Role | Face | Use |
| --- | --- | --- |
| Display / signage | Barlow Condensed 500–700 | headings, tabs, figures, board remarks. Caps with +0.04em tracking for signage only |
| Body | IBM Plex Sans 400–600 | sentences, labels, buttons |
| Data | IBM Plex Mono 400–500 | board rows, log, file paths, times |

Scale: ratio 1.2 (dense dashboard), base 16px: 13 · 16 · 19 · 23 · 28 · 33,
plus 44–56px for split-flap figures. Body line height 1.55; headings 1.1.
Figures use `tabular-nums`. No text below 12px.

## Colour (OKLCH)

One dominant neutral, one sharp accent (amber, as on a real board), three
status colours. The amber is the only decorative colour on the page.

| Token | Value | Role |
| --- | --- | --- |
| `--bg` | `oklch(0.175 0.008 240)` | page |
| `--well` | `oklch(0.145 0.006 240)` | recessed: board, log, inputs |
| `--surface` | `oklch(0.215 0.009 240)` | panels |
| `--raise` | `oklch(0.255 0.010 240)` | buttons, raised rows |
| `--overlay` | `oklch(0.285 0.010 240)` | dialog, toast |
| `--border` | `oklch(0.335 0.012 240)` | rules and edges, lighter than surfaces |
| `--fg` | `oklch(0.93 0.012 85)` | text (warm off-white, never #fff) |
| `--muted` | `oklch(0.74 0.012 85)` | secondary text |
| `--accent` | `oklch(0.82 0.15 78)` | amber: working, primary action, figures |
| `--accent-fg` | `oklch(0.22 0.04 70)` | text on amber |
| `--ok` | `oklch(0.76 0.13 155)` | merged, passed |
| `--bad` | `oklch(0.70 0.16 32)` | needs you, killed, stop |
| `--info` | `oklch(0.77 0.08 235)` | waiting, stopped, restart notices |

Charts keep the validated dataviz series `#338ced`, `#e76624`, `#00a888`
(all checks pass on `--surface`, including colour-blind separation). Status
always comes with a word, never colour alone.

## Tokens

- Spacing base 4px. Inside a group 8–12px; between groups 24px; between
  sections 48–56px.
- Radius: **4px** (cells, buttons, inputs, tabs) and **8px** (panels, dialog).
  Nothing rounder; no pills except badges.
- Elevation: lightness steps only (`--well` < `--bg` < `--surface` <
  `--raise` < `--overlay`). No drop shadows, no glows, no blur.
- Motion: 120ms (press), 180ms (flap flip), 240ms (progress); easing
  `cubic-bezier(.2,.7,.2,1)`. Only transform and opacity animate. Reduced
  motion turns every animation off.

## Craft decisions

- **Layout.** A 12-column feel: when the night runs, Home is a control strip
  (full width), the figures, then the board (wide) beside "Right now" and the
  latest events (narrow). Tabs are signage: caps, and the selected one is an
  amber sign with dark text.
- **Steps as lines.** Every sequence (Fork → Preview → Start → Running, and an
  issue's Scout → Merged) is drawn as a small line diagram: stations on a rule,
  filled when passed, amber where it is now, red where it stopped.
- **Flow graph** is a transit map: the main line Scout → Merged, branches
  down to Skipped and Needs you, retry loops dashed above. Line weight still
  grows with the number of issues that went that way.
- **Components.** One primary button per view (amber). Secondary buttons are
  raised neutral, tertiary are text. Stop is an outlined danger button that
  arms on the first press and fills red on the second. Every control has
  hover, pressed, focus (2px amber ring via box-shadow), and disabled states.
- **Tables.** Text left, numbers right in `tabular-nums`, hairline row rules.
- **Icons.** No icon set: glyphs are typographic (✓ ✗ · ●), in `currentColor`.
- **Imagery.** None. The board and the line map carry the identity.
- **Dark only.** The product runs at night; a light mode is out of scope.
- **Accessibility.** WCAG 2.2 AA contrast on every pair above, visible focus,
  44px targets for main actions (36px for toolbar chips), ARIA tabs with arrow
  keys, `aria-live` on the event feed, reduced motion honoured.

## Slop audit (2026-12-21)

Checked against the skill's `slop-checklist.md` on the rendered prototype.

- Removed: Inter as primary face, 16–18px card radii, the hand-drawn SVG
  graveyard scene, the side-stripe "why" callout, backdrop blur on the top
  bar, the full-sentence display headline, 1/2/3 markers on unordered
  promises, the pill-shaped everything.
- Kept on purpose: the pulsing dot in the status sign (the night is live and
  it stops pulsing when the night stops or ends).
- Bare-structure check: without colour and type, Home is a control strip, a
  figure row and a timetable, not the hero + cards template.

## Changelog

- 2026-12-21: first version. Departures-board direction chosen by Mudit.
