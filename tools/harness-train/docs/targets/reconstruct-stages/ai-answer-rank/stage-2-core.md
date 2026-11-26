# ai-answer-rank: the core

## Layout and colour (the finished CSS, without its finishing touches)

```css
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}
html,
      body {
  width: 1080px;
  height: 1080px;
  overflow: hidden;
  background: #efefee;
}
#aar-root {
  position: relative;
  width: 1080px;
  height: 1080px;
  overflow: hidden;
  background: color-mix(in srgb, var(--aar-ink) 6%, var(--aar-ground));
  color: var(--aar-ink);
  font-family: Inter, ui-sans-serif, system-ui, sans-serif;
}
#aar-scene {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}
#aar-card {
  width: 920px;
  padding: 56px 56px 16px;
  border-radius: 44px;
  background: var(--aar-ground);
  border: 1px solid var(--aar-hair);
  display: flex;
  flex-direction: column;
}
#aar-bubble {
  position: relative;
  align-self: flex-end;
  max-width: 720px;
  padding: 24px 32px;
  border-radius: 32px 32px 10px 32px;
  background: var(--aar-l4);
  font-size: 32px;
  line-height: 44px;
  transform-origin: 100% 100%;
}
#aar-typing {
  position: absolute;
  left: 32px;
  right: 32px;
  top: 24px;
}
#aar-caret {
  display: inline-block;
  width: 3px;
  height: 34px;
  margin-left: 2px;
  border-radius: 2px;
  background: var(--aar-ink);
}
#aar-answer {
  position: relative;
  margin-top: 48px;
}
#aar-lead {
  display: flex;
  align-items: center;
  gap: 16px;
  height: 48px;
  font-size: 34px;
  font-weight: 600;
}
#aar-star {
  flex: 0 0 auto;
  width: 30px;
  height: 30px;
}
#aar-star path {
  fill: var(--aar-ink);
}
.aar-w {
  opacity: 0;
}
#aar-thinking {
  position: absolute;
  left: 4px;
  top: 17px;
  display: flex;
  gap: 10px;
}
.aar-dot {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--aar-l2);
}
#aar-list {
  position: relative;
  height: 448px;
  margin-top: 28px;
  overflow: hidden;
  mask-image: linear-gradient(to bottom, #000 408px, transparent 448px);
}
.aar-rank {
  position: absolute;
  left: 0;
  width: 44px;
  height: 124px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 30px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--aar-l1);
}
.aar-row {
  position: absolute;
  left: 68px;
  right: 0;
  height: 124px;
  display: flex;
  align-items: center;
  gap: 26px;
  padding: 0 28px;
  border-radius: 28px;
  border: 1.5px solid var(--aar-hair);
}
.aar-hl {
  position: absolute;
  inset: -1.5px;
  border-radius: 28px;
  border: 3px solid var(--aar-accent);
  background: color-mix(in srgb, var(--aar-accent) 9%, transparent);
}
.aar-tile {
  position: relative;
  flex: 0 0 auto;
  width: 68px;
  height: 68px;
  border-radius: 18px;
  background: var(--aar-l1);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.aar-tile-accent {
  position: absolute;
  inset: 0;
  background: var(--aar-accent);
}
.aar-mono {
  position: relative;
  color: var(--aar-ground);
  font-size: 26px;
  font-weight: 700;
}
.aar-meta {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
}
.aar-name {
  font-size: 36px;
  font-weight: 600;
  line-height: 44px;
  overflow: hidden;
}
.aar-skel {
  height: 12px;
  margin-top: 12px;
  border-radius: 6px;
  background: var(--aar-l3);
}
#aar-check {
  position: relative;
  flex: 0 0 auto;
  width: 56px;
  height: 56px;
}
#aar-check circle {
  fill: var(--aar-accent);
}
#aar-check-path {
  fill: none;
  stroke: var(--aar-ground);
  stroke-width: 5;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.aar-hidden {
  opacity: 0;
}
```

## Text

