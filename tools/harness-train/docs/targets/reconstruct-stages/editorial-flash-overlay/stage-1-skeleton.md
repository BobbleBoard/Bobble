# editorial-flash-overlay: the plan

1920×1080, 4 s.

## Elements (outline; "[text]" marks an element that holds text)

```
div#editorial-flash-overlay
  div#ef-flash
    div#ef-wash.ef-layer
    div#ef-core.ef-layer
    div#ef-sweep.ef-layer
```

## Beats (times rounded to a quarter second; what moves, not by how much)

- 0.00 s–4.00 s: [object Object] — (timing only)
- 2.25 s–2.25 s: div#ef-core.ef-layer — opacity, scale, rotation
- 2.25 s–2.25 s: div#ef-wash.ef-layer — opacity
- 2.25 s–2.25 s: div#ef-sweep.ef-layer — opacity, xPercent, rotation
- 2.25 s–2.50 s: div#ef-wash.ef-layer — opacity
- 2.25 s–2.75 s: div#ef-core.ef-layer — opacity, scale, rotation
- 2.25 s–2.75 s: div#ef-sweep.ef-layer — opacity, xPercent, rotation
