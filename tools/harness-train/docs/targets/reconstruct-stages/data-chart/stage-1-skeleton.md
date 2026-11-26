# data-chart: the plan

1920×1080, 15 s.

## Elements (outline; "[text]" marks an element that holds text)

```
div#data-chart
  div.chart-container
    div.header
      h1.headline [text]
      p.subtitle [text]
      div.key
        div.key-item
          div.key-box.revenue-box
          span.key-text [text]
        div.key-item
          div.key-line.conversion-line
          span.key-text [text]
    svg.chart-svg viewBox=0 0 1600 700
      g.gridlines
        line.grid-line
        line.grid-line
        line.grid-line
        line.grid-line
        line.grid-line
      g.x-axis-labels
        text.axis-label [text]
        text.axis-label [text]
        text.axis-label [text]
        text.axis-label [text]
        text.axis-label [text]
        text.axis-label [text]
      g.bars-group
        rect.bar
        rect.bar
        rect.bar
        rect.bar
        rect.bar
        rect.bar
      g.bar-labels-group
        text.bar-label [text]
        text.bar-label [text]
        text.bar-label [text]
        text.bar-label [text]
        text.bar-label [text]
        text.bar-label [text]
      g.line-group
        path.conversion-path
        circle.line-dot
      g.line-labels-group
        text.line-label [text]
        text.line-label [text]
        text.line-label [text]
        text.line-label [text]
        text.line-label [text]
        text.line-label [text]
      line
    div.source [text]
```

## Beats (times rounded to a quarter second; what moves, not by how much)

- 0.00 s–1.25 s: h1.headline — clipPath
- 0.25 s–1.50 s: p.subtitle — clipPath
- 0.50 s–2.00 s: line.grid-line — opacity
- 1.00 s–1.50 s: div.key — opacity
- 1.50 s–2.25 s: rect.bar — attr
- 2.00 s–2.75 s: rect.bar — attr
- 2.25 s–2.50 s: text.bar-label — opacity
- 2.50 s–3.25 s: rect.bar — attr
- 2.75 s–3.00 s: text.bar-label — opacity
- 3.00 s–3.75 s: rect.bar — attr
- 3.25 s–3.50 s: text.bar-label — opacity
- 3.50 s–4.25 s: rect.bar — attr
- 3.75 s–4.00 s: text.bar-label — opacity
- 4.00 s–4.75 s: rect.bar — attr
- 4.25 s–4.50 s: text.bar-label — opacity
- 4.50 s–7.50 s: path.conversion-path — strokeDashoffset
- 4.50 s–4.50 s: circle.line-dot — opacity, attr
- 4.50 s–5.00 s: circle.line-dot — attr
- 4.75 s–4.75 s: text.line-label — opacity
- 4.75 s–5.50 s: [object Object] — val
- 4.75 s–5.00 s: text.bar-label — opacity
- 5.00 s–5.75 s: circle.line-dot — attr
- 5.25 s–5.50 s: text.line-label — opacity
- 5.25 s–6.00 s: [object Object] — val
- 5.75 s–6.25 s: circle.line-dot — attr
- 6.00 s–6.00 s: text.line-label — opacity
- 6.00 s–6.75 s: [object Object] — val
- 6.25 s–7.00 s: circle.line-dot — attr
- 6.50 s–6.50 s: text.line-label — opacity
- 6.50 s–7.25 s: [object Object] — val
- 7.00 s–7.50 s: circle.line-dot — attr
- 7.00 s–7.25 s: text.line-label — opacity
- 7.00 s–8.00 s: [object Object] — val
- 7.75 s–7.75 s: text.line-label — opacity
- 7.75 s–8.50 s: [object Object] — val
- 9.00 s–9.50 s: div.source — opacity
