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
- div#title-main: "Push Transitions"
- div#title-count: "4 transitions"
- div: "ONE"
- div: "SCENE A"
- div: "TWO"
- div: "SCENE B"
- div.info-num: "01"
- div.info-name: "Push Slide"
- div.info-desc: "Use a push slide transition"
- div.info-num: "02"
- div.info-name: "Vertical Push"
- div.info-desc: "Use a vertical push transition"
- div.info-num: "03"
- div.info-name: "Elastic Push"
- div.info-desc: "Use an elastic push transition with overshoot"
- div.info-num: "04"
- div.info-name: "Squeeze"
- div.info-desc: "Use a squeeze transition"
- div#outro-label: "PUSH TRANSITIONS"
- div#outro-main: "4 Transitions"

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
- 4.50 s +0.50 s, power3.inOut: div#s1.scene-inner → {"x":-1920}
- 4.50 s +0.50 s, power3.inOut: div#s2.scene-inner → {"x":0} (from {"x":1920})
- 4.50 s +0.00 s, custom: div#scene2.scene → {"opacity":1}
- 7.00 s +0.20 s, custom: div#info-1.info-bar → {"opacity":0}
- 7.50 s +0.00 s, custom: div#scene1.scene → {"opacity":1,"x":0,"y":0,"scale":1,"scaleX":1,"rotation":0,"filter":"none","clipPath":"none","zIndex":1,"skewX":0}
- 7.50 s +0.00 s, custom: div#scene2.scene → {"opacity":0,"x":0,"y":0,"scale":1,"scaleX":1,"rotation":0,"filter":"none","clipPath":"none","zIndex":2,"skewX":0}
- 7.50 s +0.00 s, custom: div#s1.scene-inner → {"opacity":1,"x":0,"y":0,"scale":1,"rotation":0,"filter":"none","skewX":0,"scaleX":1,"transformOrigin":"50% 50%"}
- 7.50 s +0.00 s, custom: div#s2.scene-inner → {"opacity":1,"x":0,"y":0,"scale":1,"rotation":0,"filter":"none","skewX":0,"scaleX":1,"transformOrigin":"50% 50%"}
- 7.70 s +0.30 s, custom: div#info-2.info-bar → {"opacity":1}
- 9.00 s +0.50 s, power3.inOut: div#s1.scene-inner → {"y":-1080}
- 9.00 s +0.50 s, power3.inOut: div#s2.scene-inner → {"y":0} (from {"y":1080})
- 9.00 s +0.00 s, custom: div#scene2.scene → {"opacity":1}
- 11.50 s +0.20 s, custom: div#info-2.info-bar → {"opacity":0}
- 12.00 s +0.00 s, custom: div#scene1.scene → {"opacity":1,"x":0,"y":0,"scale":1,"scaleX":1,"rotation":0,"filter":"none","clipPath":"none","zIndex":1,"skewX":0}
- 12.00 s +0.00 s, custom: div#scene2.scene → {"opacity":0,"x":0,"y":0,"scale":1,"scaleX":1,"rotation":0,"filter":"none","clipPath":"none","zIndex":2,"skewX":0}
- 12.00 s +0.00 s, custom: div#s1.scene-inner → {"opacity":1,"x":0,"y":0,"scale":1,"rotation":0,"filter":"none","skewX":0,"scaleX":1,"transformOrigin":"50% 50%"}
- 12.00 s +0.00 s, custom: div#s2.scene-inner → {"opacity":1,"x":0,"y":0,"scale":1,"rotation":0,"filter":"none","skewX":0,"scaleX":1,"transformOrigin":"50% 50%"}
- 12.20 s +0.30 s, custom: div#info-3.info-bar → {"opacity":1}
- 13.50 s +0.00 s, custom: div#scene2.scene → {"opacity":1}
- 13.50 s +0.50 s, power3.in: div#s1.scene-inner → {"x":-1920}
- 13.60 s +0.40 s, power4.out: div#s2.scene-inner → {"x":30} (from {"x":1920})
- 14.00 s +0.15 s, sine.inOut: div#s2.scene-inner → {"x":-15}
- 14.15 s +0.10 s, sine.out: div#s2.scene-inner → {"x":0}
- 16.00 s +0.20 s, custom: div#info-3.info-bar → {"opacity":0}
- 16.50 s +0.00 s, custom: div#scene1.scene → {"opacity":1,"x":0,"y":0,"scale":1,"scaleX":1,"rotation":0,"filter":"none","clipPath":"none","zIndex":1,"skewX":0}
- 16.50 s +0.00 s, custom: div#scene2.scene → {"opacity":0,"x":0,"y":0,"scale":1,"scaleX":1,"rotation":0,"filter":"none","clipPath":"none","zIndex":2,"skewX":0}
- 16.50 s +0.00 s, custom: div#s1.scene-inner → {"opacity":1,"x":0,"y":0,"scale":1,"rotation":0,"filter":"none","skewX":0,"scaleX":1,"transformOrigin":"50% 50%"}
- 16.50 s +0.00 s, custom: div#s2.scene-inner → {"opacity":1,"x":0,"y":0,"scale":1,"rotation":0,"filter":"none","skewX":0,"scaleX":1,"transformOrigin":"50% 50%"}
- 16.70 s +0.30 s, custom: div#info-4.info-bar → {"opacity":1}
- 18.00 s +0.40 s, power3.inOut: div#s1.scene-inner → {"scaleX":0,"transformOrigin":"left center"}
- 18.00 s +0.00 s, custom: div#scene2.scene → {"opacity":1}
- 18.10 s +0.40 s, power3.inOut: div#s2.scene-inner → {"scaleX":1} (from {"scaleX":0,"transformOrigin":"right center"})
- 18.50 s +0.00 s, custom: div#scene1.scene → {"opacity":0}
- 20.50 s +0.20 s, custom: div#info-4.info-bar → {"opacity":0}
- 21.00 s +0.00 s, custom: div#scene1.scene → {"opacity":0}
- 21.00 s +0.00 s, custom: div#scene2.scene → {"opacity":0}
- 21.00 s +0.40 s, power2.inOut: div#outro-card → {"opacity":1}
- 21.30 s +0.40 s, power2.out: div#outro-label → {"opacity":1}
- 21.60 s +0.50 s, power2.out: div#outro-main → {"opacity":1,"y":0} (from {"opacity":0,"y":20})
- 23.40 s +0.40 s, power2.inOut: div#outro-card → {"opacity":0}
