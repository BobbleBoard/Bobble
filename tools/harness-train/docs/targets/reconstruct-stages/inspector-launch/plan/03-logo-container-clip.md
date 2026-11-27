# div#logo-container.clip

On the move: 0.00–2.25 s, 3.75–4.58 s.
Pictures in that time: frame-00-at-0.25s.png, frame-01-at-0.75s.png, frame-02-at-1.25s.png, frame-03-at-1.75s.png, frame-04-at-2.25s.png, frame-07-at-3.75s.png, frame-08-at-4.25s.png, frame-09-at-4.75s.png.

## Elements and text

```
div#logo-container.clip
  img src=assets/hf-logo.svg
```

## CSS that touches it (as written)

```css
#logo-container { position: absolute; z-index: 2; left: 50%; top: 50%; will-change: transform, filter, opacity; }
#logo-container img { width: 1225px; height: auto; display: block; }
```

## Moves (start +duration, ease)

- 0.00 s set: div#logo-container.clip → xPercent -50, yPercent -50, scale 0.05, opacity 0, filter blur(16px)
- 0.42 s +0.08 s none: div#logo-container.clip → opacity 0.3
- 0.42 s +0.68 s springHard: div#logo-container.clip → xPercent -50, yPercent -50, scale 1, opacity 1, filter blur(0px)
- 0.67 s +0.13 s none: div#logo-container.clip from filter blur(0px) to filter blur(0px) drop-shadow(3px 0 0 rgba(25,183,213,0.4)) drop-shadow(-3px 0 0 rgba(217,119,87,0.3))
- 0.80 s +0.25 s springSoft: div#logo-container.clip → filter blur(0px)
- 0.92 s +1.33 s springSoft: div#logo-container.clip → xPercent -50, yPercent -50, scale 0.57, x -435
- 3.75 s +0.83 s springSoft: div#logo-container.clip → xPercent -50, yPercent -50, x -1200, opacity 0, filter blur(12px)
