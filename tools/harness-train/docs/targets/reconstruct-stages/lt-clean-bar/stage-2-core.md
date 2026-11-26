# lt-clean-bar: the core

## Layout and colour (the finished CSS, without its finishing touches)

```css
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}
html,
      body {
  background: transparent;
  overflow: hidden;
}
body {
  width: 1920px;
  height: 1080px;
  font-family: "Montserrat", sans-serif;
}
#root .lt {
  position: absolute;
  left: 120px;
  bottom: 110px;
  display: flex;
  align-items: stretch;
  border-radius: 16px;
  overflow: hidden;
}
#root .lt-tab {
  width: 12px;
  background: #ff5a36;
  flex-shrink: 0;
}
#root .lt-body {
  background: #ffffff;
  padding: 22px 40px 24px 30px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
#root .lt-name {
  font-size: 52px;
  font-weight: 700;
  color: #0f1115;
  line-height: 1.06;
}
#root .lt-role {
  font-size: 27px;
  font-weight: 400;
  color: #5a6170;
  line-height: 1.2;
}
```

## Text

- div#lt-name.lt-name: "Dr. Maya Chen"
- div#lt-role.lt-role: "Host · Neuroscientist"

## Timeline (exact)

- 0.10 s +0.55 s, power3.out: div#lt.lt → {"clipPath":"inset(0 0% 0 0)"}
- 0.28 s +0.45 s, power2.out: div#lt-tab.lt-tab → {"scaleY":1}
- 0.34 s +0.50 s, power3.out: div#lt-name.lt-name → {"y":0,"opacity":1}
- 0.44 s +0.50 s, power3.out: div#lt-role.lt-role → {"y":0,"opacity":1}
- 4.30 s +0.35 s, power2.in: div#lt.lt → {"y":18,"opacity":0}
- 4.75 s +0.00 s, custom: div#lt.lt → {"visibility":"hidden"}
