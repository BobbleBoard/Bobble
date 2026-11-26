# main: the core

## Layout and colour (the finished CSS, without its finishing touches)

```css
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}
body {
  width: 1920px;
  height: 1080px;
  overflow: hidden;
  background: #000;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
}
.scene {
  position: absolute;
  top: 0;
  left: 0;
  width: 1920px;
  height: 1080px;
  overflow: hidden;
}
.scene-inner {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
}
.info-bar {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: 100;
  background: rgba(0, 0, 0, 0.88);
  padding: 24px 60px;
  display: flex;
  align-items: center;
  gap: 40px;
  opacity: 0;
}
.info-num {
  font-size: 14px;
  font-weight: 700;
  color: #e07a5f;
}
.info-name {
  font-size: 20px;
  font-weight: 700;
  color: #fff;
}
.info-desc {
  font-size: 14px;
  color: rgba(255, 255, 255, 0.5);
}
#title-card {
  position: absolute;
  top: 0;
  left: 0;
  width: 1920px;
  height: 1080px;
  background: #0d1b2a;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  z-index: 50;
}
#outro-card {
  position: absolute;
  top: 0;
  left: 0;
  width: 1920px;
  height: 1080px;
  background: #0d1b2a;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  z-index: 50;
  opacity: 0;
}
```

## Text

- div#title-label: "TRANSITION CATALOG"
- div#title-main: "Scale Transitions"
- div#title-count: "2 transitions"
- div: "ONE"
- div: "SCENE A"
- div: "TWO"
- div: "SCENE B"
- div.info-num: "01"
- div.info-name: "Zoom Through"
- div.info-desc: "Use a zoom through transition"
- div.info-num: "02"
- div.info-name: "Zoom Out"
- div.info-desc: "Use a zoom out transition"
- div#outro-label: "SCALE TRANSITIONS"
- div#outro-main: "2 Transitions"

## Timeline (exact)

- 0.30 s +0.40 s, power2.out: div#title-label → {"opacity":1,"y":0}
- 0.60 s +0.50 s, power2.out: div#title-main → {"opacity":1,"y":0} (from {"opacity":0,"y":20})
- 1.00 s +0.40 s, power2.out: div#title-count → {"opacity":1} (from {"opacity":0})
- 2.40 s +0.40 s, power2.inOut: div#title-card → {"opacity":0}
- 3.00 s +0.00 s, custom: div#scene1.scene → {"opacity":1,"x":0,"y":0,"scale":1,"scaleX":1,"rotation":0,"filter":"none","clipPath":"none","zIndex":1,"skewX":0}
- 3.00 s +0.00 s, custom: div#scene2.scene → {"opacity":0,"x":0,"y":0,"scale":1,"scaleX":1,"rotation":0,"filter":"none","clipPath":"none","zIndex":2,"skewX":0}
- 3.00 s +0.00 s, custom: div#s1.scene-inner → {"opacity":1,"x":0,"y":0,"scale":1,"rotation":0,"filter":"none","skewX":0,"scaleX":1,"transformOrigin":"50% 50%"}
- 3.00 s +0.00 s, custom: div#s2.scene-inner → {"opacity":1,"x":0,"y":0,"scale":1,"rotation":0,"filter":"none","skewX":0,"scaleX":1,"transformOrigin":"50% 50%"}
- 3.20 s +0.30 s, custom: div#info-1.info-bar → {"opacity":1}
- 4.50 s +0.40 s, power3.in: div#s1.scene-inner → {"scale":2.5,"opacity":0,"filter":"blur(8px)"}
- 4.50 s +0.00 s, custom: div#scene2.scene → {"opacity":1}
- 4.65 s +0.40 s, power3.out: div#s2.scene-inner → {"scale":1,"opacity":1,"filter":"blur(0px)"} (from {"scale":0.5,"opacity":0,"filter":"blur(8px)"})
- 7.00 s +0.20 s, custom: div#info-1.info-bar → {"opacity":0}
- 7.50 s +0.00 s, custom: div#scene1.scene → {"opacity":1,"x":0,"y":0,"scale":1,"scaleX":1,"rotation":0,"filter":"none","clipPath":"none","zIndex":1,"skewX":0}
- 7.50 s +0.00 s, custom: div#scene2.scene → {"opacity":0,"x":0,"y":0,"scale":1,"scaleX":1,"rotation":0,"filter":"none","clipPath":"none","zIndex":2,"skewX":0}
- 7.50 s +0.00 s, custom: div#s1.scene-inner → {"opacity":1,"x":0,"y":0,"scale":1,"rotation":0,"filter":"none","skewX":0,"scaleX":1,"transformOrigin":"50% 50%"}
- 7.50 s +0.00 s, custom: div#s2.scene-inner → {"opacity":1,"x":0,"y":0,"scale":1,"rotation":0,"filter":"none","skewX":0,"scaleX":1,"transformOrigin":"50% 50%"}
- 7.70 s +0.30 s, custom: div#info-2.info-bar → {"opacity":1}
- 9.00 s +0.00 s, custom: div#scene2.scene → {"opacity":1,"zIndex":1}
- 9.00 s +0.00 s, custom: div#scene1.scene → {"zIndex":10,"transformOrigin":"50% 50%"}
- 9.00 s +0.40 s, power3.in: div#s1.scene-inner → {"scale":0.3,"opacity":0}
- 9.50 s +0.00 s, custom: div#scene1.scene → {"zIndex":1}
- 9.50 s +0.00 s, custom: div#scene2.scene → {"zIndex":2}
- 11.50 s +0.20 s, custom: div#info-2.info-bar → {"opacity":0}
- 12.00 s +0.00 s, custom: div#scene1.scene → {"opacity":0}
- 12.00 s +0.00 s, custom: div#scene2.scene → {"opacity":0}
- 12.00 s +0.40 s, power2.inOut: div#outro-card → {"opacity":1}
- 12.30 s +0.40 s, power2.out: div#outro-label → {"opacity":1}
- 12.60 s +0.50 s, power2.out: div#outro-main → {"opacity":1,"y":0} (from {"opacity":0,"y":20})
- 14.40 s +0.40 s, power2.inOut: div#outro-card → {"opacity":0}
