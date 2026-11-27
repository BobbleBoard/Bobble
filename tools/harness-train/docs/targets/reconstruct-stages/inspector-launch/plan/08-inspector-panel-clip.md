# div#inspector-panel.clip

On the move: 6.52–11.24 s.
Pictures in that time: frame-13-at-6.75s.png … frame-22-at-11.25s.png (10).

## Elements and text

```
div#inspector-panel.clip
  div.panel-section
    div.panel-label "Document"
    div "Inspector"
    div "#text-layer"
  div.panel-section
    div.panel-label "Layout"
    div.panel-row
      div.panel-field "X 192px"
        span.fl "X"
      div.panel-field "Y 420px"
        span.fl "Y"
    div.panel-row
      div.panel-field "W 1344px"
        span.fl "W"
      div.panel-field "H 156px"
        span.fl "H"
  div.panel-section
    div.panel-label "Color"
    div.panel-row
      div#color-swatch
      span
        span#cl-0 "rgb(255,248,233)"
        span#cl-1 "rgb(142,216,220)"
        span#cl-2 "rgb(76,200,217)"
        span#cl-3 "rgb(25,183,213)"
  div.panel-section
    div.panel-label "Font"
    div#font-display.font-dropdown
      span#fd-inter "Inter"
      span#fd-fraunces "Fraunces"
      span#fd-plex "IBM Plex Mono"
      span#fd-georgia "Georgia"
  div.panel-section
    div.panel-label "Size"
    div#size-field.panel-field
      span.fl "Size"
      span#sv-120 "120px"
      span#sv-sel "120"
      span#sv-caret "|"
      span#sv-3a "3|"
        span "|"
      span#sv-36 "36|"
        span "|"
      span#sv-360 "360px"
      span#sv-4a "4|"
        span "|"
      span#sv-48 "48px"
```

## CSS that touches it (as written)

```css
#inspector-panel { position: absolute; z-index: 5; right: -460px; top: 0; bottom: 0; width: 440px; background: #111b15; border-left: 1px solid rgba(255,248,233,0.08); border-radius: 24px 0 0 24px; padding: 32px 24px; font-size: 13px; color: rgba(255,248,233,0.6); will-change: transform; }
.panel-section { margin-bottom: 24px; padding-bottom: 18px; border-bottom: 1px solid rgba(255,248,233,0.06); }
.panel-label { font-size: 10px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: rgba(255,248,233,0.3); margin-bottom: 10px; }
.panel-row { display: flex; gap: 10px; margin-bottom: 8px; }
.panel-field { flex: 1; padding: 8px 10px; background: rgba(255,248,233,0.04); border: 1px solid rgba(255,248,233,0.08); border-radius: 10px; font-size: 13px; color: rgba(255,248,233,0.7); font-family: "IBM Plex Mono", monospace; }
.panel-field .fl { font-size: 10px; color: rgba(255,248,233,0.3); margin-right: 4px; }
#color-swatch { width: 36px; height: 36px; border-radius: 10px; border: 1px solid rgba(255,248,233,0.12); background: #fff8e9; will-change: background-color; }
.font-dropdown { padding: 8px 12px; background: rgba(255,248,233,0.04); border: 1px solid rgba(255,248,233,0.08); border-radius: 10px; font-size: 13px; color: rgba(255,248,233,0.7); display: flex; justify-content: space-between; align-items: center; }
.font-dropdown::after { content: "v"; font-size: 12px; color: rgba(255,248,233,0.3); }
#size-field { border-color: rgba(255,248,233,0.08); will-change: border-color; }
```

## Moves (start +duration, ease)

- 6.52 s +0.80 s springSoft: div#inspector-panel.clip → right 0
- 7.78 s +0.16 s none: div#color-swatch → backgroundColor #8ed8dc
- 7.78 s set: span#cl-0 → opacity 0
- 7.78 s set: span#cl-1 → opacity 1
- 7.94 s +0.16 s none: div#color-swatch → backgroundColor #4cc8d9
- 7.94 s set: span#cl-1 → opacity 0
- 7.94 s set: span#cl-2 → opacity 1
- 8.10 s +0.14 s none: div#color-swatch → backgroundColor #19b7d5
- 8.10 s set: span#cl-2 → opacity 0
- 8.10 s set: span#cl-3 → opacity 1
- 8.69 s set: span#fd-inter → opacity 0
- 8.69 s set: span#fd-fraunces → opacity 1
- 8.90 s set: span#fd-fraunces → opacity 0
- 8.90 s set: span#fd-plex → opacity 1
- 9.12 s set: span#fd-plex → opacity 0
- 9.12 s set: span#fd-georgia → opacity 1
- 9.22 s set: span#fd-georgia → opacity 0
- 9.22 s set: span#fd-plex → opacity 1
- 9.71 s +0.01 s custom: div#size-field.panel-field → borderColor rgba(25,183,213,0.5)
- 9.78 s set: span#sv-120 → opacity 0
- 9.78 s set: span#sv-sel → opacity 1
- 9.91 s set: span#sv-sel → opacity 0
- 9.91 s set: span#sv-caret → opacity 1
- 9.98 s set: span#sv-caret → opacity 0
- 9.98 s set: span#sv-4a → opacity 1
- 10.08 s set: span#sv-4a → opacity 0
- 10.08 s set: span#sv-48 → opacity 1
- 10.31 s set: span#sv-48 → opacity 0
- 10.31 s set: span#sv-caret → opacity 1
- 10.38 s set: span#sv-caret → opacity 0
- 10.38 s set: span#sv-3a → opacity 1
- 10.48 s set: span#sv-3a → opacity 0
- 10.48 s set: span#sv-36 → opacity 1
- 10.58 s set: span#sv-36 → opacity 0
- 10.58 s set: span#sv-360 → opacity 1
- 10.74 s +0.01 s custom: div#size-field.panel-field → borderColor rgba(255,248,233,0.08)
- 10.74 s +0.50 s springSoft: div#inspector-panel.clip → right -460
