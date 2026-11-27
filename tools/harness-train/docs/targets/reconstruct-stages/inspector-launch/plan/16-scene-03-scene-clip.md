# section#scene-03.scene.clip

On the move: 20.07–21.77 s, 42.17–42.17 s.
Pictures in that time: frame-40-at-20.25s.png, frame-41-at-20.75s.png, frame-42-at-21.25s.png, frame-43-at-21.75s.png, frame-84-at-42.25s.png.

## Elements and text

```
section#scene-03.scene.clip
  div.stage
    div.scene-content
      h1.h1.serif "but close ship🚢"
        span.not-eq
          svg.not-eq-svg viewBox=0 0 100 100
            path.ne-line.ne-top
            path.ne-line.ne-bottom
            path.ne-line.ne-slash
        span.ship-letter "s"
        span.ship-letter "h"
        span.ship-letter "i"
        span.ship-letter "p"
        span.ship-final "🚢"
```

## CSS that touches it (as written)

```css
.scene { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; overflow: hidden; padding: 0; }
.scene-content { position: relative; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; will-change: transform, opacity, filter; }
.stage { position: absolute; inset: 0; display: grid; place-items: center; padding: 120px; will-change: transform, opacity, filter; }
.h1 { margin: 0; max-width: 1600px; color: #fff8e9; font-size: 136px; font-weight: 950; line-height: 0.92; letter-spacing: -0.035em; text-align: center; text-shadow: 2px 0 rgba(25, 183, 213, 0.36), -2px 0 rgba(217, 119, 87, 0.28), 0 30px 90px rgba(0, 0, 0, 0.42); }
.serif { font-family: Fraunces, Georgia, ui-serif, serif; letter-spacing: 0; }
.not-eq { display: inline-block; margin: 0 0.06em; line-height: 1; vertical-align: -0.08em; }
.not-eq-svg { display: inline-block; width: 0.78em; height: 0.78em; overflow: visible; }
.not-eq-svg .ne-line { fill: none; stroke: #fff8e9; stroke-width: 14; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 100; stroke-dashoffset: 100; }
.ship-letter { display: inline-block; }
.ship-final { display: inline-block; width: 0; opacity: 0; overflow: hidden; vertical-align: -0.05em; transform: scale(0.2) rotate(-22deg); }
```

## Moves (start +duration, ease)

- 20.07 s set: div.stage → opacity 1, x 0, y 170, scale 1, filter blur(8px)
- 20.07 s +0.42 s expo.out: div.stage → x 0, y 0, filter blur(0px)
- 20.45 s +0.32 s expo.out: h1.h1.serif from scale 0.82, opacity 0.1, filter blur(20px) to scale 1, opacity 1, filter blur(0px)
- 20.69 s +0.32 s power3.inOut (stagger 0.06): path.ne-line.ne-top, path.ne-line.ne-bottom, path.ne-line.ne-slash from strokeDashoffset 100 to strokeDashoffset 0
- 21.05 s +0.34 s power3.in (stagger 0.04): span.ship-letter → scale 0, opacity 0, width 0, rotation -28
- 21.17 s +0.36 s back.out(2): span.ship-final → width 1.1em, opacity 1, scale 1, rotation 0
- 21.62 s +0.15 s power3.in: div.stage → x 0, y -170, filter blur(8px)
- 42.17 s set: section#scene-00.scene.clip, section#scene-01.scene.clip, section#scene-01b.scene.clip and 12 more → opacity 0
