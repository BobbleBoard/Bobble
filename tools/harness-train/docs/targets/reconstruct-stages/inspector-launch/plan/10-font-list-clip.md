# div#font-list.clip

On the move: 8.45–9.48 s.
Pictures in that time: frame-16-at-8.25s.png, frame-17-at-8.75s.png, frame-18-at-9.25s.png.

## Elements and text

```
div#font-list.clip
  div.font-list-header "Font Family"
  div.font-search "Search fonts"
  div.font-tabs
    div.font-tab "Local"
    div.font-tab "Import"
  div#fo-inter.font-option
    span "Inter"
    span#fs-inter.font-source "Current"
  div#fo-fraunces.font-option
    span "Fraunces"
    span#fs-fraunces.font-source "Google"
  div#fo-plex.font-option
    span "IBM Plex Mono"
    span#fs-plex.font-source "Google"
  div#fo-georgia.font-option
    span "Georgia"
    span#fs-georgia.font-source "Local"
```

## CSS that touches it (as written)

```css
#font-list { position: absolute; z-index: 6; right: 460px; top: 50%; width: 320px; background: #0d1510; border: 1px solid rgba(255,248,233,0.1); border-radius: 18px; overflow: hidden; opacity: 0; will-change: transform, opacity; }
.font-list-header { padding: 16px 16px 10px; font-size: 10px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: rgba(255,248,233,0.3); }
.font-search { margin: 0 16px 10px; padding: 8px 12px; background: rgba(255,248,233,0.04); border: 1px solid rgba(255,248,233,0.08); border-radius: 10px; font-size: 12px; color: rgba(255,248,233,0.25); font-family: Inter, sans-serif; }
.font-tabs { display: flex; gap: 6px; padding: 0 16px 10px; }
.font-tab { padding: 4px 10px; border-radius: 6px; font-size: 11px; color: rgba(255,248,233,0.4); background: rgba(255,248,233,0.04); border: 1px solid rgba(255,248,233,0.06); }
.font-option { padding: 12px 16px; font-size: 14px; color: rgba(255,248,233,0.5); border-bottom: 1px solid rgba(255,248,233,0.04); display: flex; justify-content: space-between; align-items: center; }
.font-option .font-source { font-size: 9px; letter-spacing: 0.08em; color: rgba(255,248,233,0.2); text-transform: uppercase; }
```

## Moves (start +duration, ease)

- 8.45 s set: div#font-list.clip → yPercent -50, scale 0.95
- 8.45 s +0.26 s springSoft: div#font-list.clip → opacity 1, scale 1, yPercent -50
- 8.45 s set: div#fo-inter.font-option → backgroundColor rgba(69,216,110,0.08), color #45d86e
- 8.45 s set: span#fs-inter.font-source → color rgba(69,216,110,0.5)
- 8.69 s set: div#fo-inter.font-option → backgroundColor transparent, color rgba(255,248,233,0.5)
- 8.69 s set: span#fs-inter.font-source → color rgba(255,248,233,0.2)
- 8.69 s set: div#fo-fraunces.font-option → backgroundColor rgba(69,216,110,0.08), color #45d86e
- 8.69 s set: span#fs-fraunces.font-source → color rgba(69,216,110,0.5)
- 8.90 s set: div#fo-fraunces.font-option → backgroundColor transparent, color rgba(255,248,233,0.5)
- 8.90 s set: span#fs-fraunces.font-source → color rgba(255,248,233,0.2)
- 8.90 s set: div#fo-plex.font-option → backgroundColor rgba(69,216,110,0.08), color #45d86e
- 8.90 s set: span#fs-plex.font-source → color rgba(69,216,110,0.5)
- 9.12 s set: div#fo-plex.font-option → backgroundColor transparent, color rgba(255,248,233,0.5)
- 9.12 s set: span#fs-plex.font-source → color rgba(255,248,233,0.2)
- 9.12 s set: div#fo-georgia.font-option → backgroundColor rgba(69,216,110,0.08), color #45d86e
- 9.12 s set: span#fs-georgia.font-source → color rgba(69,216,110,0.5)
- 9.22 s set: div#fo-georgia.font-option → backgroundColor transparent, color rgba(255,248,233,0.5)
- 9.22 s set: span#fs-georgia.font-source → color rgba(255,248,233,0.2)
- 9.22 s set: div#fo-plex.font-option → backgroundColor rgba(69,216,110,0.08), color #45d86e
- 9.22 s set: span#fs-plex.font-source → color rgba(69,216,110,0.5)
- 9.28 s +0.20 s springSoft: div#font-list.clip → opacity 0, scale 0.95, yPercent -50
