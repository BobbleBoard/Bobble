# section#scene-07.scene.clip

On the move: 29.27–31.37 s, 42.17–42.17 s.
Pictures in that time: frame-58-at-29.25s.png, frame-59-at-29.75s.png, frame-60-at-30.25s.png, frame-61-at-30.75s.png, frame-62-at-31.25s.png, frame-84-at-42.25s.png.

## Elements and text

```
section#scene-07.scene.clip
  div.stage
    div.ask
      span.ask-text "Slow the curve by 20%."
    div.scene-content
      div.curve-card
        div.curve-percent "-20%"
        svg viewBox=0 0 900 300
          line
          line
          path
          path
          circle
```

## CSS that touches it (as written)

```css
.scene { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; overflow: hidden; padding: 0; }
.scene-content { position: relative; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; will-change: transform, opacity, filter; }
.stage { position: absolute; inset: 0; display: grid; place-items: center; padding: 120px; will-change: transform, opacity, filter; }
.ask { position: absolute; left: 50%; bottom: 120px; transform: translateX(-50%); padding: 20px 30px; border: 1px solid rgba(255, 248, 233, 0.18); border-radius: 30px; color: #fff8e9; background: linear-gradient(180deg, rgba(22, 28, 22, 0.98), rgba(9, 15, 12, 0.98)), #10140f; box-shadow: 0 34px 90px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 248, 233, 0.08); font-size: 34px; font-weight: 850; white-space: nowrap; }
.ask-text { display: inline-block; clip-path: inset(0 100% 0 0); }
.curve-card { position: relative; width: 1120px; height: 520px; border: 1px solid rgba(255, 248, 233, 0.18); border-radius: 38px; background: rgba(255, 248, 233, 0.08); box-shadow: 0 46px 130px rgba(0, 0, 0, 0.28); }
.curve-card svg { position: absolute; inset: 70px 86px; width: calc(100% - 172px); height: calc(100% - 140px); overflow: visible; }
.curve-percent { position: absolute; right: 78px; top: 58px; color: #45d86e; font-size: 76px; font-weight: 950; }
```

## Moves (start +duration, ease)

- 29.27 s set: div.stage → opacity 1, x 220, y 0, scale 1, filter blur(8px)
- 29.27 s +0.42 s expo.out: div.stage → x 0, y 0, filter blur(0px)
- 29.69 s +0.66 s steps(15): span.ask-text from clipPath inset(0 100% 0 0) to clipPath inset(0 0% 0 0)
- 29.71 s +0.42 s expo.out: div.curve-card from x 64, opacity 0, filter blur(8px) to x 0, opacity 1, filter blur(0px)
- 30.02 s +0.72 s sine.inOut: path from opacity 0, strokeDasharray 920, strokeDashoffset 920 to opacity 1, strokeDashoffset 0
- 30.51 s +0.34 s back.out(1.8): div.curve-percent from scale 0.72, opacity 0, filter blur(8px) to scale 1, opacity 1, filter blur(0px)
- 31.04 s +0.33 s power3.in: div.stage → x 0, y -170, filter blur(8px)
- 42.17 s set: section#scene-00.scene.clip, section#scene-01.scene.clip, section#scene-01b.scene.clip and 12 more → opacity 0
