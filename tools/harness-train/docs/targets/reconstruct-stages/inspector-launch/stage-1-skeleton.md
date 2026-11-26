# inspector-launch-v1: the plan

1920×1080, 44.97 s.

## Scenes and what is in them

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
    svg viewBox=0 0 28 34  (+1 inside)
  div#inspector-panel.clip
    div.panel-section  (+3 inside)
    div.panel-section  (+11 inside)
    div.panel-section  (+8 inside)
    div.panel-section  (+6 inside)
    div.panel-section  (+14 inside)
  div#color-picker.clip
    div [text]
    div.picker-gradient  (+1 inside)
    div.hue-bar  (+1 inside)
    div [text]
    div.hex-field  (+4 inside)
  div#font-list.clip
    div.font-list-header [text]
    div.font-search [text]
    div.font-tabs  (+2 inside)
    div#fo-inter.font-option  (+2 inside)
    div#fo-fraunces.font-option  (+2 inside)
    div#fo-plex.font-option  (+2 inside)
    div#fo-georgia.font-option  (+2 inside)
  section#scene-00.scene.clip
    div.stage  (+12 inside)
  section#scene-01.scene.clip
    div.stage  (+5 inside)
  section#scene-01b.scene.clip
    div.stage  (+31 inside)
  section#scene-01c.scene.clip
    div.stage  (+5 inside)
  section#scene-02.scene.clip
    div.stage  (+16 inside)
  section#scene-03.scene.clip
    div.stage  (+12 inside)
  section#scene-04.scene.clip
    div.stage  (+34 inside)
  section#scene-05.scene.clip
    div.stage  (+316 inside)
  section#scene-06.scene.clip
    div.stage  (+8 inside)
  section#scene-07.scene.clip
    div.stage  (+11 inside)
  section#scene-08.scene.clip
    div.stage  (+7 inside)
  section#scene-10.scene.clip
    div.stage  (+3 inside)
  section#scene-11.scene.clip
    div.stage  (+24 inside)
  section#scene-12.scene.clip
    div.stage  (+5 inside)
  section#scene-13.scene.clip
    div.stage  (+2 inside)
  section#scene-14.scene.clip
    div.stage  (+1 inside)
