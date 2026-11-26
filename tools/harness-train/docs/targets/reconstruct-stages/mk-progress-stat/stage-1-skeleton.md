# mk-progress-stat: the plan

1920×1080, 7 s.

## Elements (outline; "[text]" marks an element that holds text)

```
div#mk-ps-root
  div#mk-ps-group
    div#mk-ps-num [text]
    div#mk-ps-label [text]
    div#mk-ps-track
      div#mk-ps-fill
    div#mk-ps-caption [text]
  div#mk-ps-drv.clip
```

## Beats (times rounded to a quarter second; what moves, not by how much)

- 0.25 s–1.00 s: div#mk-ps-group — opacity, y
- 0.50 s–2.00 s: [object Object] — v
- 0.50 s–2.00 s: div#mk-ps-fill — scaleX
- 6.50 s–7.00 s: div#mk-ps-group — opacity, y
- 7.00 s–7.00 s: div#mk-ps-root — visibility
