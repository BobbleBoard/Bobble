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
#scene1 {
  z-index: 1;
}
#scene2 {
  z-index: 2;
  opacity: 0;
}
#s1 {
  background: #1b263b;
}
#s2 {
  background: #e07a5f;
}
.big-text {
  font-size: 200px;
  font-weight: 900;
  line-height: 1;
}
#s1 .big-text {
  color: rgba(255, 255, 255, 0.08);
}
#s2 .big-text {
  color: rgba(255, 255, 255, 0.15);
}
.label {
  font-size: 32px;
  font-weight: 600;
  text-transform: uppercase;
  margin-top: 12px;
}
#s1 .label {
  color: #778da9;
}
#s2 .label {
  color: #fff;
}
#info-bar {
  position: absolute;
  bottom: 0;
  left: 0;
  width: 1920px;
  height: 80px;
  background: rgba(0, 0, 0, 0.88);
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
}
#info-bar span {
  color: #fff;
  font-size: 22px;
  font-weight: 500;
}
#title-card {
  position: absolute;
  top: 0;
  left: 0;
  width: 1920px;
  height: 1080px;
  background: #0d1b2a;
  z-index: 200;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  opacity: 0;
}
#title-card .category {
  font-size: 64px;
  font-weight: 800;
  color: #fff;
  text-transform: uppercase;
}
#title-card .subtitle {
  font-size: 24px;
  font-weight: 400;
  color: #778da9;
  margin-top: 16px;
}
#outro-card {
  position: absolute;
  top: 0;
  left: 0;
  width: 1920px;
  height: 1080px;
  background: #0d1b2a;
  z-index: 200;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  opacity: 0;
}
#outro-card .category {
  font-size: 48px;
  font-weight: 700;
  color: #778da9;
  text-transform: uppercase;
}
```

## Text

- div.category: "Radial Transitions"
- div.subtitle: "3 Transitions"
- div.big-text: "ONE"
- div.label: "Scene A"
- div.big-text: "TWO"
- div.label: "Scene B"
- span#info-text: "Transition Name"
- div.category: "End of Radial Transitions"

## Timeline (exact)

- 0.00 s +0.00 s, custom: div#title-card → {"opacity":1}
- 2.50 s +0.50 s, custom: div#title-card → {"opacity":0}
- 3.00 s +0.00 s, custom: div#scene1.scene → {"opacity":1,"x":0,"y":0,"scale":1,"scaleX":1,"rotation":0,"rotationY":0,"filter":"none","clipPath":"none","zIndex":1,"skewX":0}
- 3.00 s +0.00 s, custom: div#scene2.scene → {"opacity":0,"x":0,"y":0,"scale":1,"scaleX":1,"rotation":0,"rotationY":0,"filter":"none","clipPath":"none","zIndex":2,"skewX":0}
- 3.00 s +0.00 s, custom: div#s1.scene-inner → {"opacity":1,"x":0,"y":0,"scale":1,"rotation":0,"rotationY":0,"filter":"none","skewX":0,"clipPath":"none"}
- 3.00 s +0.00 s, custom: div#s2.scene-inner → {"opacity":1,"x":0,"y":0,"scale":1,"rotation":0,"rotationY":0,"filter":"none","skewX":0,"clipPath":"none"}
- 3.00 s +0.00 s, custom: span#info-text → {"textContent":"Circle Iris"}
- 3.00 s +0.30 s, custom: div#info-bar → {"opacity":1}
- 4.50 s +0.00 s, custom: div#scene2.scene → {"opacity":1,"clipPath":"circle(0% at 50% 50%)"}
- 4.50 s +0.50 s, power2.out: div#scene2.scene → {"clipPath":"circle(75% at 50% 50%)"}
- 5.00 s +0.00 s, custom: div#scene1.scene → {"opacity":0}
- 5.05 s +0.00 s, custom: div#scene2.scene → {"clipPath":"none"}
- 6.00 s +0.30 s, custom: div#info-bar → {"opacity":0}
- 6.50 s +0.00 s, custom: div#scene1.scene → {"opacity":1,"x":0,"y":0,"scale":1,"scaleX":1,"rotation":0,"rotationY":0,"filter":"none","clipPath":"none","zIndex":1,"skewX":0}
- 6.50 s +0.00 s, custom: div#scene2.scene → {"opacity":0,"x":0,"y":0,"scale":1,"scaleX":1,"rotation":0,"rotationY":0,"filter":"none","clipPath":"none","zIndex":2,"skewX":0}
- 6.50 s +0.00 s, custom: div#s1.scene-inner → {"opacity":1,"x":0,"y":0,"scale":1,"rotation":0,"rotationY":0,"filter":"none","skewX":0,"clipPath":"none"}
- 6.50 s +0.00 s, custom: div#s2.scene-inner → {"opacity":1,"x":0,"y":0,"scale":1,"rotation":0,"rotationY":0,"filter":"none","skewX":0,"clipPath":"none"}
- 6.50 s +0.00 s, custom: span#info-text → {"textContent":"Diamond Iris"}
- 6.50 s +0.30 s, custom: div#info-bar → {"opacity":1}
- 8.00 s +0.00 s, custom: div#scene2.scene → {"opacity":1,"clipPath":"polygon(50% 50%, 50% 50%, 50% 50%, 50% 50%)"}
- 8.00 s +0.50 s, power2.out: div#scene2.scene → {"clipPath":"polygon(50% -20%, 120% 50%, 50% 120%, -20% 50%)"}
- 8.50 s +0.00 s, custom: div#scene1.scene → {"opacity":0}
- 8.55 s +0.00 s, custom: div#scene2.scene → {"clipPath":"none"}
- 9.50 s +0.30 s, custom: div#info-bar → {"opacity":0}
- 10.00 s +0.00 s, custom: div#scene1.scene → {"opacity":1,"x":0,"y":0,"scale":1,"scaleX":1,"rotation":0,"rotationY":0,"filter":"none","clipPath":"none","zIndex":1,"skewX":0}
- 10.00 s +0.00 s, custom: div#scene2.scene → {"opacity":0,"x":0,"y":0,"scale":1,"scaleX":1,"rotation":0,"rotationY":0,"filter":"none","clipPath":"none","zIndex":2,"skewX":0}
- 10.00 s +0.00 s, custom: div#s1.scene-inner → {"opacity":1,"x":0,"y":0,"scale":1,"rotation":0,"rotationY":0,"filter":"none","skewX":0,"clipPath":"none"}
- 10.00 s +0.00 s, custom: div#s2.scene-inner → {"opacity":1,"x":0,"y":0,"scale":1,"rotation":0,"rotationY":0,"filter":"none","skewX":0,"clipPath":"none"}
- 10.00 s +0.00 s, custom: span#info-text → {"textContent":"Diagonal Split"}
- 10.00 s +0.30 s, custom: div#info-bar → {"opacity":1}
- 11.50 s +0.00 s, custom: div#scene2.scene → {"opacity":1,"zIndex":1}
- 11.50 s +0.00 s, custom: div#scene1.scene → {"zIndex":10,"clipPath":"polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)"}
- 11.50 s +0.50 s, power3.inOut: div#scene1.scene → {"clipPath":"polygon(60% 0%, 100% 0%, 100% 40%, 60% 0%)"}
- 12.05 s +0.00 s, custom: div#scene1.scene → {"opacity":0,"zIndex":1,"clipPath":"none"}
- 12.05 s +0.00 s, custom: div#scene2.scene → {"zIndex":2}
- 13.00 s +0.30 s, custom: div#info-bar → {"opacity":0}
- 13.50 s +0.00 s, custom: div#outro-card → {"opacity":1}
- 16.00 s +0.50 s, custom: div#outro-card → {"opacity":0}