- span#aar-sizer: "What's the best CRM for a small team?"
- span.aar-w: "Here"
- span.aar-w: "are"
- span.aar-w: "the"
- span.aar-w: "top"
- span.aar-w: "picks:"
- div#aar-rank-1.aar-rank.aar-hidden: "1"
- div#aar-rank-2.aar-rank.aar-hidden: "2"
- div#aar-rank-3.aar-rank.aar-hidden: "3"
- span.aar-mono: "BA"
- div.aar-name: "Brand A"
- span.aar-mono: "BB"
- div.aar-name: "Brand B"
- span.aar-mono: "BC"
- div.aar-name: "Brand C"
- span.aar-mono: "YB"
- div.aar-name: "Your brand"

## Shapes

- path: {"d":"M12 0 C12.9 7 17 11.1 24 12 C17 12.9 12.9 17 12 24 C11.1 17 7 12.9 0 12 C7 11.1 11.1 7 12 0 Z"}
- circle: {"cx":"28","cy":"28","r":"28"}
- path#aar-check-path: {"id":"aar-check-path","d":"M17 29 L24.5 36.5 L39 21","style":"stroke-dasharray: 31.8316; stroke-dashoffset: 32px;"}

## Timeline (exact)

- 0.00 s +0.00 s, custom: span#aar-typed → {"textContent":""}
- 0.00 s +0.00 s, custom: span#aar-caret → {"autoAlpha":0}
- 0.10 s +0.60 s, power3.out: div#aar-card.aar-hidden → {"autoAlpha":1,"y":0} (from {"autoAlpha":0,"y":40})
- 0.50 s +0.30 s, back.out(1.6): div#aar-bubble.aar-hidden → {"autoAlpha":1,"scale":1} (from {"autoAlpha":0,"scale":0.9})
- 0.65 s +0.00 s, custom: span#aar-caret → {"autoAlpha":1}
- 0.80 s +0.00 s, custom: span#aar-typed → {"textContent":"W"}
- 0.83 s +0.00 s, custom: span#aar-typed → {"textContent":"Wh"}
- 0.90 s +0.00 s, custom: span#aar-typed → {"textContent":"Wha"}
- 0.94 s +0.00 s, custom: span#aar-typed → {"textContent":"What"}
- 0.96 s +0.00 s, custom: span#aar-typed → {"textContent":"What'"}
- 1.02 s +0.00 s, custom: span#aar-typed → {"textContent":"What's"}
- 1.06 s +0.00 s, custom: span#aar-typed → {"textContent":"What's "}
- 1.14 s +0.00 s, custom: span#aar-typed → {"textContent":"What's t"}
- 1.17 s +0.00 s, custom: span#aar-typed → {"textContent":"What's th"}
- 1.22 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the"}
- 1.26 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the "}
- 1.32 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the b"}
- 1.38 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the be"}
- 1.41 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the bes"}
- 1.47 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best"}
- 1.51 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best "}
- 1.54 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best C"}
- 1.59 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best CR"}
- 1.64 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best CRM"}
- 1.71 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best CRM "}
- 1.75 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best CRM f"}
- 1.79 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best CRM fo"}
- 1.83 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best CRM for"}
- 1.90 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best CRM for "}
- 1.95 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best CRM for a"}
- 1.99 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best CRM for a "}
- 2.04 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best CRM for a s"}
- 2.08 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best CRM for a sm"}
- 2.12 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best CRM for a sma"}
- 2.17 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best CRM for a smal"}
- 2.21 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best CRM for a small"}
- 2.29 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best CRM for a small "}
- 2.32 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best CRM for a small t"}
- 2.37 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best CRM for a small te"}
- 2.41 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best CRM for a small tea"}
- 2.48 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best CRM for a small team"}
- 2.52 s +0.00 s, custom: span#aar-typed → {"textContent":"What's the best CRM for a small team?"}
- 2.76 s +0.00 s, custom: span#aar-caret → {"autoAlpha":0}
- 2.96 s +0.15 s, none: div#aar-thinking.aar-hidden → {"autoAlpha":1} (from {"autoAlpha":0})
- 3.06 s +0.14 s, sine.out: div.aar-dot → {"y":-9}
- 3.14 s +0.14 s, sine.out: div.aar-dot → {"y":-9}
- 3.20 s +0.14 s, sine.in: div.aar-dot → {"y":0}
- 3.22 s +0.14 s, sine.out: div.aar-dot → {"y":-9}
- 3.28 s +0.14 s, sine.in: div.aar-dot → {"y":0}
- 3.36 s +0.14 s, sine.in: div.aar-dot → {"y":0}
- 3.38 s +0.14 s, sine.out: div.aar-dot → {"y":-9}
- 3.46 s +0.14 s, sine.out: div.aar-dot → {"y":-9}
- 3.52 s +0.14 s, sine.in: div.aar-dot → {"y":0}
- 3.54 s +0.14 s, sine.out: div.aar-dot → {"y":-9}
- 3.60 s +0.14 s, sine.in: div.aar-dot → {"y":0}
- 3.68 s +0.14 s, sine.in: div.aar-dot → {"y":0}
- 3.69 s +0.12 s, none: div#aar-thinking.aar-hidden → {"autoAlpha":0}
- 3.81 s +0.45 s, back.out(2): svg#aar-star.aar-hidden → {"autoAlpha":1,"scale":1,"rotation":0} (from {"autoAlpha":0,"scale":0.3,"rotation":-90})
- 3.93 s +0.00 s, custom: span.aar-w → {"opacity":1}
- 4.00 s +0.00 s, custom: span.aar-w → {"opacity":1}
- 4.07 s +0.00 s, custom: span.aar-w → {"opacity":1}
- 4.14 s +0.00 s, custom: span.aar-w → {"opacity":1}
- 4.21 s +0.00 s, custom: span.aar-w → {"opacity":1}
- 4.41 s +0.30 s, none: div#aar-rank-1.aar-rank.aar-hidden → {"autoAlpha":1} (from {"autoAlpha":0})
- 4.41 s +0.45 s, power3.out: div#aar-row-a.aar-row.aar-hidden → {"autoAlpha":1,"y":0} (from {"autoAlpha":0,"y":24})
- 4.57 s +0.30 s, none: div#aar-rank-2.aar-rank.aar-hidden → {"autoAlpha":1} (from {"autoAlpha":0})
- 4.57 s +0.45 s, power3.out: div#aar-row-b.aar-row.aar-hidden → {"autoAlpha":1,"y":0} (from {"autoAlpha":0,"y":24})
- 4.73 s +0.30 s, none: div#aar-rank-3.aar-rank.aar-hidden → {"autoAlpha":1} (from {"autoAlpha":0})
- 4.73 s +0.45 s, power3.out: div#aar-row-c.aar-row.aar-hidden → {"autoAlpha":1,"y":0} (from {"autoAlpha":0,"y":24})
- 6.13 s +0.55 s, power3.inOut: div#aar-row-a.aar-row.aar-hidden → {"y":142}
- 6.13 s +0.55 s, power3.inOut: div#aar-row-b.aar-row.aar-hidden → {"y":142}
- 6.13 s +0.55 s, power3.inOut: div#aar-row-c.aar-row.aar-hidden → {"y":142}
- 6.23 s +0.40 s, power1.in: div#aar-row-c.aar-row.aar-hidden → {"autoAlpha":0}
- 6.47 s +0.55 s, power3.out: div#aar-row-brand.aar-row.aar-hidden → {"autoAlpha":1,"x":0} (from {"autoAlpha":0,"x":96})
- 7.03 s +0.30 s, power1.out: div#aar-hl.aar-hl.aar-hidden → {"autoAlpha":1} (from {"autoAlpha":0})
- 7.03 s +0.30 s, power1.out: div#aar-tile-accent.aar-tile-accent.aar-hidden → {"autoAlpha":1} (from {"autoAlpha":0})
- 7.08 s +0.42 s, back.out(2.2): svg#aar-check.aar-hidden → {"autoAlpha":1,"scale":1} (from {"autoAlpha":0,"scale":0.4})
- 7.23 s +0.34 s, power2.out: path#aar-check-path → {"strokeDashoffset":0} (from {"strokeDashoffset":31.831586837768555})
- 9.00 s +0.00 s, custom: [object Object] → {}