```

## Beats (each scene's windows, times to a quarter second; 514 tweens in all)

- 0.00 s–1.00 s: div#green-flash.clip — div#green-flash.clip (opacity)
- 0.00 s–2.25 s: div#logo-container.clip — div#logo-container.clip (xPercent, yPercent, scale, opacity, filter, x)
- 0.00 s–13.00 s: canvas#global-halftone.clip — canvas#global-halftone.clip (x, y, scale, filter)
- 2.00 s–3.50 s: div#inspector-text.clip — div#inspector-text.clip, span#l-I.letter, span#l-n.letter, span#l-p.letter and 6 more (opacity, xPercent, yPercent, x, y, filter)
- 2.75 s–4.25 s: div#mag-glass.clip — div#mag-glass.clip, div#mag-text-clone (left, top, xPercent, yPercent, scale, opacity)
- 3.75 s–4.50 s: div#logo-container.clip — div#logo-container.clip (xPercent, yPercent, x, opacity, filter)
- 4.50 s–5.50 s: div#inspector-text.clip — div#inspector-text.clip (fontSize, xPercent, yPercent, x, y)
- 5.25 s–9.75 s: div#cursor.clip — div#cursor.clip (left, top, opacity, x, y)
- 5.75 s–7.25 s: div#selection-highlight.clip — div#selection-highlight.clip (left, top, width, height, opacity, x)
- 6.50 s–11.25 s: div#inspector-text.clip — div#inspector-text.clip, span#l-t.letter (x, color, fontFamily, scale, xPercent, yPercent)
- 6.50 s–11.25 s: div#inspector-panel.clip — div#inspector-panel.clip, span#cl-0, span#cl-1, div#color-swatch and 15 more (right, opacity, backgroundColor, borderColor)
- 7.25 s–8.50 s: div#color-picker.clip — div#color-picker.clip, div#picker-circle, span#hx-0, span#hx-1 and 3 more (yPercent, scale, opacity, left, top, backgroundColor)
- 8.50 s–9.50 s: div#font-list.clip — div#fo-inter.font-option, div#font-list.clip, span#fs-inter.font-source, div#fo-fraunces.font-option and 5 more (backgroundColor, color, yPercent, scale, opacity)
- 10.75 s–11.00 s: div#selection-highlight.clip — div#selection-highlight.clip (opacity)
- 10.75 s–11.25 s: div#cursor.clip — div#cursor.clip (left, opacity)
- 10.75 s–13.00 s: section#scene-00.scene.clip — div.stage, span.typed, span.dark-caret, div.dark-prompt and 2 more (opacity, x, y, scale, filter, innerText)
- 13.00 s–14.50 s: section#scene-01.scene.clip — span.opener-word.w2.video-word, h1.opener (--grad-clip, --grad-pos, x)
- 14.25 s–15.25 s: canvas#global-halftone.clip — canvas#global-halftone.clip (x, y, scale, filter)
- 14.50 s–15.25 s: section#scene-00.scene.clip — div.stage (opacity, scale, filter, x, y)
- 15.25 s–15.75 s: section#scene-01b.scene.clip — span.agent-inner (rotationY)
- 16.25 s–18.50 s: canvas#global-halftone.clip — canvas#global-halftone.clip (x, y, scale, filter)
- 16.25 s–18.50 s: section#scene-00.scene.clip — div.stage (opacity, scale, filter, x, y)
- 16.50 s–17.50 s: section#scene-01c.scene.clip — div.bfn-but, div.bfn-for, div.bfn-now (y, opacity, filter, scale)
- 18.00 s–19.75 s: section#scene-02.scene.clip — div.glass-frame, div.vt-handle, div.vt-progress, span.vs-word.vs-w5.vs-close (opacity, filter, left, width, rotation, y)
- 19.75 s–20.50 s: canvas#global-halftone.clip — canvas#global-halftone.clip (x, y, scale, filter)
- 19.75 s–20.50 s: section#scene-00.scene.clip — div.stage (x, y, filter, opacity, scale)
- 20.50 s–21.50 s: section#scene-03.scene.clip — h1.h1.serif, span.ship-letter, span.ship-final (scale, opacity, filter, width, rotation)
- 21.50 s–22.25 s: canvas#global-halftone.clip — canvas#global-halftone.clip (x, y, scale, filter)
- 21.50 s–22.25 s: section#scene-00.scene.clip — div.stage (x, y, filter, opacity, scale)
- 21.75 s–25.00 s: section#scene-04.scene.clip — div.claude-app, div.composer-text, div.composer-send, div.bubble.user and 1 more (y, opacity, filter, clipPath, scale)
- 23.75 s–24.75 s: canvas#global-halftone.clip — canvas#global-halftone.clip (x, y, scale, filter)
- 24.25 s–24.25 s: section#scene-00.scene.clip — div.stage (opacity, x, y, scale, filter)
- 24.25 s–27.00 s: section#scene-05.scene.clip — div#scene05-thread-scroll.thread-scroll, div.exchange (y, filter, opacity)
- 26.75 s–27.50 s: canvas#global-halftone.clip — canvas#global-halftone.clip (x, y, scale, filter)
- 26.75 s–27.50 s: section#scene-00.scene.clip — div.stage (x, y, filter, opacity, scale)
- 27.50 s–28.50 s: section#scene-06.scene.clip — span.ask-text, div.move-ghost, div.move-object, div.measure and 1 more (clipPath, opacity, x, scaleX, y)
- 28.75 s–29.75 s: canvas#global-halftone.clip — canvas#global-halftone.clip (x, y, scale, filter)
- 29.00 s–29.75 s: section#scene-00.scene.clip — div.stage (x, y, filter, opacity, scale)
- 29.75 s–30.25 s: section#scene-06.scene.clip — span.ask-text (clipPath)
- 29.75 s–30.75 s: section#scene-07.scene.clip — div.curve-card, div.curve-percent (x, opacity, filter, scale)
- 30.00 s–30.75 s: div#cursor.clip — path (opacity, strokeDashoffset)
- 31.00 s–31.75 s: canvas#global-halftone.clip — canvas#global-halftone.clip (x, y, scale, filter)
- 31.00 s–31.75 s: section#scene-00.scene.clip — div.stage (x, y, filter, opacity, scale)
- 31.75 s–32.25 s: section#scene-06.scene.clip — span.ask-text (clipPath)
- 31.75 s–33.00 s: section#scene-08.scene.clip — div.caption-frame, span.caret, span#scene08-caption.caption-text (y, opacity, filter, scale)
- 33.25 s–34.00 s: canvas#global-halftone.clip — canvas#global-halftone.clip (x, y, scale, filter)
- 33.25 s–34.00 s: section#scene-00.scene.clip — div.stage (opacity, scale, filter, x, y)
- 33.50 s–34.50 s: section#scene-10.scene.clip — h1.h1, span.direct-word (scale, opacity, filter)
- 35.25 s–36.00 s: canvas#global-halftone.clip — canvas#global-halftone.clip (x, y, scale, filter)
- 35.25 s–36.00 s: section#scene-00.scene.clip — div.stage (x, y, filter, opacity, scale)
- 36.00 s–38.25 s: section#scene-11.scene.clip — div.editor-mock, div.canvas-title, div.click-cursor, span.ib-glow and 1 more (x, opacity, filter, scale, boxShadow, y)
- 38.00 s–40.75 s: canvas#global-halftone.clip — canvas#global-halftone.clip (x, y, scale, filter)
- 38.25 s–39.00 s: section#scene-00.scene.clip — div.stage (opacity, scale, filter, x, y)
- 38.50 s–39.00 s: section#scene-10.scene.clip — h1.h1 (scale, opacity, filter)
- 39.00 s–39.50 s: section#scene-12.scene.clip — span.see-letter, span.eyes-final (scale, opacity, width, rotation)
- 40.00 s–40.75 s: section#scene-00.scene.clip — div.stage (opacity, scale, filter, x, y)
- 40.25 s–41.75 s: section#scene-10.scene.clip — h1.h1 (scale, opacity, filter, y)
- 41.75 s–42.75 s: canvas#global-halftone.clip — canvas#global-halftone.clip (x, y, scale, filter)
- 42.00 s–42.75 s: section#scene-00.scene.clip — div.stage (opacity, scale, filter, x, y)
