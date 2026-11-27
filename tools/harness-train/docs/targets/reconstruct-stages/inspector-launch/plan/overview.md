# inspector-launch-v1

1920×1080, 44.97 s. Pictures: one every 0.5 s (90), named by their time.

The part files are in {PLAN}: read one when you build that part.

## Libraries the page loads (its CDN URLs become local files when the page is checked or rendered)

- gsap@3.14.2: dist/gsap.min.js, dist/CustomEase.min.js
- lottie-web@5.12.2: build/player/lottie.min.js

## The parts, in order of first move

- 00-drawn-from-code.md: canvas state and calls, all film (its code: code.md)
- 01-global-halftone-clip.md: canvas#global-halftone.clip — 0.00–13.00 s, 14.36–18.49 s, 19.64–20.49 s, 21.52–22.37 s, 23.74–24.74 s, 26.75–27.60 s, 28.84–29.69 s, 30.94–31.79 s, 33.25–34.10 s, 35.14–35.99 s, 38.06–40.70 s, 41.85–42.70 s
- 02-green-flash-clip.md: div#green-flash.clip — 0.00–1.00 s
- 03-logo-container-clip.md: div#logo-container.clip — 0.00–2.25 s, 3.75–4.58 s
- 04-inspector-text-clip.md: div#inspector-text.clip — 2.08–5.43 s, 6.52–11.32 s
- 05-mag-glass-clip.md: div#mag-glass.clip — 2.75–4.35 s
- 06-cursor-clip.md: div#cursor.clip — 5.18–9.69 s, 10.74–11.31 s
- 07-selection-highlight-clip.md: div#selection-highlight.clip — 5.85–7.18 s, 10.74–10.99 s
- 08-inspector-panel-clip.md: div#inspector-panel.clip — 6.52–11.24 s
- 09-color-picker-clip.md: div#color-picker.clip — 7.32–8.38 s
- 10-font-list-clip.md: div#font-list.clip — 8.45–9.48 s
- 11-scene-00-scene-clip.md: section#scene-00.scene.clip — 10.74–12.47 s, 42.17–42.17 s
- 12-scene-01-scene-clip.md: section#scene-01.scene.clip — 12.47–14.68 s, 42.17–42.17 s
- 13-scene-01b-scene-clip.md: section#scene-01b.scene.clip — 14.68–16.48 s, 42.17–42.17 s
- 14-scene-01c-scene-clip.md: section#scene-01c.scene.clip — 16.48–18.07 s, 42.17–42.17 s
- 15-scene-02-scene-clip.md: section#scene-02.scene.clip — 18.07–20.07 s, 42.17–42.17 s
- 16-scene-03-scene-clip.md: section#scene-03.scene.clip — 20.07–21.77 s, 42.17–42.17 s
- 17-scene-04-scene-clip.md: section#scene-04.scene.clip — 21.77–23.39 s, 42.17–42.17 s
- 18-scene-05-scene-clip.md: section#scene-05.scene.clip — 24.17–27.18 s, 42.17–42.17 s
- 19-scene-06-scene-clip.md: section#scene-06.scene.clip — 27.18–29.27 s, 42.17–42.17 s
- 20-scene-07-scene-clip.md: section#scene-07.scene.clip — 29.27–31.37 s, 42.17–42.17 s
- 21-scene-08-scene-clip.md: section#scene-08.scene.clip — 31.37–33.57 s, 42.17–42.17 s
- 22-scene-10-scene-clip.md: section#scene-10.scene.clip — 33.57–35.57 s, 42.17–42.17 s
- 23-scene-11-scene-clip.md: section#scene-11.scene.clip — 35.57–38.38 s, 42.17–42.17 s
- 24-scene-12-scene-clip.md: section#scene-12.scene.clip — 38.38–40.17 s, 42.17–42.17 s
- 25-scene-13-scene-clip.md: section#scene-13.scene.clip — 40.17–42.17 s
- 26-scene-14-scene-clip.md: section#scene-14.scene.clip — 42.17–42.67 s
- 27-soundtrack.md: audio#soundtrack — still (no moves)

## Custom eases (their function is in code.md)

```js
CustomEase.create("springHard", springEase(180, 14));
CustomEase.create("springSoft", springEase(120, 18));
CustomEase.create("springHeavy", springEase(80, 22));
```

## Global CSS (root, body, and rules shared across parts)

```css
* { box-sizing: border-box; }
html,
      body { margin: 0; width: 1920px; height: 1080px; overflow: hidden; background: #07100c; }
[data-composition-id="inspector-launch-v1"] { position: relative; width: 1920px; height: 1080px; overflow: hidden; color: #fff8e9; background: #07100c; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
.mono { font-family: "IBM Plex Mono", "SF Mono", ui-monospace, monospace; }
.claude { width: 1120px; height: 700px; overflow: hidden; border: 1px solid #e5e0d1; border-radius: 34px; color: #3d3929; background: #f5f4ed; box-shadow: 0 46px 130px rgba(0, 0, 0, 0.38); }
.claude-topbar { height: 76px; padding: 0 34px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #ebe7db; background: #faf9f5; font-size: 22px; }
.claude-left,
      .claude-right { display: flex; align-items: center; gap: 18px; }
.claude-thread { padding: 84px 112px 0; display: flex; flex-direction: column; gap: 44px; }
.user-bubble { align-self: flex-end; max-width: 690px; padding: 26px 32px; border: 1px solid #e5e0d1; border-radius: 28px; background: #f0ece0; font-size: 34px; font-weight: 600; line-height: 1.28; }
.ai-row { display: flex; align-items: flex-start; gap: 22px; max-width: 760px; font-size: 33px; line-height: 1.34; }
.ai-avatar { width: 48px; height: 48px; flex: 0 0 48px; border: 1px solid #e5e0d1; border-radius: 13px; background: #fff; }
.claude-composer { position: absolute; left: 50%; bottom: 120px; width: 900px; height: 116px; transform: translateX(-50%); border: 1px solid #e5e0d1; border-radius: 28px; background: #fff; box-shadow: 0 12px 44px rgba(61, 57, 41, 0.08); }
.send { position: absolute; right: 26px; bottom: 24px; width: 54px; height: 54px; display: grid; place-items: center; border-radius: 17px; background: #d97757; }
.send::before { content: ""; width: 20px; height: 20px; border-left: 4px solid #fff; border-top: 4px solid #fff; transform: translateY(4px) rotate(45deg); }
.claude.firehose .claude-thread { position: relative; height: 498px; padding-top: 58px; overflow: hidden; }
.prompt-shot { position: absolute; right: var(--r); top: var(--t); max-width: 610px; padding: 22px 28px; border: 1px solid #e5e0d1; border-radius: 25px; background: #f0ece0; color: #3d3929; font-size: var(--fs); font-weight: 650; line-height: 1.22; box-shadow: 0 16px 36px rgba(61, 57, 41, 0.09); opacity: var(--op); }
.prompt-shot:nth-child(2n) { right: auto; left: var(--l); background: #fff; }
.claude.firehose .composer-text { color: #6b6757; }
.placeholder { width: 1180px; height: 620px; display: grid; place-items: center; border: 3px dashed rgba(255, 248, 233, 0.34); border-radius: 38px; color: rgba(255, 248, 233, 0.68); background: rgba(255, 248, 233, 0.08); text-align: center; backdrop-filter: blur(8px); }
.placeholder strong { display: block; margin-bottom: 18px; color: #fff8e9; font-size: 72px; }
.eyes { display: inline-block; transform: translateY(8px); }
```
