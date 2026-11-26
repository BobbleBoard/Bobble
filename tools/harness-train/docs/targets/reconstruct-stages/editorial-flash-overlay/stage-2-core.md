# editorial-flash-overlay: the core

## Layout and colour (the finished CSS, without its finishing touches)

```css
*,
      *::before,
      *::after {
  box-sizing: border-box;
}
html,
      body {
  width: 1920px;
  height: 1080px;
  margin: 0;
  overflow: hidden;
  background: transparent;
}
#ef-flash {
  position: absolute;
  inset: -12%;
  overflow: hidden;
}
#ef-flash .ef-layer {
  position: absolute;
  inset: 0;
  opacity: 0;
}
#ef-wash {
  background: rgb(var(--hf-editorial-flash-wash));
}
#ef-core {
  inset: -18%;
  background: radial-gradient( ellipse 68% 92% at 37% 47%, rgb(255 255 255) 0%, rgb(255 255 255 / 98%) 20%, rgb(var(--hf-editorial-flash-wash) / 86%) 45%, rgb(var(--hf-editorial-flash-warm) / 32%) 67%, transparent 86% );
  transform-origin: 38% 48%;
}
#ef-sweep {
  inset: -28%;
  background: linear-gradient( 108deg, transparent 21%, rgb(var(--hf-editorial-flash-warm) / 10%) 38%, rgb(var(--hf-editorial-flash-wash) / 90%) 49%, rgb(255 255 255 / 98%) 53%, rgb(var(--hf-editorial-flash-cool) / 24%) 62%, transparent 79% );
}
```

## Text


## Timeline (exact)

- 0.00 s +4.00 s, none: [object Object] → {}
- 2.31 s +0.05 s, power4.in: div#ef-core.ef-layer → {"opacity":1,"scale":1,"rotation":-5} (from {"opacity":0,"scale":0.86,"rotation":-5})
- 2.32 s +0.04 s, power4.in: div#ef-wash.ef-layer → {"opacity":0.92}
- 2.32 s +0.04 s, power4.in: div#ef-sweep.ef-layer → {"opacity":0.9,"xPercent":8,"rotation":-2} (from {"opacity":0,"xPercent":-12,"rotation":-2})
- 2.36 s +0.18 s, power3.out: div#ef-wash.ef-layer → {"opacity":0}
- 2.36 s +0.34 s, power2.out: div#ef-core.ef-layer → {"opacity":0,"scale":1.18,"rotation":-5}
- 2.36 s +0.30 s, power2.out: div#ef-sweep.ef-layer → {"opacity":0,"xPercent":28,"rotation":-2}
