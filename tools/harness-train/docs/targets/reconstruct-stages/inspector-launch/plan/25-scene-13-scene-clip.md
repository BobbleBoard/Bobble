# section#scene-13.scene.clip

On the move: 40.17–42.17 s.
Pictures in that time: frame-80-at-40.25s.png, frame-81-at-40.75s.png, frame-82-at-41.25s.png, frame-83-at-41.75s.png, frame-84-at-42.25s.png.

## Elements and text

```
section#scene-13.scene.clip
  div.stage
    div.scene-content
      h1.h1 "Prompt less. Shape more."
```

## CSS that touches it (as written)

```css
.scene { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; overflow: hidden; padding: 0; }
.scene-content { position: relative; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; will-change: transform, opacity, filter; }
.stage { position: absolute; inset: 0; display: grid; place-items: center; padding: 120px; will-change: transform, opacity, filter; }
.h1 { margin: 0; max-width: 1600px; color: #fff8e9; font-size: 136px; font-weight: 950; line-height: 0.92; letter-spacing: -0.035em; text-align: center; text-shadow: 2px 0 rgba(25, 183, 213, 0.36), -2px 0 rgba(217, 119, 87, 0.28), 0 30px 90px rgba(0, 0, 0, 0.42); }
```

## Moves (start +duration, ease)

- 40.17 s set: div.stage → opacity 0.15, x 0, y 0, scale 0.75, filter blur(20px)
- 40.17 s +0.50 s expo.out: div.stage → opacity 1, scale 1, filter blur(0px)
- 40.17 s +0.55 s expo.out: h1.h1 from scale 0.75, opacity 0.15, filter blur(20px) to scale 1, opacity 1, filter blur(0px)
- 40.83 s +0.90 s sine.inOut: h1.h1 → y -10
- 41.95 s +0.22 s power3.in: div.stage → scale 1.2, filter blur(20px)
- 41.95 s +0.22 s none: div.stage → opacity 0.15
- 42.17 s set: section#scene-00.scene.clip, section#scene-01.scene.clip, section#scene-01b.scene.clip and 12 more → opacity 0
