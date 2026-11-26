# main: the plan

1920×1080, 15 s.

## Elements (outline; "[text]" marks an element that holds text)

```
div
  div#title-card
    div#title-label [text]
    div#title-main [text]
    div#title-count [text]
  div#scene1.scene
    div#s1.scene-inner
      div [text]
      div [text]
  div#scene2.scene
    div#s2.scene-inner
      div [text]
      div [text]
  div#info-1.info-bar
    div.info-num [text]
    div.info-name [text]
    div.info-desc [text]
  div#info-2.info-bar
    div.info-num [text]
    div.info-name [text]
    div.info-desc [text]
  div#outro-card
    div#outro-label [text]
    div#outro-main [text]
```

## Beats (times rounded to a quarter second; what moves, not by how much)

- 0.25 s–0.75 s: div#title-label — opacity, y
- 0.50 s–1.00 s: div#title-main — opacity, y
- 1.00 s–1.50 s: div#title-count — opacity
- 2.50 s–2.75 s: div#title-card — opacity
- 3.00 s–3.00 s: div#scene1.scene — opacity, x, y, scale, scaleX, rotation, filter, clipPath, zIndex, skewX
- 3.00 s–3.00 s: div#scene2.scene — opacity, x, y, scale, scaleX, rotation, filter, clipPath, zIndex, skewX
- 3.00 s–3.00 s: div#s1.scene-inner — opacity, x, y, scale, rotation, filter, skewX, scaleX, transformOrigin
- 3.00 s–3.00 s: div#s2.scene-inner — opacity, x, y, scale, rotation, filter, skewX, scaleX, transformOrigin
- 3.25 s–3.50 s: div#info-1.info-bar — opacity
- 4.50 s–5.00 s: div#s1.scene-inner — scale, opacity, filter
- 4.50 s–4.50 s: div#scene2.scene — opacity
- 4.75 s–5.00 s: div#s2.scene-inner — scale, opacity, filter
- 7.00 s–7.25 s: div#info-1.info-bar — opacity
- 7.50 s–7.50 s: div#scene1.scene — opacity, x, y, scale, scaleX, rotation, filter, clipPath, zIndex, skewX
- 7.50 s–7.50 s: div#scene2.scene — opacity, x, y, scale, scaleX, rotation, filter, clipPath, zIndex, skewX
- 7.50 s–7.50 s: div#s1.scene-inner — opacity, x, y, scale, rotation, filter, skewX, scaleX, transformOrigin
- 7.50 s–7.50 s: div#s2.scene-inner — opacity, x, y, scale, rotation, filter, skewX, scaleX, transformOrigin
- 7.75 s–8.00 s: div#info-2.info-bar — opacity
- 9.00 s–9.00 s: div#scene2.scene — opacity, zIndex
- 9.00 s–9.00 s: div#scene1.scene — zIndex, transformOrigin
- 9.00 s–9.50 s: div#s1.scene-inner — scale, opacity
- 9.50 s–9.50 s: div#scene1.scene — zIndex
- 9.50 s–9.50 s: div#scene2.scene — zIndex
- 11.50 s–11.75 s: div#info-2.info-bar — opacity
- 12.00 s–12.00 s: div#scene1.scene — opacity
- 12.00 s–12.00 s: div#scene2.scene — opacity
- 12.00 s–12.50 s: div#outro-card — opacity
- 12.25 s–12.75 s: div#outro-label — opacity
- 12.50 s–13.00 s: div#outro-main — opacity, y
- 14.50 s–14.75 s: div#outro-card — opacity
