# section#scene-01b.scene.clip

On the move: 14.68–16.48 s, 42.17–42.17 s.
Pictures in that time: frame-29-at-14.75s.png, frame-30-at-15.25s.png, frame-31-at-15.75s.png, frame-32-at-16.25s.png, frame-84-at-42.25s.png.

## Elements and text

```
section#scene-01b.scene.clip
  div.stage
    div.scene-content
      h1.agent-line
        span.al-prefix "For You and Your"
        span.agent-flip
          span.agent-inner
            span.agent-face "Agent"
            span.agent-back
              span#agent-lottie-host.agent-lottie
                svg viewBox=0 0 1080 1080
                  defs
                    clippath#__lottie_element_2
                      rect
                  g
                    g
                      g
                        path
                    g
                      g
                        path
                    g
                      g
                        path
                    g
                      g
                        path
                    g
                      g
                        path
                    g
                      g
                        path
```

## CSS that touches it (as written)

```css
.scene { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; overflow: hidden; padding: 0; }
.scene-content { position: relative; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; will-change: transform, opacity, filter; }
.stage { position: absolute; inset: 0; display: grid; place-items: center; padding: 120px; will-change: transform, opacity, filter; }
.agent-line { margin: 0; white-space: nowrap; color: #fff8e9; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; font-size: 116px; font-weight: 950; line-height: 1; letter-spacing: -0.045em; text-align: center; text-shadow: 2px 0 rgba(25, 183, 213, 0.36), -2px 0 rgba(217, 119, 87, 0.28), 0 30px 90px rgba(0, 0, 0, 0.42); }
.agent-line .al-prefix { display: inline-block; }
.agent-flip { display: inline-block; position: relative; vertical-align: middle; width: 360px; height: 150px; margin-left: 0.16em; transform: translateY(-0.04em); perspective: 1600px; }
.agent-inner { position: absolute; inset: 0; transform-style: preserve-3d; will-change: transform; }
.agent-face,
      .agent-back { position: absolute; inset: 0; display: grid; place-items: center; backface-visibility: hidden; -webkit-backface-visibility: hidden; }
.agent-back { transform: rotateY(180deg); }
.agent-lottie { display: block; width: 240px; height: 240px; transform: translate(-45px, -80px) scale(1.5); }
.agent-lottie svg { display: block; width: 100%; height: 100%; }
```

## Moves (start +duration, ease)

- 14.68 s set: div.stage → opacity 0.15, x 0, y 0, scale 0.75, filter blur(20px)
- 14.68 s +0.50 s expo.out: div.stage → opacity 1, scale 1, filter blur(0px)
- 15.32 s +0.55 s power2.inOut: span.agent-inner from rotationY 0 to rotationY 180
- 16.26 s +0.22 s power3.in: div.stage → scale 1.2, filter blur(20px)
- 16.26 s +0.22 s none: div.stage → opacity 0.15
- 42.17 s set: section#scene-00.scene.clip, section#scene-01.scene.clip, section#scene-01b.scene.clip and 12 more → opacity 0
