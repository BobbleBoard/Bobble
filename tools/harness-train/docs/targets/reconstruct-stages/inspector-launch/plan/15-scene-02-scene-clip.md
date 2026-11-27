# section#scene-02.scene.clip

On the move: 18.07–20.07 s, 42.17–42.17 s.
Pictures in that time: frame-36-at-18.25s.png, frame-37-at-18.75s.png, frame-38-at-19.25s.png, frame-39-at-19.75s.png, frame-40-at-20.25s.png, frame-84-at-42.25s.png.

## Elements and text

```
section#scene-02.scene.clip
  div.stage
    div.scene-content
      div.glass-frame
        div.video-screen
          div.vs-line
            span.vs-word.vs-w1 "Sometimes"
            span.vs-word.vs-w2 "AI"
            span.vs-word.vs-w3 "gets"
            span.vs-word.vs-w4 "you"
            span.vs-word.vs-w5.vs-close "close"
        div.video-timeline
          div.vt-play
          div.vt-time.vt-current "0:00"
          div.vt-track
            div.vt-progress
            div.vt-handle
          div.vt-time.vt-total "0:42"
```

## CSS that touches it (as written)

```css
.scene { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; overflow: hidden; padding: 0; }
.scene-content { position: relative; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; will-change: transform, opacity, filter; }
.stage { position: absolute; inset: 0; display: grid; place-items: center; padding: 120px; will-change: transform, opacity, filter; }
.glass-frame { position: absolute; left: 50%; top: 50%; width: 1680px; height: 945px; border-radius: 56px; background: linear-gradient( 160deg, rgba(255, 255, 255, 0.075) 0%, rgba(255, 255, 255, 0.025) 45%, rgba(255, 255, 255, 0.010) 70%, rgba(255, 255, 255, 0.055) 100% ); backdrop-filter: blur(14px) saturate(1.12); -webkit-backdrop-filter: blur(14px) saturate(1.12); border: 1px solid rgba(255, 255, 255, 0.16); box-shadow: 0 30px 90px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.22); transform: translate(-50%, -50%) scale(0.8); transform-origin: 50% 50%; }
#scene-02 > .stage { padding: 0; }
.video-screen { position: absolute; left: 50px; top: 72.5px; width: 1580px; height: 720px; border-radius: 40px; background: #000; overflow: hidden; display: flex; align-items: center; justify-content: flex-start; padding: 0 90px; box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35), inset 0 0 80px rgba(0, 0, 0, 0.65); }
.video-timeline { position: absolute; left: 50px; bottom: 72.5px; width: 1580px; height: 50px; display: flex; align-items: center; gap: 22px; padding: 0 14px; color: rgba(255, 248, 233, 0.78); }
.vt-play { width: 28px; height: 28px; flex: 0 0 28px; display: grid; place-items: center; color: rgba(255, 248, 233, 0.86); }
.vt-play::before { content: ""; width: 0; height: 0; border-style: solid; border-width: 9px 0 9px 14px; border-color: transparent transparent transparent currentColor; }
.vt-time { font-family: "IBM Plex Mono", "SF Mono", ui-monospace, monospace; font-size: 18px; letter-spacing: 0.04em; min-width: 56px; text-align: center; }
.vt-track { flex: 1; position: relative; height: 4px; border-radius: 999px; background: rgba(255, 248, 233, 0.18); }
.vt-progress { position: absolute; left: 0; top: 0; bottom: 0; width: 0%; background: #fff8e9; border-radius: 999px; }
.vt-handle { position: absolute; left: 0%; top: 50%; width: 14px; height: 14px; margin-left: -7px; border-radius: 50%; background: #fff8e9; transform: translateY(-50%); box-shadow: 0 0 14px rgba(255, 248, 233, 0.5); }
.vs-line { display: flex; align-items: baseline; gap: 0.22em; flex-wrap: nowrap; color: #fff8e9; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; font-weight: 950; font-size: 104px; line-height: 1; letter-spacing: -0.045em; white-space: nowrap; }
.vs-word { display: inline-block; will-change: transform, opacity, filter; }
.vs-close { transform-origin: 0% 100%; }
```

## Moves (start +duration, ease)

- 18.07 s set: div.stage → opacity 1, x 220, y 0, scale 1, filter blur(8px)
- 18.07 s +0.42 s expo.out: div.stage → x 0, y 0, filter blur(0px)
- 18.09 s +0.42 s power3.out: div.glass-frame from opacity 0, filter blur(10px) to opacity 1, filter blur(0px)
- 18.27 s +1.60 s none: div.vt-progress from width 0% to width 36%
- 18.27 s +1.60 s none: div.vt-handle from left 0% to left 36%
- 18.29 s +1.14 s power3.out (stagger 0.16): span.vs-word.vs-w1, span.vs-word.vs-w2, span.vs-word.vs-w3 and 2 more from x 320, opacity 0 to x 0, opacity 1
- 18.97 s +0.36 s back.out(1.6): span.vs-word.vs-w5.vs-close → rotation -4.5, y 10
- 19.74 s +0.33 s power3.in: div.stage → x 0, y -170, filter blur(8px)
- 42.17 s set: section#scene-00.scene.clip, section#scene-01.scene.clip, section#scene-01b.scene.clip and 12 more → opacity 0
