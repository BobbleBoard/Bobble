# section#scene-06.scene.clip

On the move: 27.18–29.27 s, 42.17–42.17 s.
Pictures in that time: frame-54-at-27.25s.png, frame-55-at-27.75s.png, frame-56-at-28.25s.png, frame-57-at-28.75s.png, frame-58-at-29.25s.png, frame-84-at-42.25s.png.

## Elements and text

```
section#scene-06.scene.clip
  div.stage
    div.ask
      span.ask-text "Move this left 20px."
    div.scene-content
      div.move-stage
        div.move-ghost "Launch title"
        div.move-object "Launch title"
        div.measure
        div.measure-label "20px"
```

## CSS that touches it (as written)

```css
.scene { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; overflow: hidden; padding: 0; }
.scene-content { position: relative; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; will-change: transform, opacity, filter; }
.stage { position: absolute; inset: 0; display: grid; place-items: center; padding: 120px; will-change: transform, opacity, filter; }
.ask { position: absolute; left: 50%; bottom: 120px; transform: translateX(-50%); padding: 20px 30px; border: 1px solid rgba(255, 248, 233, 0.18); border-radius: 30px; color: #fff8e9; background: linear-gradient(180deg, rgba(22, 28, 22, 0.98), rgba(9, 15, 12, 0.98)), #10140f; box-shadow: 0 34px 90px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 248, 233, 0.08); font-size: 34px; font-weight: 850; white-space: nowrap; }
.ask-text { display: inline-block; clip-path: inset(0 100% 0 0); }
.move-stage { position: relative; width: 980px; height: 420px; }
.move-ghost,
      .move-object { position: absolute; left: 50%; top: 50%; padding: 34px 48px; border-radius: 18px; font-size: 92px; font-weight: 950; line-height: 1; white-space: nowrap; transform: translate(-50%, -50%); }
.move-ghost { border: 3px dashed rgba(255, 248, 233, 0.3); color: rgba(255, 248, 233, 0.2); }
.move-object { left: calc(50% - 70px); border: 5px solid #45d86e; color: #fff8e9; background: rgba(255, 248, 233, 0.08); box-shadow: 0 0 0 1px rgba(25, 183, 213, 0.28); }
.measure { position: absolute; left: calc(50% - 70px); top: 74%; width: 70px; height: 3px; background: #45d86e; }
.measure::before,
      .measure::after { content: ""; position: absolute; top: -12px; width: 3px; height: 27px; background: #45d86e; }
.measure::before { left: 0; }
.measure::after { right: 0; }
.measure-label { position: absolute; left: calc(50% - 35px); top: calc(74% + 22px); transform: translateX(-50%); color: #45d86e; font-size: 32px; font-weight: 850; }
```

## Moves (start +duration, ease)

- 27.18 s set: div.stage → opacity 1, x 220, y 0, scale 1, filter blur(8px)
- 27.18 s +0.42 s expo.out: div.stage → x 0, y 0, filter blur(0px)
- 27.61 s +0.62 s steps(14): span.ask-text from clipPath inset(0 100% 0 0) to clipPath inset(0 0% 0 0)
- 27.65 s +0.22 s none: div.move-ghost from opacity 0 to opacity 1
- 27.82 s +0.58 s power3.inOut: div.move-object from x 90 to x 0
- 28.21 s +0.34 s power2.out: div.measure from scaleX 0, transformOrigin 0% 50% to scaleX 1
- 28.33 s +0.26 s power4.out: div.measure-label from y 18, opacity 0 to y 0, opacity 1
- 28.94 s +0.33 s power3.in: div.stage → x -220, y 0, filter blur(8px)
- 42.17 s set: section#scene-00.scene.clip, section#scene-01.scene.clip, section#scene-01b.scene.clip and 12 more → opacity 0
