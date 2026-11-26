# ai-answer-rank: the plan

1080×1080, 9 s.

## Elements (outline; "[text]" marks an element that holds text)

```
div#aar-root
  section#aar-scene.clip
    div#aar-card.aar-hidden
      div#aar-bubble.aar-hidden
        span#aar-sizer [text]
        div#aar-typing
          span#aar-typed
          span#aar-caret
      div#aar-answer
        div#aar-thinking.aar-hidden
          div.aar-dot
          div.aar-dot
          div.aar-dot
        div#aar-lead
          svg#aar-star.aar-hidden viewBox=0 0 24 24
            path
          span#aar-lead-text
            span.aar-w [text]
            span.aar-w [text]
            span.aar-w [text]
            span.aar-w [text]
            span.aar-w [text]
        div#aar-list
          div#aar-rank-1.aar-rank.aar-hidden [text]
          div#aar-rank-2.aar-rank.aar-hidden [text]
          div#aar-rank-3.aar-rank.aar-hidden [text]
          div#aar-row-a.aar-row.aar-hidden
            div.aar-tile
              span.aar-mono [text]
            div.aar-meta
              div.aar-name [text]
              div.aar-skel
          div#aar-row-b.aar-row.aar-hidden
            div.aar-tile
              span.aar-mono [text]
            div.aar-meta
              div.aar-name [text]
              div.aar-skel
          div#aar-row-c.aar-row.aar-hidden
            div.aar-tile
              span.aar-mono [text]
            div.aar-meta
              div.aar-name [text]
              div.aar-skel
          div#aar-row-brand.aar-row.aar-hidden
            div#aar-hl.aar-hl.aar-hidden
            div.aar-tile
              div#aar-tile-accent.aar-tile-accent.aar-hidden
              span.aar-mono [text]
            div.aar-meta
              div.aar-name [text]
              div.aar-skel
            svg#aar-check.aar-hidden viewBox=0 0 56 56
              circle
              path#aar-check-path
```

## Beats (times rounded to a quarter second; what moves, not by how much)

