---
name: Monk
description: The day as an instrument panel; near-black cards float on black, violet is the voice, category color stays on the timeline.
colors:
  bg: "#050506"
  card: "#0e0e11"
  raise: "#17171b"
  raise-2: "#212127"
  line: "rgba(255, 255, 255, 0.065)"
  line-2: "rgba(255, 255, 255, 0.11)"
  text: "#f4f3f8"
  muted: "#a3a1b0"
  faint: "#8a889a"
  ink-on-color: "#121016"
  ink-on-white: "#0c0b10"
  live: "#6fe3a4"
  accent: "#8b6cff"
  accent-2: "#b5a3ff"
  violet-top: "#9b80ff"
  violet-mid: "#7656ff"
  violet-base: "#6744f2"
  lime: "#b5e85a"
  coral: "#ff6a45"
  cat-code: "#7c9bff"
  cat-ai: "#b49cff"
  cat-design: "#ff9c7a"
  cat-messages: "#5ed1c1"
  cat-meetings: "#f2c75c"
  cat-admin: "#9cd48a"
  cat-distraction: "#f4524d"
  cat-misc: "#8e8e9a"
  cat-focus: "#a8bbff"
  cat-break: "#ff8fc7"
typography:
  figure:
    fontFamily: "Onest Variable, system-ui, sans-serif"
    fontSize: "50px"
    fontWeight: 560
    lineHeight: 1
    letterSpacing: "-0.04em"
    fontFeature: "'tnum' 1"
  display:
    fontFamily: "Onest Variable, system-ui, sans-serif"
    fontSize: "32px"
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "Onest Variable, system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 680
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Onest Variable, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 520
    lineHeight: 1.32
    letterSpacing: "-0.015em"
  card-title:
    fontFamily: "Onest Variable, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 600
    letterSpacing: "-0.01em"
  block:
    fontFamily: "Onest Variable, system-ui, sans-serif"
    fontSize: "17.5px"
    fontWeight: 700
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Onest Variable, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.45
    fontFeature: "'tnum' 1"
  label:
    fontFamily: "Onest Variable, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 560
  caption:
    fontFamily: "Onest Variable, system-ui, sans-serif"
    fontSize: "12.5px"
    fontWeight: 520
rounded:
  swatch: "3px"
  xs: "4px"
  sm: "8px"
  seg: "9px"
  control: "12px"
  button: "14px"
  track: "16px"
  card: "22px"
  pill: "999px"
spacing:
  xs: "6px"
  sm: "10px"
  md: "14px"
  card-x: "22px"
  lg: "22px"
  gutter: "28px"
components:
  button-primary:
    backgroundColor: "{colors.violet-mid}"
    textColor: "#ffffff"
    typography: "{typography.label}"
    rounded: "{rounded.button}"
    padding: "0 18px"
    height: "42px"
  button-ghost:
    backgroundColor: "rgba(255, 255, 255, 0.025)"
    textColor: "{colors.text}"
    typography: "{typography.label}"
    rounded: "{rounded.button}"
    padding: "0 18px"
    height: "42px"
  button-ghost-hover:
    backgroundColor: "rgba(255, 255, 255, 0.06)"
  pill-ghost:
    backgroundColor: "rgba(255, 255, 255, 0.025)"
    textColor: "{colors.text}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0 14px"
    height: "36px"
  pill-ghost-hover:
    backgroundColor: "{colors.raise}"
  ask-button:
    backgroundColor: "{colors.violet-mid}"
    textColor: "#ffffff"
    rounded: "{rounded.track}"
    height: "58px"
  round-button:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    rounded: "{rounded.pill}"
    size: "34px"
  tab:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0 15px"
    height: "36px"
  tab-active:
    backgroundColor: "{colors.text}"
    textColor: "{colors.ink-on-white}"
  segmented-active:
    backgroundColor: "{colors.text}"
    textColor: "{colors.ink-on-white}"
    rounded: "{rounded.seg}"
    height: "30px"
  chip-now:
    backgroundColor: "{colors.raise}"
    textColor: "{colors.text}"
    rounded: "{rounded.pill}"
    padding: "0 14px"
    height: "40px"
  trend-good:
    backgroundColor: "{colors.lime}"
    textColor: "#17240a"
    rounded: "{rounded.seg}"
    padding: "0 10px"
    height: "26px"
  trend-bad:
    backgroundColor: "{colors.coral}"
    textColor: "#2a0b02"
    rounded: "{rounded.seg}"
    padding: "0 10px"
    height: "26px"
  trend-flat:
    backgroundColor: "{colors.raise-2}"
    textColor: "{colors.muted}"
  card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.text}"
    rounded: "{rounded.card}"
    padding: "20px 22px"
  input:
    backgroundColor: "rgba(255, 255, 255, 0.03)"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    padding: "0 14px"
    height: "44px"
  timeline-block:
    backgroundColor: "{colors.cat-code}"
    textColor: "{colors.ink-on-color}"
    typography: "{typography.block}"
    rounded: "{rounded.control}"
    padding: "0 16px"
