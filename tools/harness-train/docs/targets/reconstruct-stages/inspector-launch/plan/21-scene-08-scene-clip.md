# section#scene-08.scene.clip

On the move: 31.37–33.57 s, 42.17–42.17 s.
Pictures in that time: frame-62-at-31.25s.png, frame-63-at-31.75s.png, frame-64-at-32.25s.png, frame-65-at-32.75s.png, frame-66-at-33.25s.png, frame-67-at-33.75s.png, frame-84-at-42.25s.png.

## Elements and text

```
section#scene-08.scene.clip
  div.stage
    div.ask
      span.ask-text "Punchier caption."
    div.scene-content
      div.caption-frame
        div.caption-line
          span#scene08-caption.caption-text "Try the beta."
          span.caret
```

## CSS that touches it (as written)

```css
.scene { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; overflow: hidden; padding: 0; }
.scene-content { position: relative; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; will-change: transform, opacity, filter; }
.stage { position: absolute; inset: 0; display: grid; place-items: center; padding: 120px; will-change: transform, opacity, filter; }
.ask { position: absolute; left: 50%; bottom: 120px; transform: translateX(-50%); padding: 20px 30px; border: 1px solid rgba(255, 248, 233, 0.18); border-radius: 30px; color: #fff8e9; background: linear-gradient(180deg, rgba(22, 28, 22, 0.98), rgba(9, 15, 12, 0.98)), #10140f; box-shadow: 0 34px 90px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 248, 233, 0.08); font-size: 34px; font-weight: 850; white-space: nowrap; }
.ask-text { display: inline-block; clip-path: inset(0 100% 0 0); }
.caption-frame { position: relative; width: 1180px; height: 560px; overflow: hidden; border-radius: 38px; border: 1px solid rgba(255, 248, 233, 0.18); background: radial-gradient(ellipse at 50% 40%, #1c2a25 0%, #0a1310 78%); box-shadow: 0 46px 130px rgba(0, 0, 0, 0.32), inset 0 0 100px rgba(0, 0, 0, 0.4); display: grid; place-items: center; }
.caption-line { display: flex; align-items: baseline; white-space: nowrap; max-width: 1100px; }
.caption-text { display: inline-block; color: #fff8e9; font-size: 96px; font-weight: 950; letter-spacing: -0.035em; text-shadow: 0 14px 42px rgba(0, 0, 0, 0.42); transform-origin: 50% 60%; }
.caret { display: inline-block; width: 6px; height: 90px; margin-left: 14px; vertical-align: -16px; background: #fff8e9; }
```

## Moves (start +duration, ease)

- 31.37 s set: div.stage → opacity 1, x 0, y 170, scale 1, filter blur(8px)
- 31.37 s +0.42 s expo.out: div.stage → x 0, y 0, filter blur(0px)
- 31.79 s +0.58 s steps(11): span.ask-text from clipPath inset(0 100% 0 0) to clipPath inset(0 0% 0 0)
- 31.81 s +0.42 s expo.out: div.caption-frame from y 70, opacity 0.001, filter blur(8px) to y 0, opacity 1, filter blur(0px)
- 32.17 s +0.18 s steps(1) (repeat 9 yoyo): span.caret from opacity 1 to opacity 0
- 32.67 s +0.26 s back.out(2.4): span#scene08-caption.caption-text from scale 0.92 to scale 1
- 33.35 s +0.22 s power3.in: div.stage → scale 1.2, filter blur(20px)
- 33.35 s +0.22 s none: div.stage → opacity 0.15
- 42.17 s set: section#scene-00.scene.clip, section#scene-01.scene.clip, section#scene-01b.scene.clip and 12 more → opacity 0