- 0.00 s–0.00 s: span#aar-typed — textContent
- 0.00 s–0.00 s: span#aar-caret — autoAlpha
- 0.00 s–0.75 s: div#aar-card.aar-hidden — autoAlpha, y
- 0.50 s–0.75 s: div#aar-bubble.aar-hidden — autoAlpha, scale
- 0.75 s–0.75 s: span#aar-caret — autoAlpha
- 0.75 s–0.75 s: span#aar-typed — textContent
- 0.75 s–0.75 s: span#aar-typed — textContent
- 1.00 s–1.00 s: span#aar-typed — textContent
- 1.00 s–1.00 s: span#aar-typed — textContent
- 1.00 s–1.00 s: span#aar-typed — textContent
- 1.00 s–1.00 s: span#aar-typed — textContent
- 1.00 s–1.00 s: span#aar-typed — textContent
- 1.25 s–1.25 s: span#aar-typed — textContent
- 1.25 s–1.25 s: span#aar-typed — textContent
- 1.25 s–1.25 s: span#aar-typed — textContent
- 1.25 s–1.25 s: span#aar-typed — textContent
- 1.25 s–1.25 s: span#aar-typed — textContent
- 1.50 s–1.50 s: span#aar-typed — textContent
- 1.50 s–1.50 s: span#aar-typed — textContent
- 1.50 s–1.50 s: span#aar-typed — textContent
- 1.50 s–1.50 s: span#aar-typed — textContent
- 1.50 s–1.50 s: span#aar-typed — textContent
- 1.50 s–1.50 s: span#aar-typed — textContent
- 1.75 s–1.75 s: span#aar-typed — textContent
- 1.75 s–1.75 s: span#aar-typed — textContent
- 1.75 s–1.75 s: span#aar-typed — textContent
- 1.75 s–1.75 s: span#aar-typed — textContent
- 1.75 s–1.75 s: span#aar-typed — textContent
- 2.00 s–2.00 s: span#aar-typed — textContent
- 2.00 s–2.00 s: span#aar-typed — textContent
- 2.00 s–2.00 s: span#aar-typed — textContent
- 2.00 s–2.00 s: span#aar-typed — textContent
- 2.00 s–2.00 s: span#aar-typed — textContent
- 2.00 s–2.00 s: span#aar-typed — textContent
- 2.25 s–2.25 s: span#aar-typed — textContent
- 2.25 s–2.25 s: span#aar-typed — textContent
- 2.25 s–2.25 s: span#aar-typed — textContent
- 2.25 s–2.25 s: span#aar-typed — textContent
- 2.25 s–2.25 s: span#aar-typed — textContent
- 2.50 s–2.50 s: span#aar-typed — textContent
- 2.50 s–2.50 s: span#aar-typed — textContent
- 2.50 s–2.50 s: span#aar-typed — textContent
- 2.75 s–2.75 s: span#aar-caret — autoAlpha
- 3.00 s–3.00 s: div#aar-thinking.aar-hidden — autoAlpha
- 3.00 s–3.25 s: div.aar-dot — y
- 3.25 s–3.25 s: div.aar-dot — y
- 3.25 s–3.25 s: div.aar-dot — y
- 3.25 s–3.25 s: div.aar-dot — y
- 3.25 s–3.50 s: div.aar-dot — y
- 3.25 s–3.50 s: div.aar-dot — y
- 3.50 s–3.50 s: div.aar-dot — y
- 3.50 s–3.50 s: div.aar-dot — y
- 3.50 s–3.75 s: div.aar-dot — y
- 3.50 s–3.75 s: div.aar-dot — y
- 3.50 s–3.75 s: div.aar-dot — y
- 3.75 s–3.75 s: div.aar-dot — y
- 3.75 s–3.75 s: div#aar-thinking.aar-hidden — autoAlpha
- 3.75 s–4.25 s: svg#aar-star.aar-hidden — autoAlpha, scale, rotation
- 4.00 s–4.00 s: span.aar-w — opacity
- 4.00 s–4.00 s: span.aar-w — opacity
- 4.00 s–4.00 s: span.aar-w — opacity
- 4.25 s–4.25 s: span.aar-w — opacity
- 4.25 s–4.25 s: span.aar-w — opacity
- 4.50 s–4.75 s: div#aar-rank-1.aar-rank.aar-hidden — autoAlpha
- 4.50 s–4.75 s: div#aar-row-a.aar-row.aar-hidden — autoAlpha, y
- 4.50 s–4.75 s: div#aar-rank-2.aar-rank.aar-hidden — autoAlpha
- 4.50 s–5.00 s: div#aar-row-b.aar-row.aar-hidden — autoAlpha, y
- 4.75 s–5.00 s: div#aar-rank-3.aar-rank.aar-hidden — autoAlpha
- 4.75 s–5.25 s: div#aar-row-c.aar-row.aar-hidden — autoAlpha, y
- 6.25 s–6.75 s: div#aar-row-a.aar-row.aar-hidden — y
- 6.25 s–6.75 s: div#aar-row-b.aar-row.aar-hidden — y
- 6.25 s–6.75 s: div#aar-row-c.aar-row.aar-hidden — y
- 6.25 s–6.75 s: div#aar-row-c.aar-row.aar-hidden — autoAlpha
- 6.50 s–7.00 s: div#aar-row-brand.aar-row.aar-hidden — autoAlpha, x
- 7.00 s–7.25 s: div#aar-hl.aar-hl.aar-hidden — autoAlpha
- 7.00 s–7.25 s: div#aar-tile-accent.aar-tile-accent.aar-hidden — autoAlpha
- 7.00 s–7.50 s: svg#aar-check.aar-hidden — autoAlpha, scale
- 7.25 s–7.50 s: path#aar-check-path — strokeDashoffset
- 9.00 s–9.00 s: [object Object] — (timing only)