---

# Design System: Monk

## Overview

**Creative North Star: "The Instrument Panel"**

The day is read off an instrument panel: a field of near-black cards floating on true black, each card one gauge. A faint violet glow sits at the top of the window like light falling on a cockpit; everything else is dark, so the readings carry the screen. The Overview is the dashboard of gauges (three KPI dials, a focus heatmap, a weekly peak chart, an hour-by-hour line, an insight, a category donut, a score arc). The Timeline and the AI panel are the tools you pick up from it, and they keep their own rigor: block height is minutes, color is category.

Violet is the system's one voice. It drives the primary action on every surface, the charts on the Overview, switches, focus rings and selection tint, and it is the only hue that glows. Category colors are a separate, quieter vocabulary that lives on the timeline and wherever time is broken down by category. Readings are set as big figures with half-size muted units ("9h 27m"), because a number you can read across a room is the point of a panel, and because the app is filmed for YouTube.

The world is dense but soft: 22px card corners, hairline edges at 6.5% white, a top sheen on every card and long, low shadows that let cards float rather than sit. Active choices among peers are white pills; the one live signal is the green "now" pulse.

**Key Characteristics:**
- True-black page (#050506) with a violet radial glow at the top; near-black cards float on it.
- One card per region, 22px corners, 1px hairline, soft top sheen, long black drop shadow.
- Violet gradient with violet glow for the primary action; white pill for the active tab or segment.
- Lime and coral trend pills against a 4-week average.
- Category colors on the timeline, ribbon, legend, donut and report bar; never on chrome.
- Onest Variable everywhere; figures large, units half size and muted.

## Colors

A black stage, near-black cards, one glowing violet voice, two trend signals, and a ten-color category vocabulary kept to the data.

### Primary
- **Signal Violet** (accent): the action and chart color. Switch "on" track, text selection tint (40%), the Overview hour line and its area fill, the heatmap ramp, the morning segment of the focus split, the Demo tag tint, the selected history item tint on Reports (12% fill, 40% border).
- **Violet Gradient** (violet-top → violet-mid → violet-base, top to bottom): the fill of every primary button (Overview "Daily report", the panel's AI ask) with a 1px 18% white edge, an inset top highlight and a violet glow beneath.
- **Lilac** (accent-2): the focus ring, input caret, the line stroke of the hour chart, icons on notes, the Focus pill icon, the Demo tag text.

### Secondary
- **Trend Lime** (lime): a reading is better than your 4-week average. Fills the trend pill with dark olive ink (#17240a) and a lime glow.
- **Trend Coral** (coral): a reading is worse than your average (for Distracted, "up" is worse). Fills the trend pill with dark rust ink (#2a0b02).
- **Now Green** (live): exclusively the present: the pulsing dot and "Now tracking" label in the top bar chip, the now line on the timeline and its tag, the live dot in the floating bar.

### Tertiary (category vocabulary)
Ten colors defined in `core/categories.js` and applied per element through `--cat`: Code Blue (cat-code), Lavender (cat-ai), Apricot (cat-design), Seafoam (cat-messages), Butter (cat-meetings), Sage (cat-admin), Signal Red (cat-distraction), Pewter (cat-misc), Periwinkle (cat-focus, never a solid fill: frames, hatching, rings) and Pink (cat-break, chosen rest, never a distraction). Text on a category fill is always Ink (ink-on-color).

### Neutral
- **Black Stage** (bg): the page. Carries `radial-gradient(900px 420px at 72% -120px, rgba(139,108,255,.09), transparent 70%)` on the app frame.
- **Card** (card): every region's surface.
- **Raise** (raise): hover fills, the Now chip, inset rows, the ribbon trough.
- **Raise Two** (raise-2): tracks, the flat trend pill, scrollbar thumb, the "other" meter segment, unlit gauge parts.
- **Hairline** (line) and **Hairline Strong** (line-2): card edges and dividers; strong for buttons, chips and inputs.
- **Bone** (text): primary text and the white pill fill. **Ash** (muted): secondary text, inactive tabs, units. **Smoke** (faint): meta, axis labels, hour labels.
- **Ink** (ink-on-color) on category fills; **Night Ink** (ink-on-white) on white pills and the chart tooltip.

### Named Rules
**The Violet Voice Rule.** Violet is the action color and the chart color. A surface has one violet gradient button; everything beside it is a ghost.

**The Category Stays Home Rule.** Category color appears only where it names a category: the timeline, its ribbon and legend, the donut, the report bar, swatches, rule rows, and session tones (Focus periwinkle, Break pink, distraction red) on their own controls. Chrome, cards and generic buttons never take a category hue.

**The Trend Pill Rule.** Lime and coral mean "better" and "worse than your average" and live on trend pills. They are not decoration.

**The One Live Thing Rule.** Now Green means "happening right now" and nothing else.

## Typography

**Display Font:** Onest Variable (with system-ui, sans-serif)
**Body Font:** Onest Variable (with system-ui, sans-serif)

**Character:** One soft geometric grotesque in fine-grained variable weights (520 to 700). Large steps tighten to -0.03 to -0.04em; small steps sit at normal tracking. Tabular figures are on by default (`body`), and display text switches back to proportional figures.

### Hierarchy
- **Figure** (560, 50px, 1, -0.04em): KPI readings. The gauge score is 46px, the donut center 26px/600, the split legend 19px/600; all follow the Units Small rule.
- **Display** (600, 32px, 1.1, -0.03em): the page greeting or title (Overview, Preferences), the report headline. The Timeline day title is 28px.
- **Headline** (680, 26px, -0.02em): the AI panel heading, set in the selected category's own color.
- **Title** (520, 22px, 1.32, -0.015em, balanced): the insight sentence on the violet card and the AI answer headline (600).
- **Card title** (600, 17px, -0.01em): every card's heading, with 13px Smoke meta at the right.
- **Block** (700, 17.5px, -0.01em): category name on a timeline block, 14px on small blocks; duration at 600/15px, 82% opacity.
- **Body** (400, 15px, 1.45): running text; report summary 18px/1.55 capped at 64ch.
- **Label** (560, 14px): tabs, pills, KPI labels (14.5/520), switch labels.
- **Caption** (520, 12.5px): KPI footnotes, axis labels (12px), notes (13px), meta.
- **Wordmark** (660, 19px, -0.02em, lowercase "monk"): top bar only.

### Named Rules
**The Units Small, Figures Large Rule.** A duration reading renders figures at full size and unit letters at 0.5em, weight 560, in Ash, with no space before the unit ("9h 27m"). Running text keeps "1 h 23 min".

**The Proportional Display Rule.** Tabular figures for data columns and clocks; proportional figures for headlines, sentences, notes and the insight text.

## Layout

A fixed desktop frame: a 72px top bar across, the main column, and an AI panel column that animates from 0 to 460px (`grid-template-columns`, 420ms) when a block or range is selected. The top bar is the window drag region.

The Overview is a 4-column grid with a 14px gap and named areas: three KPI cards and a tall heatmap on row one; the peak chart and a two-column hour chart beside the heatmap on row two; insight, two-column donut and gauge on row three. Page padding is 14px top and 28px sides. Below 1240px the grid becomes two columns.

The Timeline page stacks two cards (day head, then the timeline) with 14px between and a 28px left gutter. The timeline is a 76px hour gutter plus a track capped at 980px. Scale: 108px per hour at 1×, zoom steps 54/81/108/162/216/324/432 (0.5× to 4×) by buttons or Ctrl + wheel, keeping the moment under the cursor fixed. Range drags snap to 5 minutes, 2 minutes from 1.5×, 1 minute from 3×. Blocks change content by height: under 22px bare color, 22 to 39px small label, 40 to 75px name and duration, 76px and up add apps and the clock range.

Reports is a 300px history card beside the report (max 1040px). Preferences is a 1500px-max page with two columns (lists left, settings right) that collapse to one below 1240px.

Below 1100px the panel slides over the timeline as a fixed overlay and Reports drops its history column. The Now chip hides the window title below 1640px and its label below 1380px.

## Elevation & Depth

Lifted. Every card floats: a 2.5% white top sheen fading by 40% of its height, a 4% inset top highlight, and a long, low black shadow. Glow is reserved for color: violet under primary buttons and the insight card, lime and coral under trend pills, the category color under timeline blocks and along the panel's top band.

### Shadow Vocabulary
- **Card float** (`box-shadow: 0 1px 0 rgba(255,255,255,.04) inset, 0 24px 48px -32px rgba(0,0,0,.9)`): every region card.
- **Violet glow** (`box-shadow: 0 10px 28px -10px rgba(123,88,255,.85), inset 0 1px 0 rgba(255,255,255,.28)`): primary buttons; hover deepens to `0 14px 34px -10px rgba(123,88,255,.95)`.
- **Insight glow** (`box-shadow: 0 30px 60px -30px rgba(110,76,255,.9), inset 0 1px 0 rgba(255,255,255,.3)`): the violet insight card and the report's Tomorrow card.
- **White pill lift** (`box-shadow: 0 6px 18px -8px rgba(255,255,255,.35)`): the active tab and selected segment.
- **Block glow** (`box-shadow: 0 1px 0 rgba(255,255,255,.24) inset, 0 14px 28px -20px var(--cat), 0 8px 20px -14px rgba(0,0,0,.9)`): timeline blocks glow in their own category.
- **Selected block** (`box-shadow: 0 0 0 3px #0e0e11, 0 0 0 5px #fff, 0 20px 44px -16px color-mix(in srgb, var(--cat) 70%, transparent)`): a card-colored gap, then a white ring.
- **Range scrim** (`box-shadow: 0 0 0 9999px rgba(5,5,6,.42)`): a dragged range dims everything outside it.

### Named Rules
**The One Card Per Region Rule.** Each region is one card floating on the black; cards never sit inside cards. Inner groupings are flat inset rows (3% white or Raise fill, 14px radius, hairline, no shadow).

**The Glow Is Color Rule.** Only violet, a trend color or a category color may glow. Neutral surfaces cast black shadow only.

## Shapes

Soft and nested. Radius steps down with the object: 22px cards, 16px the tab track and the AI ask, 14px buttons and inset rows, 12px tabs, pills, inputs and timeline blocks, 9 to 10px segmented buttons, trend pills and heatmap cells (7px), 8px small blocks, 4px hairline blocks and bar segments, 3px swatches, fully round chips, the Now chip, round icon buttons and the tooltip.

Empty time is a material: idle gaps, the ribbon trough, unlit heatmap cells and declared focus without an app carry a 135-degree hatch (3.5 to 5% white, or periwinkle for focus). The brand mark sits in a 34px tile at 11px radius with a violet 35% edge and violet glow.

## Components

### Buttons
Tactile, lit from inside.
- **Primary (violet):** 42px, 14px radius, 0 18px, 14.5px/620 white text, 16px icon. Violet gradient, 18% white edge, violet glow. Hover lifts 1px, brightens 6% and deepens the glow; active presses 1px down.
- **AI ask (panel):** the same gradient at 58px tall, 16px radius, 16.5px/650, full panel width. Disabled 40% opacity.
- **Ghost:** 42px, 14px radius, strong hairline, 2.5% white fill; hover 6% white.
- **Ghost pill (top bar, day head):** 36px, 12px radius, strong hairline; hover Raise; "on" Raise Two. Focus and Break pills carry their session tone on the icon and, when open, on the border.
- **Round button:** 34px circle, strong hairline, Ash arrow icon; hover 6% white, Bone, rotates -8 degrees. Opens the page behind a card.
- **White on violet:** inside the insight card the action is a white 36px button with deep violet text (#2c1a8f).

### Chips
- **Now chip (signature):** 40px round chip on Raise with a strong hairline: Now Green dot with a 2s ring pulse, green "Now tracking", divider, category swatch, app, window title in Ash, tabular stopwatch, divider, 28px round pause. Paused: Smoke dot, dashed border.
- **Trend pill:** 26px, 9px radius, 13px/700, trend arrow icon, "+42%". Lime good, coral bad, Raise Two "new" when there is no average yet.
- **Running session chip:** session tone tinted 10% into Raise, 45% tone border, 26px countdown ring.

### Cards / Containers
- **Corner Style:** 22px.
- **Background:** Card with the 2.5% top sheen.
- **Shadow Strategy:** Card float (see Elevation).
- **Border:** 1px Hairline.
- **Internal Padding:** 20px 22px; head row with 14px below it.
- **Insight card:** violet gradient (#a58cff → #7a59ff → #5a35ea at 160 degrees) with a white highlight top right and deep violet bottom left, 18% white edge, insight glow, a masked dot grid top right. A 22px balanced sentence with highlighted times in a white-tinted mark, a 12-segment white goal bar, and the white action.
- **Note:** an inset row inside a card (3% white, hairline, 14px radius, 13px Ash text, Lilac bulb icon, bold lead word).

### Inputs / Fields
- **Text input:** 44px, 12px radius, strong hairline, 3% white fill, 15px text, Smoke placeholder. Focus moves the border to the session or category tone at 70% and darkens the fill.
- **Switch:** 38 by 22px track on Raise Two; on fills violet with a violet glow and slides a white thumb 16px (240ms).
- **Segmented control:** a 12px-radius track at 3.5% white; the selected segment is a white pill (9px radius, 30px) with Night Ink.

### Navigation
- **Tab track:** a 16px-radius track (3.5% white, hairline, 4px padding) of 36px tabs (14px/560, Ash, 15px icon). Hover 5% white; the open page is a white pill with Night Ink and a white lift shadow.

### Overview Charts (signature)
- **Hour chart:** a smoothed Lilac line (3px, Gaussian glow) over a violet area fading from 42% to 0, on an 18px grid at 3.5% white. The selected hour gets a glass capsule (white 22% to 2%, 14% white edge), a white dot and a white tooltip pill with Night Ink ("60 min"); its x label is outlined. The line draws in over 1.6s.
- **Heatmap:** weekday by 2-hour cells at 7px radius on a violet ramp (#3a3166, #6a55d9, #a08cff with glow), unlit cells hatched.
- **Donut:** category arcs with small gaps around a BigDuration center, beside a list with dashed dividers and bold percentages.
- **Gauge:** 26 rounded bars on a half arc, lit bars in a violet gradient (#6d4aff to #c4b5ff), unlit at 8% white, the score at 46px beneath.
- **Peak chart:** a third-party component recolored with the violet accent; it draws its own card and glow.

### Timeline Block (signature)
Positioned at its start time, height equal to its minutes, full track width, category fill with Ink text, 12px radius (8px small, 4px hairline), glowing in its own color. Hover brightens 7% and nudges 3px right; selection adds the white ring and a 6px nudge while others dim by mixing to 45% category over the card. The live block carries a white sheen every 3.2s. Focus sessions draw a periwinkle 1.5px frame (18px radius, outset 14px) with a tag inside its top right; logged blocks add a darker inner edge and a "Logged" tag.

### Motion
One easing, `cubic-bezier(0.22, 1, 0.36, 1)`. Cards enter with a 10px rise, 4px blur and fade over 560ms, staggered 40 to 50ms. Hovers 160 to 200ms, panel column 420ms, panel entry 460ms. Ambient loops are the now pulse (2s), the live sheen (3.2s) and the hour line draw (once). `prefers-reduced-motion` collapses everything to 1ms.

## Do's and Don'ts

### Do:
- **Do** put each region in one card: #0e0e11, 22px radius, 1px rgba(255,255,255,.065) hairline, top sheen, card float shadow, on the #050506 page.
- **Do** spend the violet gradient on the one primary action of a surface and pair it with ghosts.
- **Do** set readings as large figures with 0.5em muted units ("9h 27m").
- **Do** mark the active tab or selected segment with a white pill and Night Ink (#0c0b10).
- **Do** show change against the average with a lime or coral trend pill.
- **Do** let block height equal minutes at 108px per hour times the zoom; hide a label rather than stretch a block.
- **Do** hatch empty, idle or declared-but-unseen time at 135 degrees.
- **Do** use the single easing curve and honor reduced motion.

### Don't:
- **Don't** put a card inside a card; inner groups are flat inset rows without shadow.
- **Don't** use a category color on chrome, cards or generic buttons.
- **Don't** use lime or coral for anything but better or worse than average.
- **Don't** use Now Green for anything other than the present moment.
- **Don't** glow a neutral surface; glow belongs to violet, trend and category colors.
- **Don't** place two violet gradient buttons side by side.
- **Don't** copy another product's name, logo or assets; the brand is Monk's own.
