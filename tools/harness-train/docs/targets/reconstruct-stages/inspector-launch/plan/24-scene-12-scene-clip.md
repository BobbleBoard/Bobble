# section#scene-12.scene.clip

On the move: 38.38–40.17 s, 42.17–42.17 s.
Pictures in that time: frame-76-at-38.25s.png, frame-77-at-38.75s.png, frame-78-at-39.25s.png, frame-79-at-39.75s.png, frame-80-at-40.25s.png, frame-84-at-42.25s.png.

## Elements and text

```
section#scene-12.scene.clip
  div.stage
    div.scene-content
      h1.h1 "Change what you SEE👀."
        span.see-letter "E"
        span.see-letter "E"
        span.eyes-final "👀"
```

## CSS that touches it (as written)

```css
.scene { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; overflow: hidden; padding: 0; }
.scene-content { position: relative; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; will-change: transform, opacity, filter; }
.stage { position: absolute; inset: 0; display: grid; place-items: center; padding: 120px; will-change: transform, opacity, filter; }
.h1 { margin: 0; max-width: 1600px; color: #fff8e9; font-size: 136px; font-weight: 950; line-height: 0.92; letter-spacing: -0.035em; text-align: center; text-shadow: 2px 0 rgba(25, 183, 213, 0.36), -2px 0 rgba(217, 119, 87, 0.28), 0 30px 90px rgba(0, 0, 0, 0.42); }
.see-letter,
      .eyes-final { display: inline-block; }
.eyes-final { width: 0; opacity: 0; overflow: hidden; transform: translateY(23px) scale(0.2) rotate(-18deg); }
```

## Moves (start +duration, ease)

- 38.38 s set: div.stage → opacity 0.15, x 0, y 0, scale 0.75, filter blur(20px)
- 38.38 s +0.50 s expo.out: div.stage → opacity 1, scale 1, filter blur(0px)
- 38.38 s +0.50 s expo.out: h1.h1 from scale 0.75, opacity 0.15, filter blur(20px) to scale 1, opacity 1, filter blur(0px)
- 38.99 s +0.22 s power3.in (stagger 0.04): span.see-letter → scale 0, opacity 0, width 0
- 39.11 s +0.36 s back.out(2): span.eyes-final → width 1.25em, opacity 1, scale 1, rotation 0
- 39.95 s +0.22 s power3.in: div.stage → scale 1.2, filter blur(20px)
- 39.95 s +0.22 s none: div.stage → opacity 0.15
- 42.17 s set: section#scene-00.scene.clip, section#scene-01.scene.clip, section#scene-01b.scene.clip and 12 more → opacity 0
