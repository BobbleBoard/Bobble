# section#scene-01.scene.clip

On the move: 12.47–14.68 s, 42.17–42.17 s.
Pictures in that time: frame-24-at-12.25s.png, frame-25-at-12.75s.png, frame-26-at-13.25s.png, frame-27-at-13.75s.png, frame-28-at-14.25s.png, frame-29-at-14.75s.png, frame-84-at-42.25s.png.

## Elements and text

```
section#scene-01.scene.clip
  div.stage
    div.scene-content
      h1.opener
        span.opener-word.w1 "Creating"
        span.opener-word.w2.video-word "video"
        span.opener-word.w3 "should be easy."
```

## CSS that touches it (as written)

```css
.scene { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; overflow: hidden; padding: 0; }
.scene-content { position: relative; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; will-change: transform, opacity, filter; }
.stage { position: absolute; inset: 0; display: grid; place-items: center; padding: 120px; will-change: transform, opacity, filter; }
.video-word { display: inline-block; color: transparent; background: linear-gradient(90deg, #45d86e, #19b7d5, #f1b64a); -webkit-background-clip: text; background-clip: text; text-shadow: none; }
.opener { margin: 0; white-space: nowrap; color: #fff8e9; font-size: 116px; font-weight: 950; line-height: 1; letter-spacing: -0.045em; text-align: center; text-shadow: 2px 0 rgba(25, 183, 213, 0.36), -2px 0 rgba(217, 119, 87, 0.28), 0 30px 90px rgba(0, 0, 0, 0.42); }
.opener-word { display: inline-block; will-change: transform, filter, opacity; }
.opener .video-word { position: relative; display: inline-block; color: #fff8e9; --grad-clip: 100%; --grad-pos: 0%; }
.opener .video-word::after { content: "video"; position: absolute; top: 0; left: 0; bottom: 0; right: -0.08em; color: transparent; background-image: linear-gradient(90deg, #62e58c 0%, #3cd3ef 33%, #ffc858 66%, #62e58c 100%); background-size: 220% 100%; background-position: var(--grad-pos) 0%; background-repeat: repeat-x; -webkit-background-clip: text; background-clip: text; text-shadow: none; clip-path: inset(0 var(--grad-clip) 0 0); pointer-events: none; }
```

## Moves (start +duration, ease)

- 12.47 s set: div.stage → opacity 0.15, x 0, y 0, scale 0.75, filter blur(20px)
- 12.47 s +0.50 s expo.out: div.stage → opacity 1, scale 1, filter blur(0px)
- 13.07 s +0.75 s power2.out: span.opener-word.w2.video-word from --grad-clip 100% to --grad-clip 0%
- 13.07 s +1.50 s none: span.opener-word.w2.video-word from --grad-pos 0% to --grad-pos -300%
- 13.37 s +1.10 s power2.out: h1.opener from x 0 to x 170
- 14.46 s +0.22 s power3.in: div.stage → scale 1.2, filter blur(20px)
- 14.46 s +0.22 s none: div.stage → opacity 0.15
- 42.17 s set: section#scene-00.scene.clip, section#scene-01.scene.clip, section#scene-01b.scene.clip and 12 more → opacity 0
