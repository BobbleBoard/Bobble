# mk-progress-stat: the core

## Layout and colour (the finished CSS, without its finishing touches)

```css
*,
      *::before,
      *::after {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}
body {
  background: transparent;
  overflow: hidden;
}
#mk-ps-root {
  position: relative;
  width: 1920px;
  height: 1080px;
  overflow: hidden;
  background: transparent;
}
#mk-ps-group {
  position: absolute;
  font-family: var(--mk-font);
}
#mk-ps-num {
  font-weight: 600;
  font-size: 190px;
  line-height: 1;
  color: var(--mk-ink);
  font-variant-numeric: tabular-nums;
}
#mk-ps-label {
  margin-top: 10px;
  font-weight: 500;
  font-size: 42px;
  color: var(--mk-ink);
}
#mk-ps-track {
  position: relative;
  margin-top: 28px;
  height: 6px;
  border-radius: 3px;
  background: rgba(29, 29, 31, 0.1);
  overflow: hidden;
}
#mk-ps-fill {
  position: absolute;
  inset: 0;
  border-radius: 3px;
  background: var(--mk-accent);
  transform-origin: left center;
}
#mk-ps-caption {
  margin-top: 22px;
  font-weight: 400;
  font-size: 30px;
  color: var(--mk-ink-dim);
}
.mk-dark #mk-ps-num,
      .mk-dark #mk-ps-label {
  color: var(--mk-ink-dark);
}
.mk-dark #mk-ps-caption {
  color: var(--mk-ink-dim-dark);
}
.mk-dark #mk-ps-track {
  background: rgba(245, 245, 247, 0.18);
}
.mk-dark #mk-ps-fill {
  background: var(--mk-accent-dark);
}
```

## Text

- div#mk-ps-num: "0"
- div#mk-ps-label: "Goals reached"
- div#mk-ps-caption: "Great job, we are getting closer!"

## Timeline (exact)

- 0.30 s +0.70 s, power3.out: div#mk-ps-group → {"opacity":1,"y":0}
- 0.50 s +1.60 s, power2.out: [object Object] → {"v":22}
- 0.50 s +1.60 s, power2.out: div#mk-ps-fill → {"scaleX":0.7333333333333333}
- 6.50 s +0.40 s, power2.in: div#mk-ps-group → {"opacity":0,"y":-20}
- 6.98 s +0.00 s, custom: div#mk-ps-root → {"visibility":"hidden"}
