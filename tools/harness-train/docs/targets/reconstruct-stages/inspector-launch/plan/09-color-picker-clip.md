# div#color-picker.clip

On the move: 7.32–8.38 s.
Pictures in that time: frame-14-at-7.25s.png, frame-15-at-7.75s.png, frame-16-at-8.25s.png.

## Elements and text

```
div#color-picker.clip
  div "Stroke color"
  div.picker-gradient
    div#picker-circle
  div.hue-bar
    div#hue-thumb
  div "HEX"
  div.hex-field
    span#hx-0 "#FFF8E9"
    span#hx-1 "#8ED8DC"
    span#hx-2 "#4CC8D9"
    span#hx-3 "#19B7D5"
```

## CSS that touches it (as written)

```css
#color-picker { position: absolute; z-index: 6; right: 460px; top: 50%; width: 280px; background: #0a0a0a; border: 1px solid rgba(255,248,233,0.1); border-radius: 18px; padding: 22px; opacity: 0; will-change: transform, opacity; }
.picker-gradient { width: 100%; height: 120px; border-radius: 10px; background: linear-gradient(to bottom, transparent, black), linear-gradient(to right, white, #19b7d5); margin-bottom: 14px; border: 1px solid rgba(255,248,233,0.08); position: relative; }
#picker-circle { position: absolute; left: 18%; top: 12%; width: 16px; height: 16px; border-radius: 50%; border: 2px solid white; box-shadow: 0 0 4px rgba(0,0,0,0.5); }
.hue-bar { height: 14px; border-radius: 7px; background: linear-gradient(to right, red, yellow, lime, cyan, blue, magenta, red); margin-bottom: 14px; position: relative; }
#hue-thumb { position: absolute; left: 53%; top: -3px; width: 20px; height: 20px; border-radius: 50%; background: #19b7d5; border: 2px solid white; box-shadow: 0 0 4px rgba(0,0,0,0.5); transform: translateX(-50%); }
.hex-field { padding: 10px 12px; background: rgba(255,248,233,0.04); border: 1px solid rgba(255,248,233,0.08); border-radius: 10px; font-family: "IBM Plex Mono", monospace; font-size: 15px; color: rgba(255,248,233,0.8); }
```

## Moves (start +duration, ease)

- 7.32 s set: div#color-picker.clip → yPercent -50, scale 0.9
- 7.45 s +0.34 s springSoft: div#color-picker.clip → opacity 1, scale 1, yPercent -50
- 7.58 s +0.20 s springSoft: div#picker-circle → left 22%, top 18%
- 7.78 s +0.46 s springSoft: div#picker-circle → left 78%, top 28%
- 7.78 s set: span#hx-0 → opacity 0
- 7.78 s set: span#hx-1 → opacity 1
- 7.78 s +0.46 s springSoft: div#hue-thumb → left 53%, backgroundColor #19b7d5
- 7.94 s set: span#hx-1 → opacity 0
- 7.94 s set: span#hx-2 → opacity 1
- 8.10 s set: span#hx-2 → opacity 0
- 8.10 s set: span#hx-3 → opacity 1
- 8.18 s +0.20 s springSoft: div#color-picker.clip → opacity 0, scale 0.9, yPercent -50
