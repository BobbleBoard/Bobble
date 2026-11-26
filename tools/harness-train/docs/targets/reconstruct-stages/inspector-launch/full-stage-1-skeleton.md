# inspector-launch-v1: the plan

1920×1080, 44.97 s.

## Elements (outline; "[text]" marks an element that holds text)

```
div
  audio#soundtrack
  canvas#global-halftone.clip
  div#green-flash.clip
  div#logo-container.clip
    img
  div#inspector-text.clip
    span#l-I.letter [text]
    span#l-n.letter [text]
    span#l-s.letter [text]
    span#l-p.letter [text]
    span#l-e.letter [text]
    span#l-c.letter [text]
    span#l-t.letter [text]
    span#l-o.letter [text]
    span#l-r.letter [text]
  div#mag-glass.clip
    div#mag-text-clone [text]
    div#mag-overlay
    div#mag-ring
    div#mag-handle
  div#selection-highlight.clip
  div#cursor.clip
    svg viewBox=0 0 28 34
      path
  div#inspector-panel.clip
    div.panel-section
      div.panel-label [text]
      div [text]
      div [text]
    div.panel-section
      div.panel-label [text]
      div.panel-row
        div.panel-field [text]
          span.fl [text]
        div.panel-field [text]
          span.fl [text]
      div.panel-row
        div.panel-field [text]
          span.fl [text]
        div.panel-field [text]
          span.fl [text]
    div.panel-section
      div.panel-label [text]
      div.panel-row
        div#color-swatch
        span
          span#cl-0 [text]
          span#cl-1 [text]
          span#cl-2 [text]
          span#cl-3 [text]
    div.panel-section
      div.panel-label [text]
      div#font-display.font-dropdown
        span#fd-inter [text]
        span#fd-fraunces [text]
        span#fd-plex [text]
        span#fd-georgia [text]
    div.panel-section
      div.panel-label [text]
      div#size-field.panel-field
        span.fl [text]
        span#sv-120 [text]
        span#sv-sel [text]
        span#sv-caret [text]
        span#sv-3a [text]
          span [text]
        span#sv-36 [text]
          span [text]
        span#sv-360 [text]
        span#sv-4a [text]
          span [text]
        span#sv-48 [text]
  div#color-picker.clip
    div [text]
    div.picker-gradient
      div#picker-circle
    div.hue-bar
      div#hue-thumb
    div [text]
    div.hex-field
      span#hx-0 [text]
      span#hx-1 [text]
      span#hx-2 [text]
      span#hx-3 [text]
  div#font-list.clip
    div.font-list-header [text]
    div.font-search [text]
    div.font-tabs
      div.font-tab [text]
      div.font-tab [text]
    div#fo-inter.font-option
      span [text]
      span#fs-inter.font-source [text]
    div#fo-fraunces.font-option
      span [text]
      span#fs-fraunces.font-source [text]
    div#fo-plex.font-option
      span [text]
      span#fs-plex.font-source [text]
    div#fo-georgia.font-option
      span [text]
      span#fs-georgia.font-source [text]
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
  section#scene-01.scene.clip
    div.stage
      div.scene-content
        h1.opener
          span.opener-word.w1 [text]
          span.opener-word.w2.video-word [text]
          span.opener-word.w3 [text]
  section#scene-01b.scene.clip
    div.stage
      div.scene-content
        h1.agent-line
          span.al-prefix [text]
          span.agent-flip
            span.agent-inner
              span.agent-face [text]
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
  section#scene-01c.scene.clip
    div.stage
      div.scene-content
        div.butfornow
          div.bfn-but [text]
          div.bfn-for [text]
          div.bfn-now [text]
  section#scene-02.scene.clip
    div.stage
      div.scene-content
        div.glass-frame
          div.video-screen
            div.vs-line
              span.vs-word.vs-w1 [text]
              span.vs-word.vs-w2 [text]
              span.vs-word.vs-w3 [text]
              span.vs-word.vs-w4 [text]
              span.vs-word.vs-w5.vs-close [text]
          div.video-timeline
            div.vt-play
            div.vt-time.vt-current [text]
            div.vt-track
              div.vt-progress
              div.vt-handle
            div.vt-time.vt-total [text]
  section#scene-03.scene.clip
    div.stage
      div.scene-content
        h1.h1.serif [text]
          span.not-eq
            svg.not-eq-svg viewBox=0 0 100 100
              path.ne-line.ne-top
              path.ne-line.ne-bottom
              path.ne-line.ne-slash
          span.ship-letter [text]
          span.ship-letter [text]
          span.ship-letter [text]
          span.ship-letter [text]
          span.ship-final [text]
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
              div.project-name [text]
            div.tb-right
              div.model-pill [text]
                svg viewBox=0 0 12 12
                  path
              div.user-avatar [text]
          div.thread
            div.bubble.user [text]
            div.reply-row
              div.reply-mark
                svg viewBox=0 0 32 32
                  g
                    path
              div [text]
          div.composer
            div.composer-text [text]
            div.composer-actions
              div.composer-attach
                svg viewBox=0 0 24 24
                  path
              div.composer-send
                svg viewBox=0 0 24 24
                  path
  section#scene-05.scene.clip
    div.stage
      div.scene-content
        div.claude-app.firehose
          div.topbar
            div.tb-left
              div.icon-btn
                svg viewBox=0 0 24 24
                  path
              div.logo-mark
                svg viewBox=0 0 32 32
                  g
                    path
              div.project-name [text]
            div.tb-right
              div.model-pill [text]
                svg viewBox=0 0 12 12
                  path
              div.user-avatar [text]
          div.thread
            div#scene05-thread-scroll.thread-scroll
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
              div.exchange
                div.user-row
                  div.ux-bubble [text]
                div.claude-row
                  div.claude-mark
                    svg viewBox=0 0 32 32
                      g
                        path
                  div.claude-reply [text]
          div.composer
            div.composer-text [text]
            div.composer-actions
              div.composer-attach
                svg viewBox=0 0 24 24
                  path
              div.composer-send
                svg viewBox=0 0 24 24
                  path
  section#scene-06.scene.clip
    div.stage
      div.ask
        span.ask-text [text]
      div.scene-content
        div.move-stage
          div.move-ghost [text]
          div.move-object [text]
          div.measure
          div.measure-label [text]
  section#scene-07.scene.clip
    div.stage
      div.ask
        span.ask-text [text]
      div.scene-content
        div.curve-card
          div.curve-percent [text]
          svg viewBox=0 0 900 300
            line
            line
            path
            path
            circle
  section#scene-08.scene.clip
    div.stage
      div.ask
        span.ask-text [text]
      div.scene-content
        div.caption-frame
          div.caption-line
            span#scene08-caption.caption-text [text]
            span.caret
  section#scene-10.scene.clip
    div.stage
      div.scene-content
        h1.h1 [text]
          span.direct-word [text]
  section#scene-11.scene.clip
    div.stage
      div.scene-content
        div.editor-mock
          div.editor-toolbar
            div.toolbar-left [text]
            button.inspector-btn
              span.ib-glow
              span.ib-icon
              span.ib-label [text]
          div.editor-canvas
            div.canvas-frame
              div.canvas-title [text]
            aside.editor-sidebar
              span.sb-label [text]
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
  section#scene-12.scene.clip
    div.stage
      div.scene-content
        h1.h1 [text]
          span.see-letter [text]
          span.see-letter [text]
          span.eyes-final [text]
  section#scene-13.scene.clip
    div.stage
      div.scene-content
        h1.h1 [text]
  section#scene-14.scene.clip
    div.stage
      div.scene-content
```

