# logo-outro: the core

## Layout and colour (the finished CSS, without its finishing touches)

```css
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}
html,
      body {
  margin: 0;
  width: 1920px;
  height: 1080px;
  overflow: hidden;
  background: #0a0a0f;
}
[data-composition-id="logo-outro"] .canvas {
  width: 1920px;
  height: 1080px;
  background: #0a0a0f;
  position: relative;
  overflow: hidden;
  font-family: "Inter", sans-serif;
}
[data-composition-id="logo-outro"] .logo-container {
  position: absolute;
  left: 880px;
  top: 380px;
  width: 160px;
  height: 240px;
  z-index: 2;
}
[data-composition-id="logo-outro"] .logo-piece {
  transform-origin: center center;
  opacity: 0;
}
[data-composition-id="logo-outro"] .logo-glow {
  position: absolute;
  left: 760px;
  top: 300px;
  width: 400px;
  height: 400px;
  background: radial-gradient(circle, rgba(162, 89, 255, 0.25) 0%, rgba(10, 10, 15, 0) 70%);
  border-radius: 50%;
  opacity: 0;
  z-index: 1;
}
[data-composition-id="logo-outro"] .text-container {
  position: absolute;
  top: 720px;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  z-index: 3;
}
[data-composition-id="logo-outro"] .tagline {
  font-size: 44px;
  font-weight: 500;
  color: white;
  opacity: 0;
  margin-bottom: 32px;
  text-align: center;
}
[data-composition-id="logo-outro"] .url-pill {
  background: #1a1a1f;
  border: 1px solid #2c2c2c;
  border-radius: 100px;
  padding: 8px 24px;
  opacity: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}
[data-composition-id="logo-outro"] .url-text {
  font-size: 18px;
  color: #666;
}
```

## Text

- div.tagline: "Nothing great is made alone."
- span.url-text: "figma.com"
- style: "[data-composition-id="logo-outro"] .canvas { width: 1920px; height: 1080px; background: #0a0a0f; position: relative; overflow: hidden; font-family: "Inter", sans-serif; } [data-composition-id="logo-ou"
- script: "(function () { const tl = gsap.timeline({ paused: true }); const pieces = { tl: '[data-composition-id="logo-outro"] .logo-tl', tr: '[data-composition-id="logo-outro"] .logo-tr', ml: '[data-composition"

## Shapes

- path.logo-piece.logo-tl: {"d":"M 0 40 C 0 17.9 17.9 0 40 0 L 80 0 L 80 80 L 40 80 C 17.9 80 0 62.1 0 40 Z","fill":"#F24E1E","data-svg-origin":"80 120","transform":"matrix(1,0,0,1,1920,0)","style":"translate: none; rotate: none; scale: none; transform-origin: 0px 0px; opacity: 0;"}
- path.logo-piece.logo-tr: {"d":"M 80 0 L 120 0 C 142.1 0 160 17.9 160 40 C 160 62.1 142.1 80 120 80 L 80 80 L 80 0 Z","fill":"#A259FF","data-svg-origin":"160 120","transform":"matrix(1,0,0,1,1920,0)","style":"translate: none; rotate: none; scale: none; transform-origin: 0px 0px; opacity: 0;"}
- path.logo-piece.logo-ml: {"d":"M 0 120 C 0 97.9 17.9 80 40 80 L 80 80 L 80 160 L 40 160 C 17.9 160 0 142.1 0 120 Z","fill":"#FF7262","data-svg-origin":"80 200","transform":"matrix(1,0,0,1,1920,0)","style":"translate: none; rotate: none; scale: none; transform-origin: 0px 0px; opacity: 0;"}
- circle.logo-piece.logo-mr: {"cx":"120","cy":"120","r":"40","fill":"#1ABCFE","data-svg-origin":"160 200","transform":"matrix(1,0,0,1,1920,0)","style":"translate: none; rotate: none; scale: none; transform-origin: 0px 0px; opacity: 0;"}
- path.logo-piece.logo-bl: {"d":"M 0 200 C 0 177.9 17.9 160 40 160 L 80 160 L 80 200 C 80 222.1 62.1 240 40 240 C 17.9 240 0 222.1 0 200 Z","fill":"#0ACF83","data-svg-origin":"80 280","transform":"matrix(1,0,0,1,1920,0)","style":"translate: none; rotate: none; scale: none; transform-origin: 0px 0px; opacity: 0;"}

## Timeline (exact)

- 0.00 s +1.20 s, power4.out: path.logo-piece.logo-tl → {"x":0,"opacity":1} (from {"x":1920,"opacity":0})
- 0.08 s +1.20 s, power4.out: path.logo-piece.logo-tr → {"x":0,"opacity":1} (from {"x":1920,"opacity":0})
- 0.16 s +1.20 s, power4.out: path.logo-piece.logo-ml → {"x":0,"opacity":1} (from {"x":1920,"opacity":0})
- 0.24 s +1.20 s, power4.out: circle.logo-piece.logo-mr → {"x":0,"opacity":1} (from {"x":1920,"opacity":0})
- 0.32 s +1.20 s, power4.out: path.logo-piece.logo-bl → {"x":0,"opacity":1} (from {"x":1920,"opacity":0})
- 1.20 s +0.58 s, back.out(1.7): path.logo-piece.logo-tl, path.logo-piece.logo-tr, path.logo-piece.logo-ml, circle.logo-piece.logo-mr, path.logo-piece.logo-bl → {"scale":1.15}
- 1.20 s +0.40 s, power2.out: div.logo-glow → {"opacity":1,"scale":1.2} (from {"opacity":0,"scale":0.5})
- 1.50 s +0.40 s, power2.inOut: path.logo-piece.logo-tl, path.logo-piece.logo-tr, path.logo-piece.logo-ml, circle.logo-piece.logo-mr, path.logo-piece.logo-bl → {"scale":1}
- 1.60 s +1.20 s, power2.out: div.logo-glow → {"opacity":0,"scale":1.8}
- 2.00 s +1.00 s, power3.out: div.tagline → {"opacity":1,"y":0} (from {"opacity":0,"y":20})
- 2.40 s +0.80 s, power3.out: div.url-pill → {"opacity":1,"y":0} (from {"opacity":0,"y":15})
