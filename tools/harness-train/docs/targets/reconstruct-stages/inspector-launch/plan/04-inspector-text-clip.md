# div#inspector-text.clip

On the move: 2.08–5.43 s, 6.52–11.32 s.
Pictures in that time: frame-04-at-2.25s.png … frame-22-at-11.25s.png (17).

## Elements and text

```
div#inspector-text.clip
  span#l-I.letter "I"
  span#l-n.letter "n"
  span#l-s.letter "s"
  span#l-p.letter "p"
  span#l-e.letter "e"
  span#l-c.letter "c"
  span#l-t.letter "t"
  span#l-o.letter "o"
  span#l-r.letter "r"
```

## CSS that touches it (as written)

```css
#inspector-text { position: absolute; z-index: 2; left: 50%; top: 50%; white-space: nowrap; font-size: 120px; font-weight: 900; letter-spacing: -0.035em; color: #fff8e9; will-change: transform, filter, opacity; opacity: 0; }
#inspector-text .letter { display: inline-block; position: relative; will-change: transform, filter, opacity, color, font-family, font-size; }
```

## Moves (start +duration, ease)

- 2.08 s set: div#inspector-text.clip → opacity 1, xPercent -50, yPercent -50, x 435, y 40
- 2.17 s, then every 0.067 s ×9 +0.83 s springHeavy: span#l-I.letter, span#l-n.letter, span#l-s.letter, span#l-p.letter … span#l-r.letter from opacity 0, x 40, filter blur(4px) to opacity 1, x 0, filter blur(0px)
- 4.43 s +1.00 s springHeavy: div#inspector-text.clip → fontSize 180px, xPercent -50, yPercent -50, x 0, y 40
- 6.52 s +0.66 s springSoft: div#inspector-text.clip → x -90
- 7.78 s +0.16 s none: span#l-t.letter → color #8ed8dc
- 7.94 s +0.16 s none: span#l-t.letter → color #4cc8d9
- 8.10 s +0.14 s none: span#l-t.letter → color #19b7d5
- 8.69 s +0.01 s custom: span#l-t.letter → fontFamily Fraunces, Georgia, serif
- 8.90 s +0.01 s custom: span#l-t.letter → fontFamily 'IBM Plex Mono', monospace
- 9.12 s +0.01 s custom: span#l-t.letter → fontFamily Georgia, serif
- 9.22 s +0.01 s custom: span#l-t.letter → fontFamily 'IBM Plex Mono', monospace
- 9.98 s +0.06 s none: span#l-t.letter → scale 0.33
- 10.08 s +0.12 s springHeavy: span#l-t.letter → scale 0.4
- 10.38 s +0.06 s none: span#l-t.letter → scale 0.25
- 10.58 s +0.15 s springHeavy: span#l-t.letter → scale 3
- 10.74 s +0.58 s springSoft: div#inspector-text.clip → xPercent -50, yPercent -50, x -2000, filter blur(8px)