## Beats (times rounded to a quarter second; what moves, not by how much)

- 0.00 s–0.00 s: canvas#global-halftone.clip — x, y, scale, filter
- 0.00 s–0.00 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend, phase, flow, ribbon, massShiftY
- 0.00 s–0.00 s: () => drawHalftone(bgState) — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 0.00 s–45.00 s: [object Object] — flow, phase, ribbon
- 0.00 s–0.00 s: div#green-flash.clip — opacity
- 0.00 s–1.00 s: div#green-flash.clip — opacity
- 0.00 s–0.00 s: canvas#global-halftone.clip — x, y, scale, filter
- 0.00 s–1.25 s: [object Object] — density, wash, palette
- 0.00 s–0.00 s: div#logo-container.clip — xPercent, yPercent, scale, opacity, filter
- 0.50 s–0.50 s: div#logo-container.clip — opacity
- 0.50 s–1.00 s: div#logo-container.clip — xPercent, yPercent, scale, opacity, filter
- 0.50 s–1.25 s: [object Object] — blend, radius, shapeScale, density, lift
- 0.50 s–1.25 s: canvas#global-halftone.clip — scale, filter
- 0.75 s–0.75 s: div#logo-container.clip — filter
- 0.75 s–1.00 s: div#logo-container.clip — filter
- 1.00 s–2.25 s: div#logo-container.clip — xPercent, yPercent, scale, x
- 1.25 s–2.00 s: [object Object] — blend, radius, shapeScale, density, lift
- 1.25 s–2.00 s: canvas#global-halftone.clip — scale, filter
- 1.50 s–2.75 s: canvas#global-halftone.clip — x
- 1.50 s–2.75 s: [object Object] — centerX, centerY
- 2.00 s–2.00 s: div#inspector-text.clip — opacity, xPercent, yPercent, x, y
- 2.25 s–3.00 s: span#l-I.letter — opacity, x, filter
- 2.25 s–3.00 s: span#l-n.letter — opacity, x, filter
- 2.25 s–3.25 s: span#l-s.letter — opacity, x, filter
- 2.25 s–3.25 s: span#l-p.letter — opacity, x, filter
- 2.50 s–3.25 s: span#l-e.letter — opacity, x, filter
- 2.50 s–3.25 s: span#l-c.letter — opacity, x, filter
- 2.50 s–3.50 s: span#l-t.letter — opacity, x, filter
- 2.75 s–3.50 s: span#l-o.letter — opacity, x, filter
- 2.75 s–3.50 s: span#l-r.letter — opacity, x, filter
- 2.75 s–4.00 s: canvas#global-halftone.clip — filter
- 2.75 s–4.25 s: [object Object] — centerX, centerY, palette
- 2.75 s–2.75 s: div#mag-glass.clip — left, top, xPercent, yPercent, scale, opacity
- 2.75 s–2.75 s: div#mag-text-clone — x, y
- 2.75 s–3.25 s: div#mag-glass.clip — scale, xPercent, yPercent
- 3.00 s–4.00 s: div#mag-glass.clip — (timing only)
- 3.00 s–4.00 s: div#mag-text-clone — (timing only)
- 3.75 s–4.50 s: div#logo-container.clip — xPercent, yPercent, x, opacity, filter
- 4.00 s–4.25 s: div#mag-glass.clip — top, scale, opacity
- 4.25 s–4.75 s: [object Object] — blend, radius, shapeScale, lift, wash, warp
- 4.25 s–4.75 s: canvas#global-halftone.clip — scale, filter
- 4.50 s–5.50 s: div#inspector-text.clip — fontSize, xPercent, yPercent, x, y
- 4.75 s–5.75 s: [object Object] — blend, radius, shapeScale, lift, wash, warp
- 4.75 s–5.75 s: canvas#global-halftone.clip — scale, filter
- 5.25 s–6.75 s: canvas#global-halftone.clip — x
- 5.25 s–6.75 s: [object Object] — centerX, centerY
- 5.25 s–5.25 s: div#cursor.clip — left, top, opacity
- 5.25 s–5.25 s: div#cursor.clip — opacity
- 5.25 s–5.50 s: div#cursor.clip — left, top
- 5.50 s–5.75 s: div#cursor.clip — left, top
- 5.75 s–5.75 s: div#selection-highlight.clip — left, top, width, height, opacity
- 6.00 s–6.25 s: div#selection-highlight.clip — opacity, width, height
- 6.00 s–6.25 s: div#cursor.clip — left, top
- 6.50 s–7.00 s: canvas#global-halftone.clip — x
- 6.50 s–7.25 s: div#inspector-panel.clip — right
- 6.50 s–7.25 s: div#inspector-text.clip — x
- 6.50 s–7.25 s: div#selection-highlight.clip — x
- 6.75 s–7.25 s: div#cursor.clip — left, top, x, y
- 7.00 s–11.25 s: canvas#global-halftone.clip — x
- 7.00 s–11.25 s: [object Object] — centerX, centerY, palette
- 7.25 s–7.50 s: div#cursor.clip — left, top
- 7.25 s–7.25 s: div#color-picker.clip — yPercent, scale
- 7.50 s–7.75 s: div#color-picker.clip — opacity, scale, yPercent
- 7.50 s–7.75 s: div#cursor.clip — left, top
- 7.50 s–7.75 s: div#picker-circle — left, top
- 7.75 s–8.25 s: div#cursor.clip — left, top
- 7.75 s–8.25 s: div#picker-circle — left, top
- 7.75 s–8.00 s: span#l-t.letter — color
- 7.75 s–8.00 s: div#color-swatch — backgroundColor
- 7.75 s–7.75 s: span#hx-0 — opacity
- 7.75 s–7.75 s: span#hx-1 — opacity
- 7.75 s–7.75 s: span#cl-0 — opacity
- 7.75 s–7.75 s: span#cl-1 — opacity
- 7.75 s–8.25 s: div#hue-thumb — left, backgroundColor
- 8.00 s–8.00 s: span#l-t.letter — color
- 8.00 s–8.00 s: div#color-swatch — backgroundColor
- 8.00 s–8.00 s: span#hx-1 — opacity
- 8.00 s–8.00 s: span#hx-2 — opacity
- 8.00 s–8.00 s: span#cl-1 — opacity
- 8.00 s–8.00 s: span#cl-2 — opacity
- 8.00 s–8.25 s: span#l-t.letter — color
- 8.00 s–8.25 s: div#color-swatch — backgroundColor
- 8.00 s–8.00 s: span#hx-2 — opacity
- 8.00 s–8.00 s: span#hx-3 — opacity
- 8.00 s–8.00 s: span#cl-2 — opacity
- 8.00 s–8.00 s: span#cl-3 — opacity
- 8.25 s–8.50 s: div#color-picker.clip — opacity, scale, yPercent
- 8.25 s–8.50 s: div#cursor.clip — left, top
- 8.50 s–8.50 s: div#font-list.clip — yPercent, scale
- 8.50 s–8.75 s: div#font-list.clip — opacity, scale, yPercent
- 8.50 s–8.50 s: div#fo-inter.font-option — backgroundColor, color
- 8.50 s–8.50 s: span#fs-inter.font-source — color
- 8.50 s–8.75 s: div#cursor.clip — left, top
- 8.75 s–8.75 s: div#fo-inter.font-option — backgroundColor, color
- 8.75 s–8.75 s: span#fs-inter.font-source — color
- 8.75 s–8.75 s: div#fo-fraunces.font-option — backgroundColor, color
- 8.75 s–8.75 s: span#fs-fraunces.font-source — color
- 8.75 s–8.75 s: span#l-t.letter — fontFamily
- 8.75 s–8.75 s: span#fd-inter — opacity
- 8.75 s–8.75 s: span#fd-fraunces — opacity
- 8.75 s–9.00 s: div#cursor.clip — left, top
- 9.00 s–9.00 s: div#fo-fraunces.font-option — backgroundColor, color
- 9.00 s–9.00 s: span#fs-fraunces.font-source — color
- 9.00 s–9.00 s: div#fo-plex.font-option — backgroundColor, color
- 9.00 s–9.00 s: span#fs-plex.font-source — color
- 9.00 s–9.00 s: span#l-t.letter — fontFamily
- 9.00 s–9.00 s: span#fd-fraunces — opacity
- 9.00 s–9.00 s: span#fd-plex — opacity
- 9.00 s–9.25 s: div#cursor.clip — left, top
- 9.00 s–9.00 s: div#fo-plex.font-option — backgroundColor, color
- 9.00 s–9.00 s: span#fs-plex.font-source — color
- 9.00 s–9.00 s: div#fo-georgia.font-option — backgroundColor, color
- 9.00 s–9.00 s: span#fs-georgia.font-source — color
- 9.00 s–9.25 s: span#l-t.letter — fontFamily
- 9.00 s–9.00 s: span#fd-plex — opacity
- 9.00 s–9.00 s: span#fd-georgia — opacity
- 9.25 s–9.25 s: div#cursor.clip — left, top
- 9.25 s–9.25 s: div#fo-georgia.font-option — backgroundColor, color
- 9.25 s–9.25 s: span#fs-georgia.font-source — color
- 9.25 s–9.25 s: div#fo-plex.font-option — backgroundColor, color
- 9.25 s–9.25 s: span#fs-plex.font-source — color
- 9.25 s–9.25 s: span#l-t.letter — fontFamily
- 9.25 s–9.25 s: span#fd-georgia — opacity
- 9.25 s–9.25 s: span#fd-plex — opacity
- 9.25 s–9.50 s: div#font-list.clip — opacity, scale, yPercent
- 9.50 s–9.75 s: div#cursor.clip — left, top
- 9.75 s–9.75 s: div#size-field.panel-field — borderColor
- 9.75 s–9.75 s: span#sv-120 — opacity
- 9.75 s–9.75 s: span#sv-sel — opacity
- 10.00 s–10.00 s: span#sv-sel — opacity
- 10.00 s–10.00 s: span#sv-caret — opacity
- 10.00 s–10.00 s: span#sv-caret — opacity
- 10.00 s–10.00 s: span#sv-4a — opacity
- 10.00 s–10.00 s: span#l-t.letter — scale
- 10.00 s–10.00 s: span#sv-4a — opacity
- 10.00 s–10.00 s: span#sv-48 — opacity
- 10.00 s–10.25 s: span#l-t.letter — scale
- 10.25 s–10.25 s: span#sv-48 — opacity
- 10.25 s–10.25 s: span#sv-caret — opacity
- 10.50 s–10.50 s: span#sv-caret — opacity
- 10.50 s–10.50 s: span#sv-3a — opacity
- 10.50 s–10.50 s: span#l-t.letter — scale
- 10.50 s–10.50 s: span#sv-3a — opacity
- 10.50 s–10.50 s: span#sv-36 — opacity
- 10.50 s–10.50 s: span#sv-36 — opacity
- 10.50 s–10.50 s: span#sv-360 — opacity
- 10.50 s–10.75 s: span#l-t.letter — scale
- 10.75 s–11.25 s: canvas#global-halftone.clip — x, scale, filter
- 10.75 s–11.25 s: [object Object] — blend, radius, shapeScale, lift, wash
- 10.75 s–10.75 s: div.stage — opacity, x, y, scale, filter
- 10.75 s–10.75 s: div#size-field.panel-field — borderColor
- 10.75 s–11.25 s: div#cursor.clip — left
- 10.75 s–11.25 s: div#inspector-text.clip — xPercent, yPercent, x, filter
- 10.75 s–11.00 s: div#selection-highlight.clip — opacity
- 10.75 s–11.25 s: div#inspector-panel.clip — right
- 10.75 s–10.75 s: span.typed — innerText
- 10.75 s–11.75 s: div.dark-prompt — x, filter
- 10.75 s–11.00 s: span.dark-caret — opacity
- 11.00 s–12.25 s: [object Object] — centerX, centerY
- 11.00 s–11.25 s: div.prompt-actions — opacity
- 11.00 s–12.00 s: [object Object] — p
- 11.00 s–11.25 s: div#cursor.clip — opacity
- 11.25 s–11.50 s: canvas#global-halftone.clip — x, y, scale, filter
- 11.25 s–11.50 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend, massShiftY
- 11.50 s–11.50 s: canvas#global-halftone.clip — x, y, scale, filter
- 11.50 s–11.50 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend, massShiftY
- 11.50 s–11.50 s: () => drawHalftone(bgState) — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 12.00 s–12.25 s: div.send-btn — scale
- 12.25 s–12.50 s: canvas#global-halftone.clip — x, y, scale, filter
- 12.25 s–12.50 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 12.25 s–12.50 s: div.stage — scale, filter
- 12.25 s–12.50 s: div.stage — opacity
- 12.50 s–12.50 s: div.stage — opacity, x, y, scale, filter
- 12.50 s–13.00 s: div.stage — opacity, scale, filter
- 12.50 s–13.00 s: canvas#global-halftone.clip — x, y, scale, filter
- 12.50 s–13.00 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 13.00 s–14.25 s: [object Object] — centerX, centerY
- 13.00 s–13.75 s: span.opener-word.w2.video-word — --grad-clip
- 13.00 s–14.50 s: span.opener-word.w2.video-word — --grad-pos
- 13.25 s–14.50 s: h1.opener — x
- 14.25 s–14.75 s: canvas#global-halftone.clip — x, y, scale, filter
- 14.25 s–14.75 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 14.50 s–14.75 s: div.stage — scale, filter
- 14.50 s–14.75 s: div.stage — opacity
- 14.75 s–14.75 s: div.stage — opacity, x, y, scale, filter
- 14.75 s–15.25 s: div.stage — opacity, scale, filter
- 14.75 s–18.75 s: [object Object] — f
- 14.75 s–15.25 s: canvas#global-halftone.clip — x, y, scale, filter
- 14.75 s–15.25 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 15.25 s–16.25 s: [object Object] — centerX, centerY
- 15.25 s–15.75 s: span.agent-inner — rotationY
- 16.25 s–16.50 s: canvas#global-halftone.clip — x, y, scale, filter
- 16.25 s–16.50 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 16.25 s–16.50 s: div.stage — scale, filter
- 16.25 s–16.50 s: div.stage — opacity
- 16.50 s–16.50 s: div.stage — opacity, x, y, scale, filter
- 16.50 s–17.00 s: div.stage — opacity, scale, filter
- 16.50 s–17.00 s: canvas#global-halftone.clip — x, y, scale, filter
- 16.50 s–17.00 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 16.50 s–17.00 s: div.bfn-but — y, opacity, filter
- 16.75 s–17.25 s: div.bfn-for — y, opacity, filter
- 16.75 s–17.50 s: div.bfn-now — scale, opacity, filter, y
- 17.00 s–17.75 s: [object Object] — centerX, centerY
- 17.75 s–18.00 s: canvas#global-halftone.clip — x, y, scale, filter
- 17.75 s–18.00 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 17.75 s–18.00 s: div.stage — x, y, filter
- 18.00 s–18.50 s: canvas#global-halftone.clip — x, y, scale, filter
- 18.00 s–18.50 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 18.00 s–18.00 s: div.stage — opacity, x, y, scale, filter
- 18.00 s–18.50 s: div.stage — x, y, filter
- 18.00 s–18.50 s: div.glass-frame — opacity, filter
- 18.25 s–19.75 s: div.vt-progress — width
- 18.25 s–19.75 s: div.vt-handle — left
- 18.25 s–19.50 s: span.vs-word.vs-w1, span.vs-word.vs-w2, span.vs-word.vs-w3, span.vs-word.vs-w4, span.vs-word.vs-w5.vs-close — x, opacity
- 18.50 s–19.75 s: [object Object] — centerX, centerY
- 19.00 s–19.25 s: span.vs-word.vs-w5.vs-close — rotation, y
- 19.75 s–20.00 s: canvas#global-halftone.clip — x, y, scale, filter
- 19.75 s–20.00 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend, massShiftY
- 19.75 s–20.00 s: div.stage — x, y, filter
- 20.00 s–20.50 s: canvas#global-halftone.clip — x, y, scale, filter
- 20.00 s–20.50 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend, massShiftY
- 20.00 s–20.00 s: div.stage — opacity, x, y, scale, filter
- 20.00 s–20.50 s: div.stage — x, y, filter
- 20.50 s–20.75 s: h1.h1.serif — scale, opacity, filter
- 20.50 s–21.25 s: [object Object] — centerX, centerY
- 20.75 s–21.00 s: path.ne-line.ne-top, path.ne-line.ne-bottom, path.ne-line.ne-slash — strokeDashoffset
- 21.00 s–21.50 s: span.ship-letter — scale, opacity, width, rotation
- 21.25 s–21.50 s: span.ship-final — width, opacity, scale, rotation
- 21.50 s–22.00 s: canvas#global-halftone.clip — x, y, scale, filter
- 21.50 s–22.00 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend, massShiftY
- 21.50 s–21.75 s: div.stage — x, y, filter
- 21.75 s–21.75 s: div.stage — opacity, x, y, scale, filter
- 21.75 s–22.25 s: div.stage — x, y, filter
- 21.75 s–22.25 s: div.claude-app — y, opacity, filter
- 21.75 s–22.25 s: canvas#global-halftone.clip — x, y, scale, filter
- 21.75 s–22.25 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend, massShiftY
- 22.00 s–22.50 s: div.composer-text — clipPath
- 22.25 s–23.75 s: [object Object] — centerX, centerY
- 22.50 s–22.50 s: div.composer-send — scale
- 22.50 s–23.00 s: div.bubble.user — y, opacity
- 23.00 s–23.50 s: div.reply-row — y, opacity
- 23.75 s–24.75 s: canvas#global-halftone.clip — x, y, scale, filter
- 23.75 s–24.75 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 24.25 s–24.25 s: div.stage — opacity, x, y, scale, filter
- 24.25 s–24.25 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div#scene05-thread-scroll.thread-scroll — y, filter
- 24.25 s–24.25 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 24.25 s–24.50 s: div.exchange — opacity, y
- 24.25 s–24.25 s: div.composer-send — scale
- 24.25 s–24.25 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 24.25 s–24.50 s: div.composer-send — scale
- 24.25 s–26.75 s: [object Object] — centerX, centerY
- 24.50 s–24.50 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 24.50 s–24.75 s: div.exchange — opacity, y
- 24.50 s–24.75 s: div.composer-send — scale
- 24.50 s–24.50 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 24.75 s–24.75 s: div.composer-send — scale
- 24.75 s–24.75 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 24.75 s–25.00 s: div.exchange — opacity, y
- 25.00 s–25.00 s: div.composer-send — scale
- 25.00 s–25.00 s: div#scene05-thread-scroll.thread-scroll — y
- 25.00 s–25.00 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 25.00 s–25.00 s: div.composer-send — scale
- 25.25 s–25.25 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 25.25 s–25.25 s: div.exchange — opacity, y
- 25.25 s–25.25 s: div#scene05-thread-scroll.thread-scroll — y
- 25.25 s–25.25 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 25.25 s–25.25 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 25.25 s–25.50 s: div.exchange — opacity, y
- 25.25 s–25.50 s: div#scene05-thread-scroll.thread-scroll — y
- 25.25 s–25.25 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 25.50 s–25.50 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 25.50 s–25.50 s: div.exchange — opacity, y
- 25.50 s–25.50 s: div#scene05-thread-scroll.thread-scroll — y
- 25.50 s–25.50 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 25.50 s–25.50 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 25.50 s–26.00 s: div#scene05-thread-scroll.thread-scroll — filter
- 25.50 s–25.75 s: div.exchange — opacity, y
- 25.50 s–25.75 s: div#scene05-thread-scroll.thread-scroll — y
- 25.50 s–25.50 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 25.75 s–25.75 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 25.75 s–25.75 s: div.exchange — opacity, y
- 25.75 s–26.00 s: div#scene05-thread-scroll.thread-scroll — y
- 25.75 s–25.75 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 25.75 s–25.75 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 25.75 s–26.00 s: div.exchange — opacity, y
- 26.00 s–26.00 s: div#scene05-thread-scroll.thread-scroll — y
- 26.00 s–26.00 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.00 s–26.00 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.00 s–26.00 s: div.exchange — opacity, y
- 26.00 s–26.00 s: div#scene05-thread-scroll.thread-scroll — y
- 26.00 s–26.00 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.00 s–26.00 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.00 s–26.00 s: div.exchange — opacity, y
- 26.00 s–26.25 s: div#scene05-thread-scroll.thread-scroll — y
- 26.00 s–26.00 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.00 s–26.00 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.00 s–26.25 s: div.exchange — opacity, y
- 26.00 s–26.25 s: div#scene05-thread-scroll.thread-scroll — y
- 26.25 s–26.25 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.25 s–26.25 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.25 s–26.25 s: div.exchange — opacity, y
- 26.25 s–26.25 s: div#scene05-thread-scroll.thread-scroll — y
- 26.25 s–26.25 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.25 s–26.25 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.25 s–26.25 s: div.exchange — opacity, y
- 26.25 s–26.25 s: div#scene05-thread-scroll.thread-scroll — y
- 26.25 s–26.25 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.25 s–26.25 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.25 s–26.25 s: div.exchange — opacity, y
- 26.25 s–26.25 s: div#scene05-thread-scroll.thread-scroll — y
- 26.25 s–26.25 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.25 s–26.25 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.25 s–26.25 s: div.exchange — opacity, y
- 26.25 s–26.25 s: div#scene05-thread-scroll.thread-scroll — y
- 26.25 s–26.25 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.25 s–26.25 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.25 s–26.50 s: div.exchange — opacity, y
- 26.25 s–26.50 s: div#scene05-thread-scroll.thread-scroll — y
- 26.25 s–26.25 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.25 s–26.25 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.50 s–26.50 s: div.exchange — opacity, y
- 26.50 s–26.50 s: div#scene05-thread-scroll.thread-scroll — y
- 26.50 s–26.50 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.50 s–26.50 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.50 s–26.50 s: div.exchange — opacity, y
- 26.50 s–26.50 s: div#scene05-thread-scroll.thread-scroll — y
- 26.50 s–26.50 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.50 s–26.50 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.50 s–26.50 s: div.exchange — opacity, y
- 26.50 s–26.50 s: div#scene05-thread-scroll.thread-scroll — y
- 26.50 s–26.50 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.50 s–26.50 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.50 s–26.50 s: div.exchange — opacity, y
- 26.50 s–26.50 s: div#scene05-thread-scroll.thread-scroll — y
- 26.50 s–26.50 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.50 s–26.50 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.50 s–26.50 s: div.exchange — opacity, y
- 26.50 s–26.75 s: div#scene05-thread-scroll.thread-scroll — y
- 26.50 s–26.50 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.50 s–26.50 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.50 s–26.75 s: div.exchange — opacity, y
- 26.75 s–26.75 s: div#scene05-thread-scroll.thread-scroll — y
- 26.75 s–26.75 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.75 s–26.75 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.75 s–26.75 s: div.exchange — opacity, y
- 26.75 s–26.75 s: div#scene05-thread-scroll.thread-scroll — y
- 26.75 s–26.75 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.75 s–26.75 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.75 s–26.75 s: div.exchange — opacity, y
- 26.75 s–26.75 s: div#scene05-thread-scroll.thread-scroll — y
- 26.75 s–26.75 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.75 s–26.75 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.75 s–26.75 s: div.exchange — opacity, y
- 26.75 s–27.00 s: canvas#global-halftone.clip — x, y, scale, filter
- 26.75 s–27.00 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 26.75 s–26.75 s: div#scene05-thread-scroll.thread-scroll — y
- 26.75 s–26.75 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.75 s–26.75 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.75 s–26.75 s: div.exchange — opacity, y
- 26.75 s–26.75 s: div#scene05-thread-scroll.thread-scroll — y
- 26.75 s–26.75 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.75 s–27.00 s: div#scene05-thread-scroll.thread-scroll — filter
- 26.75 s–26.75 s: function () { composer.textContent = "Keep nudging until it feels right..."; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.75 s–26.75 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.75 s–27.00 s: div.exchange — opacity, y
- 26.75 s–27.25 s: div.stage — x, y, filter
- 26.75 s–27.00 s: div#scene05-thread-scroll.thread-scroll — y
- 26.75 s–26.75 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 26.75 s–26.75 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 27.00 s–27.00 s: div.exchange — opacity, y
- 27.00 s–27.00 s: div#scene05-thread-scroll.thread-scroll — y
- 27.00 s–27.00 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 27.00 s–27.00 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 27.00 s–27.00 s: div.exchange — opacity, y
- 27.00 s–27.00 s: div#scene05-thread-scroll.thread-scroll — y
- 27.00 s–27.00 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 27.00 s–27.00 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 27.00 s–27.00 s: div.exchange — opacity, y
- 27.00 s–27.00 s: div#scene05-thread-scroll.thread-scroll — y
- 27.00 s–27.00 s: function () { composer.textContent = p; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 27.00 s–27.00 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 27.00 s–27.00 s: div.exchange — opacity, y
- 27.00 s–27.00 s: div#scene05-thread-scroll.thread-scroll — y
- 27.00 s–27.00 s: function () { composer.textContent = ""; } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 27.00 s–27.50 s: canvas#global-halftone.clip — x, y, scale, filter
- 27.00 s–27.50 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 27.25 s–27.25 s: div.stage — opacity, x, y, scale, filter
- 27.25 s–27.50 s: div.stage — x, y, filter
- 27.50 s–28.25 s: span.ask-text — clipPath
- 27.75 s–27.75 s: div.move-ghost — opacity
- 27.75 s–28.75 s: [object Object] — centerX, centerY
- 27.75 s–28.50 s: div.move-object — x
- 28.25 s–28.50 s: div.measure — scaleX
- 28.25 s–28.50 s: div.measure-label — y, opacity
- 28.75 s–29.25 s: canvas#global-halftone.clip — x, y, scale, filter
- 28.75 s–29.25 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 29.00 s–29.25 s: div.stage — x, y, filter
- 29.25 s–29.75 s: canvas#global-halftone.clip — x, y, scale, filter
- 29.25 s–29.75 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 29.25 s–29.25 s: div.stage — opacity, x, y, scale, filter
- 29.25 s–29.75 s: div.stage — x, y, filter
- 29.75 s–30.25 s: span.ask-text — clipPath
- 29.75 s–30.25 s: div.curve-card — x, opacity, filter
- 29.75 s–31.00 s: [object Object] — centerX, centerY
- 30.00 s–30.75 s: path — opacity, strokeDashoffset
- 30.50 s–30.75 s: div.curve-percent — scale, opacity, filter
- 31.00 s–31.25 s: canvas#global-halftone.clip — x, y, scale, filter
- 31.00 s–31.25 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend, massShiftY
- 31.00 s–31.25 s: div.stage — x, y, filter
- 31.25 s–31.75 s: canvas#global-halftone.clip — x, y, scale, filter
- 31.25 s–31.75 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend, massShiftY
- 31.25 s–31.25 s: div.stage — opacity, x, y, scale, filter
- 31.25 s–31.75 s: div.stage — x, y, filter
- 31.75 s–32.25 s: span.ask-text — clipPath
- 31.75 s–32.25 s: div.caption-frame — y, opacity, filter
- 31.75 s–33.25 s: [object Object] — centerX, centerY
- 32.25 s–32.25 s: span.caret — opacity
- 32.75 s–32.75 s: function () {
          const el = document.getElementById("scene08-caption");
          if (el) el.textContent = "Ship it.";
        } — lazy, onReverseComplete, onCompleteParams, onReverseCompleteParams
- 32.75 s–33.00 s: span#scene08-caption.caption-text — scale
- 33.25 s–33.50 s: canvas#global-halftone.clip — x, y, scale, filter
- 33.25 s–33.50 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 33.25 s–33.50 s: div.stage — scale, filter
- 33.25 s–33.50 s: div.stage — opacity
- 33.50 s–33.50 s: div.stage — opacity, x, y, scale, filter
- 33.50 s–34.00 s: div.stage — opacity, scale, filter
- 33.50 s–34.00 s: h1.h1 — scale, opacity, filter
- 33.50 s–34.00 s: canvas#global-halftone.clip — x, y, scale, filter
- 33.50 s–34.00 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 34.00 s–35.25 s: [object Object] — centerX, centerY
- 34.00 s–34.50 s: span.direct-word — opacity, filter
- 35.25 s–35.50 s: canvas#global-halftone.clip — x, y, scale, filter
- 35.25 s–35.50 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 35.25 s–35.50 s: div.stage — x, y, filter
- 35.50 s–36.00 s: canvas#global-halftone.clip — x, y, scale, filter
- 35.50 s–36.00 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 35.50 s–35.50 s: div.stage — opacity, x, y, scale, filter
- 35.50 s–36.00 s: div.stage — x, y, filter
- 36.00 s–36.50 s: div.editor-mock — x, opacity, filter
- 36.00 s–38.00 s: [object Object] — centerX, centerY
- 36.25 s–36.50 s: div.canvas-title — scale, boxShadow
- 36.50 s–37.00 s: div.tl-clip.tl-c1, div.tl-clip.tl-c2, div.tl-clip.tl-c3 — scaleY, opacity
- 36.75 s–37.00 s: div.click-cursor — opacity
- 37.00 s–37.75 s: div.click-cursor — x, y
- 37.75 s–37.75 s: div.click-cursor — scale
- 37.75 s–37.75 s: span.ib-glow — opacity
- 37.75 s–38.25 s: aside.editor-sidebar — x
- 37.75 s–38.00 s: div.click-cursor — scale
- 37.75 s–38.25 s: span.ib-glow — opacity
- 37.75 s–38.25 s: div.sb-row.sb-r1, div.sb-row.sb-r2, div.sb-row.sb-r3, div.sb-row.sb-r4 — opacity, x
- 38.00 s–38.50 s: canvas#global-halftone.clip — x, y, scale, filter
- 38.00 s–38.50 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 38.25 s–38.50 s: div.stage — scale, filter
- 38.25 s–38.50 s: div.stage — opacity
- 38.50 s–38.50 s: div.stage — opacity, x, y, scale, filter
- 38.50 s–39.00 s: div.stage — opacity, scale, filter
- 38.50 s–39.00 s: h1.h1 — scale, opacity, filter
- 38.50 s–39.00 s: canvas#global-halftone.clip — x, y, scale, filter
- 38.50 s–39.00 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 39.00 s–39.75 s: [object Object] — centerX, centerY
- 39.00 s–39.25 s: span.see-letter — scale, opacity, width
- 39.00 s–39.50 s: span.eyes-final — width, opacity, scale, rotation
- 39.75 s–40.25 s: canvas#global-halftone.clip — x, y, scale, filter
- 39.75 s–40.25 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 40.00 s–40.25 s: div.stage — scale, filter
- 40.00 s–40.25 s: div.stage — opacity
- 40.25 s–40.25 s: div.stage — opacity, x, y, scale, filter
- 40.25 s–40.75 s: div.stage — opacity, scale, filter
- 40.25 s–40.75 s: h1.h1 — scale, opacity, filter
- 40.25 s–40.75 s: canvas#global-halftone.clip — x, y, scale, filter
- 40.25 s–40.75 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 40.75 s–41.75 s: [object Object] — centerX, centerY
- 40.75 s–41.75 s: h1.h1 — y
- 41.75 s–42.25 s: canvas#global-halftone.clip — x, y, scale, filter
- 41.75 s–42.25 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 42.00 s–42.25 s: div.stage — scale, filter
- 42.00 s–42.25 s: div.stage — opacity
- 42.25 s–42.25 s: div.stage — opacity, x, y, scale, filter
- 42.25 s–42.75 s: div.stage — opacity, scale, filter
- 42.25 s–42.25 s: section#scene-00.scene.clip, section#scene-01.scene.clip, section#scene-01b.scene.clip, section#scene-01c.scene.clip, section#scene-02.scene.clip, section#scene-03.scene.clip, section#scene-04.scene.clip, section#scene-05.scene.clip, section#scene-06.scene.clip, section#scene-07.scene.clip, section#scene-08.scene.clip, section#scene-10.scene.clip, section#scene-11.scene.clip, section#scene-12.scene.clip, section#scene-13.scene.clip — opacity
- 42.25 s–42.75 s: canvas#global-halftone.clip — x, y, scale, filter
- 42.25 s–42.75 s: [object Object] — density, radius, lift, centerX, centerY, palette, wash, warp, shapeScale, ribbonScale, blend
- 42.75 s–44.75 s: [object Object] — centerX, centerY
