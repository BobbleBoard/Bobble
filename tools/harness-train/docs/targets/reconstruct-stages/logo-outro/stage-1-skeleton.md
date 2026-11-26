# logo-outro: the plan

1920×1080, 6 s.

## Elements (outline; "[text]" marks an element that holds text)

```
div#logo-outro
  div.canvas
    div.logo-glow
    div.logo-container
      svg.logo-svg viewBox=0 0 160 240
        path.logo-piece.logo-tl
        path.logo-piece.logo-tr
        path.logo-piece.logo-ml
        circle.logo-piece.logo-mr
        path.logo-piece.logo-bl
    div.text-container
      div.tagline [text]
      div.url-pill
        span.url-text [text]
```

## Beats (times rounded to a quarter second; what moves, not by how much)

- 0.00 s–1.25 s: path.logo-piece.logo-tl — x, opacity
- 0.00 s–1.25 s: path.logo-piece.logo-tr — x, opacity
- 0.25 s–1.25 s: path.logo-piece.logo-ml — x, opacity
- 0.25 s–1.50 s: circle.logo-piece.logo-mr — x, opacity
- 0.25 s–1.50 s: path.logo-piece.logo-bl — x, opacity
- 1.25 s–1.75 s: path.logo-piece.logo-tl, path.logo-piece.logo-tr, path.logo-piece.logo-ml, circle.logo-piece.logo-mr, path.logo-piece.logo-bl — scale
- 1.25 s–1.50 s: div.logo-glow — opacity, scale
- 1.50 s–2.00 s: path.logo-piece.logo-tl, path.logo-piece.logo-tr, path.logo-piece.logo-ml, circle.logo-piece.logo-mr, path.logo-piece.logo-bl — scale
- 1.50 s–2.75 s: div.logo-glow — opacity, scale
- 2.00 s–3.00 s: div.tagline — opacity, y
- 2.50 s–3.25 s: div.url-pill — opacity, y
