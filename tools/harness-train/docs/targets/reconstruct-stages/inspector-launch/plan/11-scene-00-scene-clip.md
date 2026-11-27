# section#scene-00.scene.clip

On the move: 10.74–12.47 s, 42.17–42.17 s.
Pictures in that time: frame-21-at-10.75s.png, frame-22-at-11.25s.png, frame-23-at-11.75s.png, frame-24-at-12.25s.png, frame-84-at-42.25s.png.

## Elements and text

```
section#scene-00.scene.clip
  div.stage
    div.scene-content
      div.dark-prompt
        div.prompt-text
          span.typed
          span.dark-caret
        div.prompt-actions
          div.attach-btn
            svg viewBox=0 0 24 24
              path
          div.send-btn
            svg viewBox=0 0 24 24
              path
```

## CSS that touches it (as written)

```css
.scene { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; overflow: hidden; padding: 0; }
.scene-content { position: relative; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; will-change: transform, opacity, filter; }
.stage { position: absolute; inset: 0; display: grid; place-items: center; padding: 120px; will-change: transform, opacity, filter; }
.dark-prompt { position: relative; width: 1480px; min-height: 224px; padding: 44px 48px 36px; border: 1px solid rgba(255, 248, 233, 0.18); border-radius: 44px; background: linear-gradient(180deg, rgba(22, 28, 22, 0.98), rgba(9, 15, 12, 0.98)), #10140f; box-shadow: 0 70px 200px rgba(0, 0, 0, 0.52), inset 0 1px 0 rgba(255, 248, 233, 0.08); }
.dark-prompt .prompt-text { min-height: 72px; padding-right: 160px; color: #fff8e9; font-size: 46px; font-weight: 650; line-height: 1.18; letter-spacing: -0.018em; white-space: nowrap; overflow: hidden; }
.dark-prompt .typed { display: inline; }
.dark-prompt .dark-caret { display: inline-block; width: 7px; height: 44px; margin-left: 6px; vertical-align: -7px; background: #d97757; }
.dark-prompt .prompt-actions { position: absolute; right: 32px; bottom: 28px; display: flex; align-items: center; gap: 14px; }
.dark-prompt .attach-btn,
      .dark-prompt .send-btn { display: grid; place-items: center; width: 60px; height: 60px; border-radius: 16px; }
.dark-prompt .attach-btn { color: rgba(255, 248, 233, 0.54); }
.dark-prompt .send-btn { background: #d97757; }
```

## Moves (start +duration, ease)

- 10.74 s set: div.stage → opacity 1, x 0, y 0, scale 1, filter blur(0px)
- 10.74 s set: span.typed → innerText 
- 10.78 s +0.85 s expo.out: div.dark-prompt from x 1700, opacity 1, filter blur(6px) to x 0, filter blur(0px)
- 10.86 s +0.16 s none (repeat 5 yoyo): span.dark-caret from opacity 1 to opacity 0
- 10.94 s +0.28 s power3.out: div.prompt-actions from opacity 0 to opacity 1
- 12.06 s +0.20 s back.out(2.2): div.send-btn from scale 0.78 to scale 1
- 12.25 s +0.22 s power3.in: div.stage → scale 1.2, filter blur(20px)
- 12.25 s +0.22 s none: div.stage → opacity 0.15
- 42.17 s set: section#scene-00.scene.clip, section#scene-01.scene.clip, section#scene-01b.scene.clip and 12 more → opacity 0
