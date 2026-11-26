# main: the plan

1920×1080, 11 s.

## Elements (outline; "[text]" marks an element that holds text)

```
div#composition
  div#title-card
    div.category [text]
    div.subtitle [text]
  div#scene1.scene
    div#s1.scene-inner
      div.big-text [text]
      div.label [text]
  div#scene2.scene
    div#s2.scene-inner
      div.big-text [text]
      div.label [text]
  div#info-bar
    span#info-text [text]
  div#outro-card
    div.category [text]
```

## Beats (times rounded to a quarter second; what moves, not by how much)

- 0.00 s–0.00 s: div#title-card — opacity
- 2.50 s–3.00 s: div#title-card — opacity
- 3.00 s–3.00 s: div#scene1.scene — opacity, x, y, scale, scaleX, rotation, rotationY, filter, clipPath, zIndex, skewX
- 3.00 s–3.00 s: div#scene2.scene — opacity, x, y, scale, scaleX, rotation, rotationY, filter, clipPath, zIndex, skewX
- 3.00 s–3.00 s: div#s1.scene-inner — opacity, x, y, scale, rotation, rotationY, filter, skewX, clipPath
- 3.00 s–3.00 s: div#s2.scene-inner — opacity, x, y, scale, rotation, rotationY, filter, skewX, clipPath
- 3.00 s–3.00 s: span#info-text — textContent
- 3.00 s–3.25 s: div#info-bar — opacity
- 4.50 s–4.50 s: div#scene2.scene — opacity
- 4.50 s–4.50 s: div#s2.scene-inner — rotationY
- 4.50 s–5.00 s: div#s1.scene-inner — rotationY
- 4.50 s–5.00 s: div#s2.scene-inner — rotationY
- 5.25 s–5.25 s: div#scene1.scene — opacity
- 6.00 s–6.25 s: div#info-bar — opacity
- 6.50 s–6.50 s: div#outro-card — opacity
- 9.00 s–9.50 s: div#outro-card — opacity
