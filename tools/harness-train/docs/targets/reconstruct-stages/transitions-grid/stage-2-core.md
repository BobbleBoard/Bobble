# main: the core

## Layout and colour (the finished CSS, without its finishing touches)

```css
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}
body {
  background: #000;
  overflow: hidden;
}
.scene {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}
.scene-inner {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
}
#scene1 .scene-inner {
  background: #1b263b;
}
#scene2 .scene-inner {
  background: #e07a5f;
}
.scene-num {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
  font-size: 200px;
  font-weight: 900;
  color: rgba(255, 255, 255, 0.08);
  line-height: 1;
}
.scene-label {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
  font-size: 48px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.25);
  text-transform: uppercase;
  margin-top: 10px;
}
.info-bar {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: 100;
  background: rgba(0, 0, 0, 0.88);
  padding: 28px 60px;
  opacity: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.info-bar .info-name {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
  font-size: 32px;
  font-weight: 700;
  color: #fff;
}
.info-bar .info-cat {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
  font-size: 18px;
  font-weight: 500;
  color: rgba(255, 255, 255, 0.4);
  text-transform: uppercase;
}
#title-card,
      #outro-card {
  position: absolute;
  inset: 0;
  z-index: 200;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  background: #0d1117;
  opacity: 0;
}
.card-title {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
  font-size: 72px;
  font-weight: 800;
  color: #fff;
}
.card-sub {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
  font-size: 28px;
  font-weight: 400;
  color: rgba(255, 255, 255, 0.4);
  margin-top: 16px;
  text-transform: uppercase;
}
```

## Text

- div.card-title: "Grid Transitions"
- div.card-sub: "Grid Dissolve"
- div.scene-num: "ONE"
- div.scene-label: "Scene A"
- div.scene-num: "TWO"
- div.scene-label: "Scene B"
- div.info-name: "Grid Dissolve"
- div.info-cat: "Grid"
- div.card-title: "Grid Transitions"
- div.card-sub: "End"

## Timeline (exact)

- 0.00 s +0.00 s, none: div#title-card → {"opacity":1}
- 0.40 s +0.60 s, power2.out: div.card-title → {"y":0,"opacity":1} (from {"y":30,"opacity":0})
- 0.80 s +0.50 s, power2.out: div.card-sub → {"y":0,"opacity":1} (from {"y":20,"opacity":0})
- 2.60 s +0.40 s, power2.in: div#title-card → {"opacity":0}
- 3.00 s +0.00 s, custom: function () {} → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 3.00 s +0.00 s, none: div#scene1.scene → {"opacity":1}
- 3.00 s +0.00 s, none: div#scene2.scene → {"opacity":0}
- 3.00 s +0.00 s, none: div#s1.scene-inner → {"x":0,"y":0,"scale":1,"filter":"blur(0px)","opacity":1}
- 3.00 s +0.00 s, none: div#s2.scene-inner → {"x":0,"y":0,"scale":1,"filter":"blur(0px)","opacity":1}
- 3.00 s +0.00 s, none: div#cell-0 → {"opacity":0}
- 3.00 s +0.00 s, none: div#cell-1 → {"opacity":0}
- 3.00 s +0.00 s, none: div#cell-2 → {"opacity":0}
- 3.00 s +0.00 s, none: div#cell-3 → {"opacity":0}
- 3.00 s +0.00 s, none: div#cell-4 → {"opacity":0}
- 3.00 s +0.00 s, none: div#cell-5 → {"opacity":0}
- 3.00 s +0.00 s, none: div#cell-6 → {"opacity":0}
- 3.00 s +0.00 s, none: div#cell-7 → {"opacity":0}
- 3.00 s +0.00 s, none: div#cell-8 → {"opacity":0}
- 3.00 s +0.00 s, none: div#cell-9 → {"opacity":0}
- 3.00 s +0.00 s, none: div#cell-10 → {"opacity":0}
- 3.00 s +0.00 s, none: div#cell-11 → {"opacity":0}
- 3.00 s +0.30 s, power2.out: div#info1.info-bar → {"opacity":1}
- 4.50 s +0.15 s, power2.out: div#cell-5 → {"opacity":1}
- 4.54 s +0.15 s, power2.out: div#cell-6 → {"opacity":1}
- 4.58 s +0.15 s, power2.out: div#cell-1 → {"opacity":1}
- 4.62 s +0.15 s, power2.out: div#cell-2 → {"opacity":1}
- 4.66 s +0.15 s, power2.out: div#cell-9 → {"opacity":1}
- 4.70 s +0.15 s, power2.out: div#cell-10 → {"opacity":1}
- 4.74 s +0.15 s, power2.out: div#cell-4 → {"opacity":1}
- 4.78 s +0.15 s, power2.out: div#cell-7 → {"opacity":1}
- 4.82 s +0.15 s, power2.out: div#cell-0 → {"opacity":1}
- 4.85 s +0.00 s, none: div#scene1.scene → {"opacity":0}
- 4.85 s +0.00 s, none: div#scene2.scene → {"opacity":1}
- 4.86 s +0.15 s, power2.out: div#cell-3 → {"opacity":1}
- 4.90 s +0.15 s, power2.out: div#cell-8 → {"opacity":1}
- 4.94 s +0.15 s, power2.out: div#cell-11 → {"opacity":1}
- 5.00 s +0.15 s, power2.in: div#cell-5 → {"opacity":0}
- 5.04 s +0.15 s, power2.in: div#cell-6 → {"opacity":0}
- 5.08 s +0.15 s, power2.in: div#cell-1 → {"opacity":0}
- 5.12 s +0.15 s, power2.in: div#cell-2 → {"opacity":0}
- 5.16 s +0.15 s, power2.in: div#cell-9 → {"opacity":0}
- 5.20 s +0.15 s, power2.in: div#cell-10 → {"opacity":0}
- 5.24 s +0.15 s, power2.in: div#cell-4 → {"opacity":0}
- 5.28 s +0.15 s, power2.in: div#cell-7 → {"opacity":0}
- 5.32 s +0.15 s, power2.in: div#cell-0 → {"opacity":0}
- 5.36 s +0.15 s, power2.in: div#cell-3 → {"opacity":0}
- 5.40 s +0.15 s, power2.in: div#cell-8 → {"opacity":0}
- 5.44 s +0.15 s, power2.in: div#cell-11 → {"opacity":0}
- 7.00 s +0.30 s, power2.in: div#info1.info-bar → {"opacity":0}
- 8.00 s +0.00 s, none: div#scene1.scene → {"opacity":0}
- 8.00 s +0.00 s, none: div#scene2.scene → {"opacity":0}
- 8.00 s +0.00 s, none: div#outro-card → {"opacity":1}
- 8.30 s +0.60 s, power2.out: div.card-title → {"y":0,"opacity":1} (from {"y":30,"opacity":0})
- 8.70 s +0.50 s, power2.out: div.card-sub → {"y":0,"opacity":1} (from {"y":20,"opacity":0})
- 10.50 s +0.40 s, power2.in: div#outro-card → {"opacity":0}
