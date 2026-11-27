# section#scene-14.scene.clip

On the move: 42.17–42.67 s.
Pictures in that time: frame-84-at-42.25s.png, frame-85-at-42.75s.png.

## Elements and text

```
section#scene-14.scene.clip
  div.stage
    div.scene-content
```

## CSS that touches it (as written)

```css
.scene { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; overflow: hidden; padding: 0; }
.scene-content { position: relative; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; will-change: transform, opacity, filter; }
.stage { position: absolute; inset: 0; display: grid; place-items: center; padding: 120px; will-change: transform, opacity, filter; }
```

## Moves (start +duration, ease)

- 42.17 s set: div.stage → opacity 0.15, x 0, y 0, scale 0.75, filter blur(20px)
- 42.17 s +0.50 s expo.out: div.stage → opacity 1, scale 1, filter blur(0px)
