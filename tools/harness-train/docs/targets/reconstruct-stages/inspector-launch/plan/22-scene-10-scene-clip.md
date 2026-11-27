# section#scene-10.scene.clip

On the move: 33.57–35.57 s, 42.17–42.17 s.
Pictures in that time: frame-67-at-33.75s.png, frame-68-at-34.25s.png, frame-69-at-34.75s.png, frame-70-at-35.25s.png, frame-71-at-35.75s.png, frame-84-at-42.25s.png.

## Elements and text

```
section#scene-10.scene.clip
  div.stage
    div.scene-content
      h1.h1 "Edit the video directly."
        span.direct-word "directly."
```

## CSS that touches it (as written)

```css
.scene { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; overflow: hidden; padding: 0; }
.scene-content { position: relative; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; will-change: transform, opacity, filter; }
.stage { position: absolute; inset: 0; display: grid; place-items: center; padding: 120px; will-change: transform, opacity, filter; }
.h1 { margin: 0; max-width: 1600px; color: #fff8e9; font-size: 136px; font-weight: 950; line-height: 0.92; letter-spacing: -0.035em; text-align: center; text-shadow: 2px 0 rgba(25, 183, 213, 0.36), -2px 0 rgba(217, 119, 87, 0.28), 0 30px 90px rgba(0, 0, 0, 0.42); }
.direct-word { color: transparent; background: linear-gradient(90deg, #19b7d5, #45d86e); -webkit-background-clip: text; background-clip: text; text-shadow: none; }
```

## Moves (start +duration, ease)

- 33.57 s set: div.stage → opacity 0.15, x 0, y 0, scale 0.75, filter blur(20px)
- 33.57 s +0.50 s expo.out: div.stage → opacity 1, scale 1, filter blur(0px)
- 33.57 s +0.52 s expo.out: h1.h1 from scale 0.75, opacity 0.15, filter blur(20px) to scale 1, opacity 1, filter blur(0px)
- 34.09 s +0.36 s power4.out: span.direct-word from opacity 0.2, filter blur(10px) to opacity 1, filter blur(0px)
- 35.24 s +0.33 s power3.in: div.stage → x -220, y 0, filter blur(8px)
- 42.17 s set: section#scene-00.scene.clip, section#scene-01.scene.clip, section#scene-01b.scene.clip and 12 more → opacity 0
