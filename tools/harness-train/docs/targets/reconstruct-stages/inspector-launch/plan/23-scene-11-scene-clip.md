# section#scene-11.scene.clip

On the move: 35.57–38.38 s, 42.17–42.17 s.
Pictures in that time: frame-71-at-35.75s.png, frame-72-at-36.25s.png, frame-73-at-36.75s.png, frame-74-at-37.25s.png, frame-75-at-37.75s.png, frame-76-at-38.25s.png, frame-84-at-42.25s.png.

## Elements and text

```
section#scene-11.scene.clip
  div.stage
    div.scene-content
      div.editor-mock
        div.editor-toolbar
          div.toolbar-left "untitled · 0:24"
          button.inspector-btn
            span.ib-glow
            span.ib-icon
            span.ib-label "Inspector"
        div.editor-canvas
          div.canvas-frame
            div.canvas-title "Title"
          aside.editor-sidebar
            span.sb-label "Properties"
            div.sb-row.sb-r1
            div.sb-row.sb-r2
            div.sb-row.sb-r3
            div.sb-row.sb-r4
        div.editor-timeline
          div.tl-clip.tl-c1
          div.tl-clip.tl-c2
          div.tl-clip.tl-c3
        div.click-cursor
          svg viewBox=0 0 32 32
            path
```

## CSS that touches it (as written)

```css
.scene { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; overflow: hidden; padding: 0; }
.scene-content { position: relative; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; will-change: transform, opacity, filter; }
.stage { position: absolute; inset: 0; display: grid; place-items: center; padding: 120px; will-change: transform, opacity, filter; }
.editor-mock { position: relative; width: 1320px; height: 720px; border-radius: 28px; overflow: hidden; border: 1px solid rgba(255, 248, 233, 0.18); background: #0a1310; box-shadow: 0 46px 130px rgba(0, 0, 0, 0.42); }
.editor-toolbar { position: absolute; top: 0; left: 0; right: 0; height: 64px; display: flex; align-items: center; justify-content: space-between; padding: 0 22px; border-bottom: 1px solid rgba(255, 248, 233, 0.08); background: rgba(255, 248, 233, 0.03); }
.toolbar-left { display: flex; align-items: center; gap: 10px; color: rgba(255, 248, 233, 0.55); font-family: "IBM Plex Mono", "SF Mono", ui-monospace, monospace; font-size: 14px; letter-spacing: 0.08em; text-transform: uppercase; }
.toolbar-left::before { content: ""; display: inline-block; width: 12px; height: 12px; border-radius: 50%; background: #45d86e; box-shadow: 0 0 12px rgba(69, 216, 110, 0.6); }
.inspector-btn { position: relative; display: flex; align-items: center; gap: 12px; padding: 10px 18px 10px 14px; border: 1px solid rgba(255, 248, 233, 0.28); border-radius: 10px; background: linear-gradient(180deg, rgba(255, 248, 233, 0.16) 0%, rgba(255, 248, 233, 0.06) 100%); color: #fff8e9; font-family: Inter, ui-sans-serif, system-ui, sans-serif; font-size: 20px; font-weight: 600; letter-spacing: -0.01em; cursor: pointer; box-shadow: 0 6px 18px rgba(0, 0, 0, 0.32), inset 0 1px 0 rgba(255, 248, 233, 0.22); }
.inspector-btn .ib-icon { position: relative; width: 22px; height: 18px; border: 2px solid #fff8e9; border-radius: 4px; }
.inspector-btn .ib-icon::after { content: ""; position: absolute; left: 11px; top: -2px; bottom: -2px; width: 2px; background: #fff8e9; }
.inspector-btn .ib-glow { position: absolute; inset: -1px; border-radius: 10px; background: rgba(69, 216, 110, 0.32); box-shadow: 0 0 32px rgba(69, 216, 110, 0.55); opacity: 0; pointer-events: none; }
.editor-canvas { position: absolute; left: 0; right: 0; top: 64px; bottom: 90px; display: flex; }
.canvas-frame { flex: 1; position: relative; background: linear-gradient(90deg, rgba(255, 248, 233, 0.05) 0 1px, transparent 1px) 0 0 / 48px 48px, linear-gradient(0deg, rgba(255, 248, 233, 0.05) 0 1px, transparent 1px) 0 0 / 48px 48px, radial-gradient(ellipse at 50% 45%, #1a221e 0%, #0a1310 80%); display: grid; place-items: center; }
.canvas-title { padding: 22px 38px; border: 3px solid #45d86e; border-radius: 12px; color: #fff8e9; font-size: 72px; font-weight: 950; letter-spacing: -0.025em; text-shadow: 0 8px 28px rgba(0, 0, 0, 0.5); box-shadow: 0 0 0 1px rgba(7, 16, 12, 0.4), 0 0 40px rgba(69, 216, 110, 0.24); }
.editor-sidebar { position: absolute; top: 0; right: 0; bottom: 0; width: 360px; background: rgba(255, 248, 233, 0.05); border-left: 1px solid rgba(255, 248, 233, 0.14); padding: 36px 28px; transform: translateX(360px); }
.editor-sidebar .sb-label { display: block; margin-bottom: 22px; color: rgba(255, 248, 233, 0.5); font-family: "IBM Plex Mono", "SF Mono", ui-monospace, monospace; font-size: 14px; letter-spacing: 0.1em; text-transform: uppercase; }
.editor-sidebar .sb-row { height: 38px; margin-bottom: 22px; border-radius: 999px; background: rgba(255, 248, 233, 0.18); }
.editor-sidebar .sb-row.sb-r1 { width: 62%; background: #45d86e; }
.editor-sidebar .sb-row.sb-r2 { width: 88%; background: #19b7d5; }
.editor-sidebar .sb-row.sb-r3 { width: 72%; background: #f1b64a; }
.editor-sidebar .sb-row.sb-r4 { width: 48%; }
.editor-timeline { position: absolute; left: 0; right: 0; bottom: 0; height: 90px; padding: 24px 28px; display: flex; gap: 12px; border-top: 1px solid rgba(255, 248, 233, 0.08); background: rgba(255, 248, 233, 0.03); }
.editor-timeline .tl-clip { flex: 1; border-radius: 8px; background: #45d86e; }
.editor-timeline .tl-clip.tl-c2 { flex: 0.7; background: #19b7d5; }
.editor-timeline .tl-clip.tl-c3 { flex: 1.15; background: #f1b64a; }
.click-cursor { position: absolute; top: 0; left: 0; width: 36px; height: 36px; pointer-events: none; z-index: 20; opacity: 0; }
.click-cursor svg { display: block; width: 100%; height: 100%; filter: drop-shadow(0 4px 10px rgba(0, 0, 0, 0.5)); }
```

