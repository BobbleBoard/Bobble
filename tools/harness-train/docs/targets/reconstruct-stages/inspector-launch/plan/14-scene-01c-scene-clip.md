# section#scene-01c.scene.clip

On the move: 16.48–18.07 s, 42.17–42.17 s.
Pictures in that time: frame-32-at-16.25s.png, frame-33-at-16.75s.png, frame-34-at-17.25s.png, frame-35-at-17.75s.png, frame-36-at-18.25s.png, frame-84-at-42.25s.png.

## Elements and text

```
section#scene-01c.scene.clip
  div.stage
    div.scene-content
      div.butfornow
        div.bfn-but "But"
        div.bfn-for "for"
        div.bfn-now "now"
```

## CSS that touches it (as written)

```css
.scene { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; overflow: hidden; padding: 0; }
.scene-content { position: relative; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; will-change: transform, opacity, filter; }
.stage { position: absolute; inset: 0; display: grid; place-items: center; padding: 120px; will-change: transform, opacity, filter; }
.butfornow { position: absolute; inset: 0; padding: 90px 220px; display: flex; flex-direction: column; justify-content: space-between; align-items: stretch; overflow: hidden; }
.bfn-but,
      .bfn-for,
      .bfn-now { display: block; margin: 0; line-height: 0.94; }
.bfn-but { align-self: flex-start; font-family: Fraunces, Georgia, ui-serif, serif; font-style: italic; font-weight: 900; font-size: 200px; letter-spacing: -0.02em; color: #f5c66a; text-shadow: 0 22px 60px rgba(0, 0, 0, 0.44); }
.bfn-for { align-self: center; font-family: Fraunces, Georgia, ui-serif, serif; font-style: italic; font-weight: 900; font-size: 180px; letter-spacing: -0.02em; color: #d97757; text-shadow: 0 18px 50px rgba(0, 0, 0, 0.4); }
.bfn-now { align-self: flex-end; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; font-weight: 950; font-size: 320px; line-height: 0.86; letter-spacing: -0.05em; color: transparent; background: linear-gradient(105deg, #f7d27a 0%, #f1b64a 32%, #d97757 66%, #b8542a 100%); -webkit-background-clip: text; background-clip: text; text-shadow: none; }
```

## Moves (start +duration, ease)

- 16.48 s set: div.stage → opacity 0.15, x 0, y 0, scale 0.75, filter blur(20px)
- 16.48 s +0.50 s expo.out: div.stage → opacity 1, scale 1, filter blur(0px)
- 16.53 s +0.50 s expo.out: div.bfn-but from y -42, opacity 0, filter blur(10px) to y 0, opacity 1, filter blur(0px)
- 16.69 s +0.46 s expo.out: div.bfn-for from y 28, opacity 0, filter blur(8px) to y 0, opacity 1, filter blur(0px)
- 16.85 s +0.60 s expo.out: div.bfn-now from scale 0.86, opacity 0.001, filter blur(22px), y 40 to scale 1, opacity 1, filter blur(0px), y 0
- 17.74 s +0.33 s power3.in: div.stage → x -220, y 0, filter blur(8px)
- 42.17 s set: section#scene-00.scene.clip, section#scene-01.scene.clip, section#scene-01b.scene.clip and 12 more → opacity 0
