# div#mag-glass.clip

On the move: 2.75–4.35 s.
Pictures in that time: frame-05-at-2.75s.png, frame-06-at-3.25s.png, frame-07-at-3.75s.png, frame-08-at-4.25s.png.

## Elements and text

```
div#mag-glass.clip
  div#mag-text-clone "Inspector"
  div#mag-overlay
  div#mag-ring
  div#mag-handle
```

## CSS that touches it (as written)

```css
#mag-glass { position: absolute; z-index: 3; width: 220px; height: 220px; border-radius: 50%; overflow: hidden; background: radial-gradient(circle, rgba(69,216,110,0.18) 1.2px, transparent 1.2px), radial-gradient(circle, rgba(25,183,213,0.12) 1px, transparent 1px), radial-gradient(circle at 30% 40%, rgba(69,216,110,0.06), transparent 60%), #080f0b; background-size: 10px 10px, 14px 14px, 100% 100%, 100% 100%; background-position: 0 0, 5px 5px, 0 0, 0 0; will-change: transform, opacity; opacity: 0; pointer-events: none; }
#mag-text-clone { position: absolute; font-family: Inter, ui-sans-serif, system-ui, sans-serif; font-weight: 800; font-size: 288px; color: #fff8e9; white-space: nowrap; z-index: 1; }
#mag-overlay { position: absolute; inset: 0; border-radius: 50%; pointer-events: none; z-index: 2; background: radial-gradient(circle at 32% 28%, rgba(255,255,255,0.22), transparent 45%), radial-gradient(circle at 22% 18%, rgba(255,255,255,0.35), transparent 12%), radial-gradient(circle at center, transparent 65%, rgba(0,0,0,0.4) 100%); box-shadow: inset 0 0 0 3px rgba(255,248,233,0.55), inset 0 0 0 5px rgba(7,16,12,0.5), inset 0 0 1px 6px rgba(4,8,6,0.3), 0 16px 50px rgba(0,0,0,0.5); }
#mag-ring { position: absolute; inset: -1px; border-radius: 50%; border: 4px solid rgba(255,248,233,0.6); pointer-events: none; z-index: 3; }
#mag-handle { position: absolute; bottom: -32px; right: -32px; width: 12px; height: 48px; background: rgba(255,248,233,0.55); border-radius: 6px; transform: rotate(-45deg); transform-origin: top center; z-index: 4; }
```

## Moves (start +duration, ease)

- 2.75 s set: div#mag-glass.clip → left 90%, top 54%, xPercent -50, yPercent -50, scale 0, opacity 1
- 2.75 s set: div#mag-text-clone → x -1342, y -72.88
- 2.75 s +0.40 s springSoft: div#mag-glass.clip → scale 1, xPercent -50, yPercent -50
- 2.89 s +1.06 s default: div#mag-glass.clip → 
- 2.89 s +1.06 s default: div#mag-text-clone → 
- 3.95 s +0.40 s power2.in: div#mag-glass.clip → top 120%, scale 0.3, opacity 0
