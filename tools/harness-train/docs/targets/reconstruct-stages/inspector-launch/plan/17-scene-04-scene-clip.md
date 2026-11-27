# section#scene-04.scene.clip

On the move: 21.77–23.39 s, 42.17–42.17 s.
Pictures in that time: frame-43-at-21.75s.png, frame-44-at-22.25s.png, frame-45-at-22.75s.png, frame-46-at-23.25s.png, frame-84-at-42.25s.png.

## Elements and text

```
section#scene-04.scene.clip
  div.stage
    div.scene-content
      div.claude-app
        div.topbar
          div.tb-left
            div.icon-btn
              svg viewBox=0 0 24 24
                path
            div.logo-mark
              svg viewBox=0 0 32 32
                g
                  path
            div.project-name "HyperFrames Launch"
          div.tb-right
            div.model-pill "Claude Opus 4.7"
              svg viewBox=0 0 12 12
                path
            div.user-avatar "J"
        div.thread
          div.bubble.user "Can we try a different font?"
          div.reply-row
            div.reply-mark
              svg viewBox=0 0 32 32
                g
                  path
            div "I'll update the title treatment and re-render the preview."
        div.composer
          div.composer-text "Can we try a different font?"
          div.composer-actions
            div.composer-attach
              svg viewBox=0 0 24 24
                path
            div.composer-send
              svg viewBox=0 0 24 24
                path
```

## CSS that touches it (as written)

```css
.scene { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; overflow: hidden; padding: 0; }
.scene-content { position: relative; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; will-change: transform, opacity, filter; }
.stage { position: absolute; inset: 0; display: grid; place-items: center; padding: 120px; will-change: transform, opacity, filter; }
.model-pill { padding: 10px 18px; border: 1px solid #e5e0d1; border-radius: 999px; background: #f0ece0; color: #6b6757; font-size: 20px; }
.composer-text { position: absolute; left: 30px; top: 38px; color: #3d3929; font-size: 29px; font-weight: 520; }
.claude-app { position: relative; width: 1280px; height: 760px; overflow: hidden; border: 1px solid rgba(255, 248, 233, 0.18); border-radius: 38px; color: #fff8e9; background: linear-gradient(180deg, rgba(22, 28, 22, 0.98), rgba(9, 15, 12, 0.98)), #10140f; box-shadow: 0 70px 200px rgba(0, 0, 0, 0.52), inset 0 1px 0 rgba(255, 248, 233, 0.08); }
.claude-app .topbar { height: 76px; padding: 0 28px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid rgba(255, 248, 233, 0.12); background: rgba(7, 12, 9, 0.72); }
.claude-app .tb-left,
      .claude-app .tb-right { display: flex; align-items: center; gap: 14px; }
.claude-app .icon-btn { width: 38px; height: 38px; display: grid; place-items: center; color: rgba(255, 248, 233, 0.58); }
.claude-app .logo-mark { width: 36px; height: 36px; display: grid; place-items: center; }
.claude-app .project-name { color: #fff8e9; font-size: 22px; font-weight: 600; }
.claude-app .model-pill { display: flex; align-items: center; gap: 8px; padding: 9px 16px; border: 1px solid rgba(255, 248, 233, 0.14); border-radius: 999px; background: rgba(255, 248, 233, 0.07); color: rgba(255, 248, 233, 0.68); font-size: 18px; font-weight: 550; }
.claude-app .user-avatar { width: 38px; height: 38px; display: grid; place-items: center; border-radius: 50%; background: #d97757; color: #fff; font-size: 17px; font-weight: 700; }
.claude-app .thread { position: absolute; left: 64px; right: 64px; top: 110px; bottom: 158px; overflow: hidden; }
.claude-app .bubble.user { margin-left: auto; max-width: 720px; padding: 22px 28px; border: 1px solid rgba(255, 248, 233, 0.14); border-radius: 24px; background: rgba(255, 248, 233, 0.08); color: #fff8e9; font-size: 30px; font-weight: 600; line-height: 1.25; box-shadow: 0 18px 42px rgba(0, 0, 0, 0.26); }
.claude-app .reply-row { display: flex; align-items: flex-start; gap: 18px; margin-top: 32px; max-width: 880px; color: rgba(255, 248, 233, 0.9); font-size: 28px; line-height: 1.4; }
.claude-app .reply-mark { flex: 0 0 44px; width: 44px; height: 44px; display: grid; place-items: center; border: 1px solid rgba(255, 248, 233, 0.14); border-radius: 12px; background: rgba(255, 248, 233, 0.06); }
.claude-app .composer { position: absolute; left: 64px; right: 64px; bottom: 36px; min-height: 100px; padding: 22px 24px 18px; border: 1px solid rgba(255, 248, 233, 0.18); border-radius: 22px; background: linear-gradient(180deg, rgba(22, 28, 22, 0.98), rgba(9, 15, 12, 0.98)), #10140f; box-shadow: 0 24px 66px rgba(0, 0, 0, 0.3), inset 0 1px 0 rgba(255, 248, 233, 0.06); }
.claude-app .composer-text { min-height: 34px; padding-right: 130px; color: #fff8e9; font-size: 24px; font-weight: 600; white-space: nowrap; overflow: hidden; }
.claude-app .composer-actions { position: absolute; right: 18px; bottom: 14px; display: flex; align-items: center; gap: 12px; }
.claude-app .composer-attach,
      .claude-app .composer-send { width: 44px; height: 44px; display: grid; place-items: center; border-radius: 12px; }
.claude-app .composer-attach { color: rgba(255, 248, 233, 0.54); }
.claude-app .composer-send { background: #d97757; }
```

## Moves (start +duration, ease)

- 21.77 s set: div.stage → opacity 1, x 0, y 170, scale 1, filter blur(8px)
- 21.77 s +0.42 s expo.out: div.stage → x 0, y 0, filter blur(0px)
- 21.79 s +0.50 s expo.out: div.claude-app from y 70, opacity 0.001, filter blur(10px) to y 0, opacity 1, filter blur(0px)
- 22.01 s +0.50 s steps(18): div.composer-text from clipPath inset(0 100% 0 0) to clipPath inset(0 0% 0 0)
- 22.43 s +0.18 s back.out(2): div.composer-send from scale 0.72 to scale 1
- 22.57 s +0.32 s power4.out: div.bubble.user from y 36, opacity 0 to y 0, opacity 1
- 23.01 s +0.38 s power3.out: div.reply-row from y 28, opacity 0 to y 0, opacity 1
- 42.17 s set: section#scene-00.scene.clip, section#scene-01.scene.clip, section#scene-01b.scene.clip and 12 more → opacity 0