## Moves (start +duration, ease)

- 35.57 s set: div.stage → opacity 1, x 220, y 0, scale 1, filter blur(8px)
- 35.57 s +0.42 s expo.out: div.stage → x 0, y 0, filter blur(0px)
- 35.99 s +0.42 s expo.out: div.editor-mock from x 82, opacity 0.001, filter blur(8px) to x 0, opacity 1, filter blur(0px)
- 36.25 s +0.36 s back.out(1.5): div.canvas-title from scale 0.86, boxShadow 0 0 0 rgba(69,216,110,0) to scale 1, boxShadow 0 0 0 1px rgba(7, 16, 12, 0.4), 0 0 40px rgba(69, 216, 110, 0.24)
- 36.39 s +0.64 s back.out(1.6) (stagger 0.14): div.tl-clip.tl-c1, div.tl-clip.tl-c2, div.tl-clip.tl-c3 from scaleY 0, opacity 0, transformOrigin 50% 100% to scaleY 1, opacity 1
- 36.81 s +0.20 s power2.out: div.click-cursor from x 540, y 420, opacity 0 to opacity 1
- 36.91 s +0.72 s power2.inOut: div.click-cursor → x 1180, y 32
- 37.65 s +0.08 s power2.in: div.click-cursor → scale 0.82
- 37.65 s +0.10 s power2.in: span.ib-glow → opacity 1
- 37.71 s +0.50 s expo.out: aside.editor-sidebar → x 0
- 37.73 s +0.18 s back.out(2): div.click-cursor → scale 1
- 37.81 s +0.55 s power2.out: span.ib-glow → opacity 0
- 37.87 s +0.49 s power3.out (stagger 0.07): div.sb-row.sb-r1, div.sb-row.sb-r2, div.sb-row.sb-r3, div.sb-row.sb-r4 from opacity 0, x 28 to opacity 1, x 0
- 38.16 s +0.22 s power3.in: div.stage → scale 1.2, filter blur(20px)
- 38.16 s +0.22 s none: div.stage → opacity 0.15
- 42.17 s set: section#scene-00.scene.clip, section#scene-01.scene.clip, section#scene-01b.scene.clip and 12 more → opacity 0
