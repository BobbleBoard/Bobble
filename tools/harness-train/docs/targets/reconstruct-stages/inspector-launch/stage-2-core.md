# inspector-launch-v1: the core

## Layout and colour (the finished CSS, without its finishing touches)

```css
* {
  box-sizing: border-box;
}
html,
      body {
  margin: 0;
  width: 1920px;
  height: 1080px;
  overflow: hidden;
  background: #07100c;
}
[data-composition-id="inspector-launch-v1"] {
  position: relative;
  width: 1920px;
  height: 1080px;
  overflow: hidden;
  color: #fff8e9;
  background: #07100c;
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}
#global-halftone {
  position: absolute;
  left: -1200px;
  top: -1100px;
  width: 4320px;
  height: 3300px;
  z-index: 0;
  transform-origin: 50% 50%;
}
#green-flash {
  position: absolute;
  inset: 0;
  z-index: 50;
  background: #142017;
}
#logo-container {
  position: absolute;
  z-index: 2;
  left: 50%;
  top: 50%;
}
#logo-container img {
  width: 1225px;
  height: auto;
  display: block;
}
#inspector-text {
  position: absolute;
  z-index: 2;
  left: 50%;
  top: 50%;
  font-size: 120px;
  font-weight: 900;
  color: #fff8e9;
  opacity: 0;
}
#inspector-text .letter {
  display: inline-block;
  position: relative;
}
#mag-glass {
  position: absolute;
  z-index: 3;
  width: 220px;
  height: 220px;
  border-radius: 50%;
  overflow: hidden;
  background: radial-gradient(circle, rgba(69,216,110,0.18) 1.2px, transparent 1.2px), radial-gradient(circle, rgba(25,183,213,0.12) 1px, transparent 1px), radial-gradient(circle at 30% 40%, rgba(69,216,110,0.06), transparent 60%), #080f0b;
  background-size: 10px 10px, 14px 14px, 100% 100%, 100% 100%;
  background-position: 0 0, 5px 5px, 0 0, 0 0;
  opacity: 0;
}
#mag-text-clone {
  position: absolute;
  font-family: Inter, ui-sans-serif, system-ui, sans-serif;
  font-weight: 800;
  font-size: 288px;
  color: #fff8e9;
  z-index: 1;
}
#mag-overlay {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  z-index: 2;
  background: radial-gradient(circle at 32% 28%, rgba(255,255,255,0.22), transparent 45%), radial-gradient(circle at 22% 18%, rgba(255,255,255,0.35), transparent 12%), radial-gradient(circle at center, transparent 65%, rgba(0,0,0,0.4) 100%);
}
#mag-ring {
  position: absolute;
  inset: -1px;
  border-radius: 50%;
  border: 4px solid rgba(255,248,233,0.6);
  z-index: 3;
}
#mag-handle {
  position: absolute;
  bottom: -32px;
  right: -32px;
  width: 12px;
  height: 48px;
  background: rgba(255,248,233,0.55);
  border-radius: 6px;
  transform-origin: top center;
  z-index: 4;
}
#cursor {
  position: absolute;
  z-index: 10;
  opacity: 0;
}
#cursor svg {
  width: 32px;
  height: 38px;
}
#selection-highlight {
  position: absolute;
  z-index: 2;
  background: rgba(25,183,213,0.28);
  border: 1px solid rgba(25,183,213,0.45);
  border-radius: 4px;
  opacity: 0;
}
#inspector-panel {
  position: absolute;
  z-index: 5;
  right: -460px;
  top: 0;
  bottom: 0;
  width: 440px;
  background: #111b15;
  border-left: 1px solid rgba(255,248,233,0.08);
  border-radius: 24px 0 0 24px;
  padding: 32px 24px;
  font-size: 13px;
  color: rgba(255,248,233,0.6);
}
.panel-section {
  margin-bottom: 24px;
  padding-bottom: 18px;
  border-bottom: 1px solid rgba(255,248,233,0.06);
}
.panel-label {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  color: rgba(255,248,233,0.3);
  margin-bottom: 10px;
}
.panel-row {
  display: flex;
  gap: 10px;
  margin-bottom: 8px;
}
.panel-field {
  flex: 1;
  padding: 8px 10px;
  background: rgba(255,248,233,0.04);
  border: 1px solid rgba(255,248,233,0.08);
  border-radius: 10px;
  font-size: 13px;
  color: rgba(255,248,233,0.7);
  font-family: "IBM Plex Mono", monospace;
}
.panel-field .fl {
  font-size: 10px;
  color: rgba(255,248,233,0.3);
  margin-right: 4px;
}
#color-swatch {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  border: 1px solid rgba(255,248,233,0.12);
  background: #fff8e9;
}
.font-dropdown {
  padding: 8px 12px;
  background: rgba(255,248,233,0.04);
  border: 1px solid rgba(255,248,233,0.08);
  border-radius: 10px;
  font-size: 13px;
  color: rgba(255,248,233,0.7);
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.font-dropdown::after {
  font-size: 12px;
  color: rgba(255,248,233,0.3);
}
#size-field {
  border-color: rgba(255,248,233,0.08);
}
#color-picker {
  position: absolute;
  z-index: 6;
  right: 460px;
  top: 50%;
  width: 280px;
  background: #0a0a0a;
  border: 1px solid rgba(255,248,233,0.1);
  border-radius: 18px;
  padding: 22px;
  opacity: 0;
}
.picker-gradient {
  width: 100%;
  height: 120px;
  border-radius: 10px;
  background: linear-gradient(to bottom, transparent, black), linear-gradient(to right, white, #19b7d5);
  margin-bottom: 14px;
  border: 1px solid rgba(255,248,233,0.08);
  position: relative;
}
#picker-circle {
  position: absolute;
  left: 18%;
  top: 12%;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 2px solid white;
}
.hue-bar {
  height: 14px;
  border-radius: 7px;
  background: linear-gradient(to right, red, yellow, lime, cyan, blue, magenta, red);
  margin-bottom: 14px;
  position: relative;
}
#hue-thumb {
  position: absolute;
  left: 53%;
  top: -3px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #19b7d5;
  border: 2px solid white;
}
.hex-field {
  padding: 10px 12px;
  background: rgba(255,248,233,0.04);
  border: 1px solid rgba(255,248,233,0.08);
  border-radius: 10px;
  font-family: "IBM Plex Mono", monospace;
  font-size: 15px;
  color: rgba(255,248,233,0.8);
}
#font-list {
  position: absolute;
  z-index: 6;
  right: 460px;
  top: 50%;
  width: 320px;
  background: #0d1510;
  border: 1px solid rgba(255,248,233,0.1);
  border-radius: 18px;
  overflow: hidden;
  opacity: 0;
}
.font-list-header {
  padding: 16px 16px 10px;
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  color: rgba(255,248,233,0.3);
}
.font-search {
  margin: 0 16px 10px;
  padding: 8px 12px;
  background: rgba(255,248,233,0.04);
  border: 1px solid rgba(255,248,233,0.08);
  border-radius: 10px;
  font-size: 12px;
  color: rgba(255,248,233,0.25);
  font-family: Inter, sans-serif;
}
.font-tabs {
  display: flex;
  gap: 6px;
  padding: 0 16px 10px;
}
.font-tab {
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 11px;
  color: rgba(255,248,233,0.4);
  background: rgba(255,248,233,0.04);
  border: 1px solid rgba(255,248,233,0.06);
}
.font-option {
  padding: 12px 16px;
  font-size: 14px;
  color: rgba(255,248,233,0.5);
  border-bottom: 1px solid rgba(255,248,233,0.04);
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.font-option .font-source {
  font-size: 9px;
  color: rgba(255,248,233,0.2);
  text-transform: uppercase;
}
.scene {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: grid;
  place-items: center;
  overflow: hidden;
  padding: 0;
}
.scene-content {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}
.stage {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 120px;
}
.h1 {
  margin: 0;
  max-width: 1600px;
  color: #fff8e9;
  font-size: 136px;
  font-weight: 950;
  line-height: 0.92;
  text-align: center;
}
.serif {
  font-family: Fraunces, Georgia, ui-serif, serif;
}
.mono {
  font-family: "IBM Plex Mono", "SF Mono", ui-monospace, monospace;
}
.video-word {
  display: inline-block;
  color: transparent;
  background: linear-gradient(90deg, #45d86e, #19b7d5, #f1b64a);
  background-clip: text;
}
.glass-frame {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 1680px;
  height: 945px;
  border-radius: 56px;
  background: linear-gradient( 160deg, rgba(255, 255, 255, 0.075) 0%, rgba(255, 255, 255, 0.025) 45%, rgba(255, 255, 255, 0.010) 70%, rgba(255, 255, 255, 0.055) 100% );
  border: 1px solid rgba(255, 255, 255, 0.16);
  transform-origin: 50% 50%;
}
#scene-02 > .stage {
  padding: 0;
}
.video-screen {
  position: absolute;
  left: 50px;
  top: 72.5px;
  width: 1580px;
  height: 720px;
  border-radius: 40px;
  background: #000;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  padding: 0 90px;
}
.video-timeline {
  position: absolute;
  left: 50px;
  bottom: 72.5px;
  width: 1580px;
  height: 50px;
  display: flex;
  align-items: center;
  gap: 22px;
  padding: 0 14px;
  color: rgba(255, 248, 233, 0.78);
}
.vt-play {
  width: 28px;
  height: 28px;
  flex: 0 0 28px;
  display: grid;
  place-items: center;
  color: rgba(255, 248, 233, 0.86);
}
.vt-play::before {
  width: 0;
  height: 0;
  border-style: solid;
  border-width: 9px 0 9px 14px;
  border-color: transparent transparent transparent currentColor;
}
.vt-time {
  font-family: "IBM Plex Mono", "SF Mono", ui-monospace, monospace;
  font-size: 18px;
  min-width: 56px;
  text-align: center;
}
.vt-track {
  flex: 1;
  position: relative;
  height: 4px;
  border-radius: 999px;
  background: rgba(255, 248, 233, 0.18);
}
.vt-progress {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 0%;
  background: #fff8e9;
  border-radius: 999px;
}
.vt-handle {
  position: absolute;
  left: 0%;
  top: 50%;
  width: 14px;
  height: 14px;
  margin-left: -7px;
  border-radius: 50%;
  background: #fff8e9;
}
.vs-line {
  display: flex;
  align-items: baseline;
  gap: 0.22em;
  flex-wrap: nowrap;
  color: #fff8e9;
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-weight: 950;
  font-size: 104px;
  line-height: 1;
}
.vs-word {
  display: inline-block;
}
.vs-close {
  transform-origin: 0% 100%;
}
.claude {
  width: 1120px;
  height: 700px;
  overflow: hidden;
  border: 1px solid #e5e0d1;
  border-radius: 34px;
  color: #3d3929;
  background: #f5f4ed;
}
.claude-topbar {
  height: 76px;
  padding: 0 34px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid #ebe7db;
  background: #faf9f5;
  font-size: 22px;
}
.claude-left,
      .claude-right {
  display: flex;
  align-items: center;
  gap: 18px;
}
.claude-mark {
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: #d97757;
}
.model-pill {
  padding: 10px 18px;
  border: 1px solid #e5e0d1;
  border-radius: 999px;
  background: #f0ece0;
  color: #6b6757;
  font-size: 20px;
}
.claude-thread {
  padding: 84px 112px 0;
  display: flex;
  flex-direction: column;
  gap: 44px;
}
.user-bubble {
  align-self: flex-end;
  max-width: 690px;
  padding: 26px 32px;
  border: 1px solid #e5e0d1;
  border-radius: 28px;
  background: #f0ece0;
  font-size: 34px;
  font-weight: 600;
  line-height: 1.28;
}
.ai-row {
  display: flex;
  align-items: flex-start;
  gap: 22px;
  max-width: 760px;
  font-size: 33px;
  line-height: 1.34;
}
.ai-avatar {
  width: 48px;
  height: 48px;
  flex: 0 0 48px;
  border: 1px solid #e5e0d1;
  border-radius: 13px;
  background: #fff;
}
.claude-composer {
  position: absolute;
  left: 50%;
  bottom: 120px;
  width: 900px;
  height: 116px;
  border: 1px solid #e5e0d1;
  border-radius: 28px;
  background: #fff;
}
.composer-text {
  position: absolute;
  left: 30px;
  top: 38px;
  color: #3d3929;
  font-size: 29px;
  font-weight: 520;
}
.send {
  position: absolute;
  right: 26px;
  bottom: 24px;
  width: 54px;
  height: 54px;
  display: grid;
  place-items: center;
  border-radius: 17px;
  background: #d97757;
}
.send::before {
  width: 20px;
  height: 20px;
  border-left: 4px solid #fff;
  border-top: 4px solid #fff;
}
.claude.firehose .claude-thread {
  position: relative;
  height: 498px;
  padding-top: 58px;
  overflow: hidden;
}
.prompt-shot {
  position: absolute;
  right: var(--r);
  top: var(--t);
  max-width: 610px;
  padding: 22px 28px;
  border: 1px solid #e5e0d1;
  border-radius: 25px;
  background: #f0ece0;
  color: #3d3929;
  font-size: var(--fs);
  font-weight: 650;
  line-height: 1.22;
  opacity: var(--op);
}
.prompt-shot:nth-child(2n) {
  right: auto;
  left: var(--l);
  background: #fff;
}
.claude.firehose .composer-text {
  color: #6b6757;
}
.ask {
  position: absolute;
  left: 50%;
  bottom: 120px;
  padding: 20px 30px;
  border: 1px solid rgba(255, 248, 233, 0.18);
  border-radius: 30px;
  color: #fff8e9;
  background: linear-gradient(180deg, rgba(22, 28, 22, 0.98), rgba(9, 15, 12, 0.98)), #10140f;
  font-size: 34px;
  font-weight: 850;
}
.ask-text {
  display: inline-block;
  clip-path: inset(0 100% 0 0);
}
.move-stage {
  position: relative;
  width: 980px;
  height: 420px;
}
.move-ghost,
      .move-object {
  position: absolute;
  left: 50%;
  top: 50%;
  padding: 34px 48px;
  border-radius: 18px;
  font-size: 92px;
  font-weight: 950;
  line-height: 1;
}
.move-ghost {
  border: 3px dashed rgba(255, 248, 233, 0.3);
  color: rgba(255, 248, 233, 0.2);
}
.move-object {
  left: calc(50% - 70px);
  border: 5px solid #45d86e;
  color: #fff8e9;
  background: rgba(255, 248, 233, 0.08);
}
.measure {
  position: absolute;
  left: calc(50% - 70px);
  top: 74%;
  width: 70px;
  height: 3px;
  background: #45d86e;
}
.measure::before,
      .measure::after {
  position: absolute;
  top: -12px;
  width: 3px;
  height: 27px;
  background: #45d86e;
}
.measure::before {
  left: 0;
}
.measure::after {
  right: 0;
}
.measure-label {
  position: absolute;
  left: calc(50% - 35px);
  top: calc(74% + 22px);
  color: #45d86e;
  font-size: 32px;
  font-weight: 850;
}
.curve-card {
  position: relative;
  width: 1120px;
  height: 520px;
  border: 1px solid rgba(255, 248, 233, 0.18);
  border-radius: 38px;
  background: rgba(255, 248, 233, 0.08);
}
.curve-card svg {
  position: absolute;
  inset: 70px 86px;
  width: calc(100% - 172px);
  height: calc(100% - 140px);
  overflow: visible;
}
.curve-percent {
  position: absolute;
  right: 78px;
  top: 58px;
  color: #45d86e;
  font-size: 76px;
  font-weight: 950;
}
.caption-frame {
  position: relative;
  width: 1180px;
  height: 560px;
  overflow: hidden;
  border-radius: 38px;
  border: 1px solid rgba(255, 248, 233, 0.18);
  background: radial-gradient(ellipse at 50% 40%, #1c2a25 0%, #0a1310 78%);
  display: grid;
  place-items: center;
}
.caption-line {
  display: flex;
  align-items: baseline;
  max-width: 1100px;
}
.caption-text {
  display: inline-block;
  color: #fff8e9;
  font-size: 96px;
  font-weight: 950;
  transform-origin: 50% 60%;
}
.caret {
  display: inline-block;
  width: 6px;
  height: 90px;
  margin-left: 14px;
  background: #fff8e9;
}
.placeholder {
  width: 1180px;
  height: 620px;
  display: grid;
  place-items: center;
  border: 3px dashed rgba(255, 248, 233, 0.34);
  border-radius: 38px;
  color: rgba(255, 248, 233, 0.68);
  background: rgba(255, 248, 233, 0.08);
  text-align: center;
}
.placeholder strong {
  display: block;
  margin-bottom: 18px;
  color: #fff8e9;
  font-size: 72px;
}
.direct-word {
  color: transparent;
  background: linear-gradient(90deg, #19b7d5, #45d86e);
  background-clip: text;
}
.not-eq {
  display: inline-block;
  margin: 0 0.06em;
  line-height: 1;
}
.not-eq-svg {
  display: inline-block;
  width: 0.78em;
  height: 0.78em;
  overflow: visible;
}
.not-eq-svg .ne-line {
  fill: none;
  stroke: #fff8e9;
  stroke-width: 14;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-dasharray: 100;
  stroke-dashoffset: 100;
}
.ship-letter {
  display: inline-block;
}
.ship-final {
  display: inline-block;
  width: 0;
  opacity: 0;
  overflow: hidden;
}
.editor-mock {
  position: relative;
  width: 1320px;
  height: 720px;
  border-radius: 28px;
  overflow: hidden;
  border: 1px solid rgba(255, 248, 233, 0.18);
  background: #0a1310;
}
.editor-toolbar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 64px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 22px;
  border-bottom: 1px solid rgba(255, 248, 233, 0.08);
  background: rgba(255, 248, 233, 0.03);
}
.toolbar-left {
  display: flex;
  align-items: center;
  gap: 10px;
  color: rgba(255, 248, 233, 0.55);
  font-family: "IBM Plex Mono", "SF Mono", ui-monospace, monospace;
  font-size: 14px;
  text-transform: uppercase;
}
.toolbar-left::before {
  display: inline-block;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #45d86e;
}
.inspector-btn {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 18px 10px 14px;
  border: 1px solid rgba(255, 248, 233, 0.28);
  border-radius: 10px;
  background: linear-gradient(180deg, rgba(255, 248, 233, 0.16) 0%, rgba(255, 248, 233, 0.06) 100%);
  color: #fff8e9;
  font-family: Inter, ui-sans-serif, system-ui, sans-serif;
  font-size: 20px;
  font-weight: 600;
}
.inspector-btn .ib-icon {
  position: relative;
  width: 22px;
  height: 18px;
  border: 2px solid #fff8e9;
  border-radius: 4px;
}
.inspector-btn .ib-icon::after {
  position: absolute;
  left: 11px;
  top: -2px;
  bottom: -2px;
  width: 2px;
  background: #fff8e9;
}
.inspector-btn .ib-glow {
  position: absolute;
  inset: -1px;
  border-radius: 10px;
  background: rgba(69, 216, 110, 0.32);
  opacity: 0;
}
.editor-canvas {
  position: absolute;
  left: 0;
  right: 0;
  top: 64px;
  bottom: 90px;
  display: flex;
}
.canvas-frame {
  flex: 1;
  position: relative;
  background: linear-gradient(90deg, rgba(255, 248, 233, 0.05) 0 1px, transparent 1px) 0 0 / 48px 48px, linear-gradient(0deg, rgba(255, 248, 233, 0.05) 0 1px, transparent 1px) 0 0 / 48px 48px, radial-gradient(ellipse at 50% 45%, #1a221e 0%, #0a1310 80%);
  display: grid;
  place-items: center;
}
.canvas-title {
  padding: 22px 38px;
  border: 3px solid #45d86e;
  border-radius: 12px;
  color: #fff8e9;
  font-size: 72px;
  font-weight: 950;
}
.editor-sidebar {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 360px;
  background: rgba(255, 248, 233, 0.05);
  border-left: 1px solid rgba(255, 248, 233, 0.14);
  padding: 36px 28px;
}
.editor-sidebar .sb-label {
  display: block;
  margin-bottom: 22px;
  color: rgba(255, 248, 233, 0.5);
  font-family: "IBM Plex Mono", "SF Mono", ui-monospace, monospace;
  font-size: 14px;
  text-transform: uppercase;
}
.editor-sidebar .sb-row {
  height: 38px;
  margin-bottom: 22px;
  border-radius: 999px;
  background: rgba(255, 248, 233, 0.18);
}
.editor-sidebar .sb-row.sb-r1 {
  width: 62%;
  background: #45d86e;
}
.editor-sidebar .sb-row.sb-r2 {
  width: 88%;
  background: #19b7d5;
}
.editor-sidebar .sb-row.sb-r3 {
  width: 72%;
  background: #f1b64a;
}
.editor-sidebar .sb-row.sb-r4 {
  width: 48%;
}
.editor-timeline {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 90px;
  padding: 24px 28px;
  display: flex;
  gap: 12px;
  border-top: 1px solid rgba(255, 248, 233, 0.08);
  background: rgba(255, 248, 233, 0.03);
}
.editor-timeline .tl-clip {
  flex: 1;
  border-radius: 8px;
  background: #45d86e;
}
.editor-timeline .tl-clip.tl-c2 {
  flex: 0.7;
  background: #19b7d5;
}
.editor-timeline .tl-clip.tl-c3 {
  flex: 1.15;
  background: #f1b64a;
}
.click-cursor {
  position: absolute;
  top: 0;
  left: 0;
  width: 36px;
  height: 36px;
  z-index: 20;
  opacity: 0;
}
.click-cursor svg {
  display: block;
  width: 100%;
  height: 100%;
}
.eyes {
  display: inline-block;
}
.see-letter,
      .eyes-final {
  display: inline-block;
}
.eyes-final {
  width: 0;
  opacity: 0;
  overflow: hidden;
}
.dark-prompt {
  position: relative;
  width: 1480px;
  min-height: 224px;
  padding: 44px 48px 36px;
  border: 1px solid rgba(255, 248, 233, 0.18);
  border-radius: 44px;
  background: linear-gradient(180deg, rgba(22, 28, 22, 0.98), rgba(9, 15, 12, 0.98)), #10140f;
}
.dark-prompt .prompt-text {
  min-height: 72px;
  padding-right: 160px;
  color: #fff8e9;
  font-size: 46px;
  font-weight: 650;
  line-height: 1.18;
  overflow: hidden;
}
.dark-prompt .typed {
  display: inline;
}
.dark-prompt .dark-caret {
  display: inline-block;
  width: 7px;
  height: 44px;
  margin-left: 6px;
  background: #d97757;
}
.dark-prompt .prompt-actions {
  position: absolute;
  right: 32px;
  bottom: 28px;
  display: flex;
  align-items: center;
  gap: 14px;
}
.dark-prompt .attach-btn,
      .dark-prompt .send-btn {
  display: grid;
  place-items: center;
  width: 60px;
  height: 60px;
  border-radius: 16px;
}
.dark-prompt .attach-btn {
  color: rgba(255, 248, 233, 0.54);
}
.dark-prompt .send-btn {
  background: #d97757;
}
.opener {
  margin: 0;
  color: #fff8e9;
  font-size: 116px;
  font-weight: 950;
  line-height: 1;
  text-align: center;
}
.opener-word {
  display: inline-block;
}
.agent-line {
  margin: 0;
  color: #fff8e9;
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 116px;
  font-weight: 950;
  line-height: 1;
  text-align: center;
}
.agent-line .al-prefix {
  display: inline-block;
}
.agent-flip {
  display: inline-block;
  position: relative;
  width: 360px;
  height: 150px;
  margin-left: 0.16em;
}
.agent-inner {
  position: absolute;
  inset: 0;
}
.agent-face,
      .agent-back {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
}
.agent-lottie {
  display: block;
  width: 240px;
  height: 240px;
}
.agent-lottie svg {
  display: block;
  width: 100%;
  height: 100%;
}
.butfornow {
  position: absolute;
  inset: 0;
  padding: 90px 220px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: stretch;
  overflow: hidden;
}
.bfn-but,
      .bfn-for,
      .bfn-now {
  display: block;
  margin: 0;
  line-height: 0.94;
}
.bfn-but {
  align-self: flex-start;
  font-family: Fraunces, Georgia, ui-serif, serif;
  font-style: italic;
  font-weight: 900;
  font-size: 200px;
  color: #f5c66a;
}
.bfn-for {
  align-self: center;
  font-family: Fraunces, Georgia, ui-serif, serif;
  font-style: italic;
  font-weight: 900;
  font-size: 180px;
  color: #d97757;
}
.bfn-now {
  align-self: flex-end;
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-weight: 950;
  font-size: 320px;
  line-height: 0.86;
  color: transparent;
  background: linear-gradient(105deg, #f7d27a 0%, #f1b64a 32%, #d97757 66%, #b8542a 100%);
  background-clip: text;
}
.opener .video-word {
  position: relative;
  display: inline-block;
  color: #fff8e9;
}
.opener .video-word::after {
  position: absolute;
  top: 0;
  left: 0;
  bottom: 0;
  right: -0.08em;
  color: transparent;
  background-image: linear-gradient(90deg, #62e58c 0%, #3cd3ef 33%, #ffc858 66%, #62e58c 100%);
  background-size: 220% 100%;
  background-position: var(--grad-pos) 0%;
  background-repeat: repeat-x;
  background-clip: text;
  clip-path: inset(0 var(--grad-clip) 0 0);
}
.claude-app {
  position: relative;
  width: 1280px;
  height: 760px;
  overflow: hidden;
  border: 1px solid rgba(255, 248, 233, 0.18);
  border-radius: 38px;
  color: #fff8e9;
  background: linear-gradient(180deg, rgba(22, 28, 22, 0.98), rgba(9, 15, 12, 0.98)), #10140f;
}
.claude-app .topbar {
  height: 76px;
  padding: 0 28px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid rgba(255, 248, 233, 0.12);
  background: rgba(7, 12, 9, 0.72);
}
.claude-app .tb-left,
      .claude-app .tb-right {
  display: flex;
  align-items: center;
  gap: 14px;
}
.claude-app .icon-btn {
  width: 38px;
  height: 38px;
  display: grid;
  place-items: center;
  color: rgba(255, 248, 233, 0.58);
}
.claude-app .logo-mark {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
}
.claude-app .project-name {
  color: #fff8e9;
  font-size: 22px;
  font-weight: 600;
}
.claude-app .model-pill {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 16px;
  border: 1px solid rgba(255, 248, 233, 0.14);
  border-radius: 999px;
  background: rgba(255, 248, 233, 0.07);
  color: rgba(255, 248, 233, 0.68);
  font-size: 18px;
  font-weight: 550;
}
.claude-app .user-avatar {
  width: 38px;
  height: 38px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: #d97757;
  color: #fff;
  font-size: 17px;
  font-weight: 700;
}
.claude-app .thread {
  position: absolute;
  left: 64px;
  right: 64px;
  top: 110px;
  bottom: 158px;
  overflow: hidden;
}
.claude-app .bubble.user {
  margin-left: auto;
  max-width: 720px;
  padding: 22px 28px;
  border: 1px solid rgba(255, 248, 233, 0.14);
  border-radius: 24px;
  background: rgba(255, 248, 233, 0.08);
  color: #fff8e9;
  font-size: 30px;
  font-weight: 600;
  line-height: 1.25;
}
.claude-app .reply-row {
  display: flex;
  align-items: flex-start;
  gap: 18px;
  margin-top: 32px;
  max-width: 880px;
  color: rgba(255, 248, 233, 0.9);
  font-size: 28px;
  line-height: 1.4;
}
.claude-app .reply-mark {
  flex: 0 0 44px;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  border: 1px solid rgba(255, 248, 233, 0.14);
  border-radius: 12px;
  background: rgba(255, 248, 233, 0.06);
}
.claude-app .composer {
  position: absolute;
  left: 64px;
  right: 64px;
  bottom: 36px;
  min-height: 100px;
  padding: 22px 24px 18px;
  border: 1px solid rgba(255, 248, 233, 0.18);
  border-radius: 22px;
  background: linear-gradient(180deg, rgba(22, 28, 22, 0.98), rgba(9, 15, 12, 0.98)), #10140f;
}
.claude-app .composer-text {
  min-height: 34px;
  padding-right: 130px;
  color: #fff8e9;
  font-size: 24px;
  font-weight: 600;
  overflow: hidden;
}
.claude-app .composer-actions {
  position: absolute;
  right: 18px;
  bottom: 14px;
  display: flex;
  align-items: center;
  gap: 12px;
}
.claude-app .composer-attach,
      .claude-app .composer-send {
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  border-radius: 12px;
}
.claude-app .composer-attach {
  color: rgba(255, 248, 233, 0.54);
}
.claude-app .composer-send {
  background: #d97757;
}
.claude-app .thread-scroll {
  position: absolute;
  left: 0;
  right: 0;
  top: 16px;
  display: flex;
  flex-direction: column;
  gap: 18px;
  align-items: stretch;
}
.claude-app .exchange {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.claude-app .user-row {
  display: flex;
  justify-content: flex-end;
}
.claude-app .user-row .ux-bubble {
  max-width: 720px;
  padding: 18px 24px;
  border: 1px solid rgba(255, 248, 233, 0.14);
  border-radius: 20px;
  background: rgba(255, 248, 233, 0.08);
  color: #fff8e9;
  font-size: 26px;
  font-weight: 500;
  line-height: 1.3;
}
.claude-app .claude-row {
  display: flex;
  gap: 14px;
  align-items: flex-start;
}
.claude-app .claude-row .claude-mark {
  width: 38px;
  height: 38px;
  flex: 0 0 38px;
  display: grid;
  place-items: center;
  border: 1px solid rgba(255, 248, 233, 0.14);
  border-radius: 10px;
  background: rgba(255, 248, 233, 0.06);
}
.claude-app .claude-row .claude-reply {
  padding-top: 4px;
  color: rgba(255, 248, 233, 0.9);
  font-size: 26px;
  font-weight: 500;
}
```

## Text

- span#l-I.letter: "I"
- span#l-n.letter: "n"
- span#l-s.letter: "s"
- span#l-p.letter: "p"
- span#l-e.letter: "e"
- span#l-c.letter: "c"
- span#l-t.letter: "t"
- span#l-o.letter: "o"
- span#l-r.letter: "r"
- div#mag-text-clone: "Inspector"
- div.panel-label: "Document"
- div: "Inspector"
- div: "#text-layer"
- div.panel-label: "Layout"
- div.panel-field: "X 192px"
- span.fl: "X"
- div.panel-field: "Y 420px"
- span.fl: "Y"
- div.panel-field: "W 1344px"
- span.fl: "W"
- div.panel-field: "H 156px"
- span.fl: "H"
- div.panel-label: "Color"
- span#cl-0: "rgb(255,248,233)"
- span#cl-1: "rgb(142,216,220)"
- span#cl-2: "rgb(76,200,217)"
- span#cl-3: "rgb(25,183,213)"
- div.panel-label: "Font"
- span#fd-inter: "Inter"
- span#fd-fraunces: "Fraunces"
- span#fd-plex: "IBM Plex Mono"
- span#fd-georgia: "Georgia"
- div.panel-label: "Size"
- span.fl: "Size"
- span#sv-120: "120px"
- span#sv-sel: "120"
- span#sv-caret: "|"
- span#sv-3a: "3|"
- span: "|"
- span#sv-36: "36|"
- span: "|"
- span#sv-360: "360px"
- span#sv-4a: "4|"
- span: "|"
- span#sv-48: "48px"
- div: "Stroke color"
- div: "HEX"
- span#hx-0: "#FFF8E9"
- span#hx-1: "#8ED8DC"
- span#hx-2: "#4CC8D9"
- span#hx-3: "#19B7D5"
- div.font-list-header: "Font Family"
- div.font-search: "Search fonts"
- div.font-tab: "Local"
- div.font-tab: "Import"
- span: "Inter"
- span#fs-inter.font-source: "Current"
- span: "Fraunces"
- span#fs-fraunces.font-source: "Google"
- span: "IBM Plex Mono"
- span#fs-plex.font-source: "Google"
- span: "Georgia"
- span#fs-georgia.font-source: "Local"
- span.opener-word.w1: "Creating"
- span.opener-word.w2.video-word: "video"
- span.opener-word.w3: "should be easy."
- span.al-prefix: "For You and Your"
- span.agent-face: "Agent"
- div.bfn-but: "But"
- div.bfn-for: "for"
- div.bfn-now: "now"
- span.vs-word.vs-w1: "Sometimes"
- span.vs-word.vs-w2: "AI"
- span.vs-word.vs-w3: "gets"
- span.vs-word.vs-w4: "you"
- span.vs-word.vs-w5.vs-close: "close"
- div.vt-time.vt-current: "0:00"
- div.vt-time.vt-total: "0:42"
- h1.h1.serif: "but close ship🚢"
- span.ship-letter: "s"
- span.ship-letter: "h"
- span.ship-letter: "i"
- span.ship-letter: "p"
- span.ship-final: "🚢"
- div.project-name: "HyperFrames Launch"
- div.model-pill: "Claude Opus 4.7"
- div.user-avatar: "J"
- div.bubble.user: "Can we try a different font?"
- div: "I'll update the title treatment and re-render the preview."
- div.composer-text: "Can we try a different font?"
- div.project-name: "HyperFrames Launch"
- div.model-pill: "Claude Opus 4.7"
- div.user-avatar: "J"
- div.ux-bubble: "Make this faster."
- div.claude-reply: "Done."
- div.ux-bubble: "Try a warmer color."
- div.claude-reply: "Done."
- div.ux-bubble: "Move left 20px."
- div.claude-reply: "Done."
- div.ux-bubble: "Less bounce."
- div.claude-reply: "Done."
- div.ux-bubble: "Slow the curve 20%."
- div.claude-reply: "Done."
- div.ux-bubble: "Try another font."
- div.claude-reply: "Done."
- div.ux-bubble: "Caption: Ship it."
- div.claude-reply: "Done."
- div.ux-bubble: "One frame later."
- div.claude-reply: "Done."
- div.ux-bubble: "Actually right."
- div.claude-reply: "Done."
- div.ux-bubble: "Bigger title."
- div.claude-reply: "Done."
- div.ux-bubble: "Cyan accent."
- div.claude-reply: "Done."
- div.ux-bubble: "Trim 4 frames."
- div.claude-reply: "Done."
- div.ux-bubble: "Snap to grid."
- div.claude-reply: "Done."
- div.ux-bubble: "Less blur."
- div.claude-reply: "Done."
- div.ux-bubble: "Hold longer."
- div.claude-reply: "Done."
- div.ux-bubble: "Quieter exit."
- div.claude-reply: "Done."
- div.ux-bubble: "Re-time."
- div.claude-reply: "Done."
- div.ux-bubble: "Sync the cut."
- div.claude-reply: "Done."
- div.ux-bubble: "Brighter dots."
- div.claude-reply: "Done."
- div.ux-bubble: "Just a hair more."
- div.claude-reply: "Done."
- div.ux-bubble: "Tighter."
- div.claude-reply: "Done."
- div.ux-bubble: "Nudge right."
- div.claude-reply: "Done."
- div.ux-bubble: "Still off."
- div.claude-reply: "Done."
- div.ux-bubble: "One more frame."
- div.claude-reply: "Done."
- div.ux-bubble: "0.05s later."
- div.claude-reply: "Done."
- div.ux-bubble: "Half a beat."
- div.claude-reply: "Done."
- div.ux-bubble: "Push it."
- div.claude-reply: "Done."
- div.ux-bubble: "Closer."
- div.claude-reply: "Done."
- div.ux-bubble: "Almost."
- div.claude-reply: "Done."
- div.ux-bubble: "Try again."
- div.claude-reply: "Done."
- div.ux-bubble: "Once more."
- div.claude-reply: "Done."
- div.ux-bubble: "Just so."
- div.claude-reply: "Done."
- div.composer-text: "Keep nudging until it feels right..."
- span.ask-text: "Move this left 20px."
- div.move-ghost: "Launch title"
- div.move-object: "Launch title"
- div.measure-label: "20px"
- span.ask-text: "Slow the curve by 20%."
- div.curve-percent: "-20%"
- span.ask-text: "Punchier caption."
- span#scene08-caption.caption-text: "Try the beta."
- h1.h1: "Edit the video directly."
- span.direct-word: "directly."
- div.toolbar-left: "untitled · 0:24"
- span.ib-label: "Inspector"
- div.canvas-title: "Title"
- span.sb-label: "Properties"
- h1.h1: "Change what you SEE👀."
- span.see-letter: "E"
- span.see-letter: "E"
- span.eyes-final: "👀"
- h1.h1: "Prompt less. Shape more."

## Shapes

- path: {"d":"M2 1L2 25.5L8.5 19.5L14.5 31L18.5 29L12.5 17.5L21 17.5L2 1Z","fill":"white","stroke":"black","stroke-width":"1.5","stroke-linejoin":"round"}
- path: {"d":"M21 11.5l-8.5 8.5a5 5 0 1 1-7-7l8.5-8.5a3.5 3.5 0 1 1 5 5L11 17.5a2 2 0 1 1-3-3l7-7","stroke":"currentColor","stroke-width":"1.6","fill":"none","stroke-linecap":"round","stroke-linejoin":"round"}
- path: {"d":"M12 5v14M5 12l7-7 7 7","stroke":"#fff","stroke-width":"2.2","fill":"none","stroke-linecap":"round","stroke-linejoin":"round"}
- defs: {}
- clippath#__lottie_element_2: {"id":"__lottie_element_2"}
- rect: {"width":"1080","height":"1080","x":"0","y":"0"}
- g: {"clip-path":"url(#__lottie_element_2)"}
- g: {"transform":"matrix(1,0,0,1,554.8519897460938,514.8519897460938)","opacity":"1","style":"display: block;"}
- g: {"opacity":"1","transform":"matrix(1,0,0,1,-14.85200023651123,91.14800262451172)"}
- path: {"fill":"rgb(255,255,255)","fill-opacity":"1","d":" M249.14849853515625,-4.14849853515625 C249.14849853515625,-4.14849853515625 249.14849853515625,4.14849853515625 249.14849853515625,4.14849853515625 C249.14849853515625,108.45759582519531 164.4575958251953,193.14849853515625 60.14849853515625,193.14849853515625 C60.14849853515625,193.14849853515625 "}
- g: {"transform":"matrix(1,0,0,1,536,582)","opacity":"1","style":"display: block;"}
- g: {"opacity":"1","transform":"matrix(1,0,0,1,0,0)"}
- path: {"stroke-linecap":"round","stroke-linejoin":"miter","fill-opacity":"0","stroke-miterlimit":"4","stroke":"rgb(255,255,255)","stroke-opacity":"1","stroke-width":"22","d":" M4,-169 C4,-222 38,-317 127,-363"}
- g: {"transform":"matrix(1,0,0,1,514,602)","opacity":"1","style":"display: block;"}
- g: {"opacity":"1","transform":"matrix(1,0,0,1,149,-383)"}
- path: {"fill":"rgb(255,255,255)","fill-opacity":"1","d":" M0,-53.117000579833984 C29.31527328491211,-53.117000579833984 53.117000579833984,-29.31527328491211 53.117000579833984,0 C53.117000579833984,29.31527328491211 29.31527328491211,53.117000579833984 0,53.117000579833984 C-29.31527328491211,53.117000579833984 -53.117000579833984,29.31527328491211 -53.1"}
- g: {"transform":"matrix(1,0,0,1,541.1389770507812,612.5780029296875)","opacity":"1","style":"display: block;"}
- g: {"opacity":"1","transform":"matrix(1,0,0,1,-1.1390000581741333,-27.577999114990234)"}
- path: {"fill":"rgb(0,0,0)","fill-opacity":"1","d":" M204.8614959716797,0 C204.8614959716797,0 204.8614959716797,0 204.8614959716797,0 C204.8614959716797,78.32675170898438 141.26625061035156,141.9219970703125 62.93949890136719,141.9219970703125 C62.93949890136719,141.9219970703125 -62.93949890136719,141.9219970703125 -62.93949890136719,141.9219970703"}
- g: {"transform":"matrix(1,0,0,1,569,576)","opacity":"1","style":"display: block;"}
- g: {"opacity":"1","transform":"matrix(1,0,0,1,-74.73200225830078,4.798999786376953)"}
- path: {"fill":"rgb(255,255,255)","fill-opacity":"1","d":" M14.267499923706055,-30.5314998626709 C14.267499923706055,-30.5314998626709 14.267499923706055,30.5314998626709 14.267499923706055,30.5314998626709 C14.267499923706055,38.405731201171875 7.874233245849609,44.79899978637695 0,44.79899978637695 C0,44.79899978637695 0,44.79899978637695 0,44.7989997863"}
- g: {"transform":"matrix(1,0,0,1,663,576)","opacity":"1","style":"display: block;"}
- g: {"opacity":"1","transform":"matrix(1,0,0,1,-74.73200225830078,4.798999786376953)"}
- path: {"fill":"rgb(255,255,255)","fill-opacity":"1","d":" M14.267499923706055,-30.5314998626709 C14.267499923706055,-30.5314998626709 14.267499923706055,30.5314998626709 14.267499923706055,30.5314998626709 C14.267499923706055,38.405731201171875 7.874233245849609,44.79899978637695 0,44.79899978637695 C0,44.79899978637695 0,44.79899978637695 0,44.7989997863"}
- path.ne-line.ne-top: {"pathLength":"100","d":"M 16 40 L 84 40","style":"stroke-dashoffset: 100px;"}
- path.ne-line.ne-bottom: {"pathLength":"100","d":"M 16 62 L 84 62","style":"stroke-dashoffset: 100px;"}
- path.ne-line.ne-slash: {"pathLength":"100","d":"M 28 82 L 72 18","style":"stroke-dashoffset: 100px;"}
- path: {"d":"M3 6h18M3 12h18M3 18h18","stroke":"currentColor","stroke-width":"1.8","stroke-linecap":"round","fill":"none"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- path: {"d":"M3 5l3 3 3-3","stroke":"currentColor","stroke-width":"1.6","fill":"none","stroke-linecap":"round","stroke-linejoin":"round"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- path: {"d":"M21 11.5l-8.5 8.5a5 5 0 1 1-7-7l8.5-8.5a3.5 3.5 0 1 1 5 5L11 17.5a2 2 0 1 1-3-3l7-7","stroke":"currentColor","stroke-width":"1.6","fill":"none","stroke-linecap":"round","stroke-linejoin":"round"}
- path: {"d":"M12 5v14M5 12l7-7 7 7","stroke":"#fff","stroke-width":"2.2","fill":"none","stroke-linecap":"round","stroke-linejoin":"round"}
- path: {"d":"M3 6h18M3 12h18M3 18h18","stroke":"currentColor","stroke-width":"1.8","stroke-linecap":"round","fill":"none"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- path: {"d":"M3 5l3 3 3-3","stroke":"currentColor","stroke-width":"1.6","fill":"none","stroke-linecap":"round","stroke-linejoin":"round"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- g: {"fill":"#D97757"}
- path: {"d":"M16 2 L17.4 12.6 L21.2 4.8 L18.7 13.3 L26.2 8.2 L19.5 14.8 L29.4 14 L19.6 16.6 L28 21.6 L18.8 17.8 L22.5 27.2 L16.8 18.4 L15.4 28.8 L14.7 18.2 L9.2 27.2 L13 17.8 L3.8 21.6 L12.3 16.6 L2.6 14 L12.4 14.8 L5.8 8.2 L13.3 13.3 L10.8 4.8 L14.6 12.6 Z"}
- path: {"d":"M21 11.5l-8.5 8.5a5 5 0 1 1-7-7l8.5-8.5a3.5 3.5 0 1 1 5 5L11 17.5a2 2 0 1 1-3-3l7-7","stroke":"currentColor","stroke-width":"1.6","fill":"none","stroke-linecap":"round","stroke-linejoin":"round"}
- path: {"d":"M12 5v14M5 12l7-7 7 7","stroke":"#fff","stroke-width":"2.2","fill":"none","stroke-linecap":"round","stroke-linejoin":"round"}
- line: {"x1":"40","y1":"240","x2":"840","y2":"240","stroke":"rgba(255,248,233,.2)","stroke-width":"4"}
- line: {"x1":"40","y1":"240","x2":"40","y2":"42","stroke":"rgba(255,248,233,.2)","stroke-width":"4"}
- path: {"d":"M 48 240 C 204 236, 264 164, 360 124 S 574 64, 838 48","fill":"none","stroke":"rgba(255,248,233,.18)","stroke-width":"18","stroke-linecap":"round"}
- path: {"d":"M 48 240 C 292 240, 366 196, 462 144 S 636 66, 838 48","fill":"none","stroke":"#45d86e","stroke-width":"14","stroke-linecap":"round","style":"stroke-dashoffset: 920px; stroke-dasharray: 920; opacity: 0;"}
- circle: {"cx":"462","cy":"144","r":"19","fill":"#45d86e","stroke":"#07100c","stroke-width":"7"}
- path: {"d":"M5 3 L5 24 L11 18 L15 28 L18 27 L14 17 L24 17 Z","fill":"#fff8e9","stroke":"#07100c","stroke-width":"1.4","stroke-linejoin":"round"}

## Timeline (exact)

- 0.00 s +0.00 s, custom: canvas#global-halftone.clip → {"x":60,"y":40,"scale":1.04,"filter":"hue-rotate(0deg) saturate(1.04) blur(0px)"}
- 0.00 s +0.00 s, custom: [object Object] → {"density":0.94,"radius":1,"lift":0.012800000000000011,"centerX":0.4727272727272727,"centerY":0.5089473684210527,"palette":0.4,"wash":0.06,"warp":0.22,"shapeScale":0.24,"ribbonScale":0.06,"blend":0,"phase":0,"flow":0,"ribbon":0,"massShiftY":0}
- 0.00 s +0.00 s, custom: () => drawHalftone(bgState) → {"lazy":false,"onCompleteParams":"null","onReverseCompleteParams":"null"}
- 0.00 s +44.97 s, none: [object Object] → {"flow":6.89,"phase":5.31,"ribbon":5.89}
- 0.00 s +0.00 s, custom: div#green-flash.clip → {"opacity":1}
- 0.00 s +1.00 s, springSoft: div#green-flash.clip → {"opacity":0}
- 0.00 s +0.00 s, custom: canvas#global-halftone.clip → {"x":40,"y":20,"scale":1.04,"filter":"hue-rotate(0deg) saturate(1.04) blur(0px)"}
- 0.00 s +1.33 s, sine.inOut: [object Object] → {"density":1.02,"wash":0.14,"palette":0.46}
- 0.00 s +0.00 s, custom: div#logo-container.clip → {"xPercent":-50,"yPercent":-50,"scale":0.05,"opacity":0,"filter":"blur(16px)"}
- 0.42 s +0.08 s, none: div#logo-container.clip → {"opacity":0.3}
- 0.42 s +0.68 s, springHard: div#logo-container.clip → {"xPercent":-50,"yPercent":-50,"scale":1,"opacity":1,"filter":"blur(0px)"}
- 0.58 s +0.60 s, springSoft: [object Object] → {"blend":0.42,"radius":1.1,"shapeScale":0.38,"density":1.05,"lift":0.07}
- 0.58 s +0.60 s, springSoft: canvas#global-halftone.clip → {"scale":1.08,"filter":"hue-rotate(4deg) saturate(1.12) blur(0px)"}
- 0.67 s +0.13 s, none: div#logo-container.clip → {"filter":"blur(0px) drop-shadow(3px 0 0 rgba(25,183,213,0.4)) drop-shadow(-3px 0 0 rgba(217,119,87,0.3))"} (from {"filter":"blur(0px)"})
- 0.80 s +0.25 s, springSoft: div#logo-container.clip → {"filter":"blur(0px)"}
- 0.92 s +1.33 s, springSoft: div#logo-container.clip → {"xPercent":-50,"yPercent":-50,"scale":0.57,"x":-435}
- 1.18 s +0.87 s, springHeavy: [object Object] → {"blend":0,"radius":1,"shapeScale":0.24,"density":1.02,"lift":0.03}
- 1.18 s +0.87 s, springHeavy: canvas#global-halftone.clip → {"scale":1.04,"filter":"hue-rotate(0deg) saturate(1.08) blur(0px)"}
- 1.42 s +1.33 s, sine.inOut: canvas#global-halftone.clip → {"x":-10}
- 1.42 s +1.33 s, sine.inOut: [object Object] → {"centerX":0.52,"centerY":0.55}
- 2.08 s +0.00 s, custom: div#inspector-text.clip → {"opacity":1,"xPercent":-50,"yPercent":-50,"x":435,"y":40}
- 2.17 s +0.83 s, springHeavy: span#l-I.letter → {"opacity":1,"x":0,"filter":"blur(0px)"} (from {"opacity":0,"x":40,"filter":"blur(4px)"})
- 2.24 s +0.83 s, springHeavy: span#l-n.letter → {"opacity":1,"x":0,"filter":"blur(0px)"} (from {"opacity":0,"x":40,"filter":"blur(4px)"})
- 2.30 s +0.83 s, springHeavy: span#l-s.letter → {"opacity":1,"x":0,"filter":"blur(0px)"} (from {"opacity":0,"x":40,"filter":"blur(4px)"})
- 2.37 s +0.83 s, springHeavy: span#l-p.letter → {"opacity":1,"x":0,"filter":"blur(0px)"} (from {"opacity":0,"x":40,"filter":"blur(4px)"})
- 2.44 s +0.83 s, springHeavy: span#l-e.letter → {"opacity":1,"x":0,"filter":"blur(0px)"} (from {"opacity":0,"x":40,"filter":"blur(4px)"})
- 2.50 s +0.83 s, springHeavy: span#l-c.letter → {"opacity":1,"x":0,"filter":"blur(0px)"} (from {"opacity":0,"x":40,"filter":"blur(4px)"})
- 2.57 s +0.83 s, springHeavy: span#l-t.letter → {"opacity":1,"x":0,"filter":"blur(0px)"} (from {"opacity":0,"x":40,"filter":"blur(4px)"})
- 2.64 s +0.83 s, springHeavy: span#l-o.letter → {"opacity":1,"x":0,"filter":"blur(0px)"} (from {"opacity":0,"x":40,"filter":"blur(4px)"})
- 2.71 s +0.83 s, springHeavy: span#l-r.letter → {"opacity":1,"x":0,"filter":"blur(0px)"} (from {"opacity":0,"x":40,"filter":"blur(4px)"})
- 2.75 s +1.34 s, sine.inOut: canvas#global-halftone.clip → {"filter":"hue-rotate(-4deg) saturate(1.06) blur(0px)"}
- 2.75 s +1.60 s, sine.inOut: [object Object] → {"centerX":0.48,"centerY":0.52,"palette":0.5}
- 2.75 s +0.00 s, custom: div#mag-glass.clip → {"left":"90%","top":"54%","xPercent":-50,"yPercent":-50,"scale":0,"opacity":1}
- 2.75 s +0.00 s, custom: div#mag-text-clone → {"x":-1342,"y":-72.88000000000011}
- 2.75 s +0.40 s, springSoft: div#mag-glass.clip → {"scale":1,"xPercent":-50,"yPercent":-50}
- 2.89 s +1.06 s, default: div#mag-glass.clip → {}
- 2.89 s +1.06 s, default: div#mag-text-clone → {}
- 3.75 s +0.83 s, springSoft: div#logo-container.clip → {"xPercent":-50,"yPercent":-50,"x":-1200,"opacity":0,"filter":"blur(12px)"}
- 3.95 s +0.40 s, power2.in: div#mag-glass.clip → {"top":"120%","scale":0.3,"opacity":0}
- 4.21 s +0.60 s, springSoft: [object Object] → {"blend":0.42,"radius":1.1,"shapeScale":0.38,"lift":0.07,"wash":0.2,"warp":0.27}
- 4.21 s +0.60 s, springSoft: canvas#global-halftone.clip → {"scale":1.12,"filter":"hue-rotate(-6deg) saturate(1.18) blur(2px)"}
- 4.43 s +1.00 s, springHeavy: div#inspector-text.clip → {"fontSize":"180px","xPercent":-50,"yPercent":-50,"x":0,"y":40}
- 4.78 s +0.87 s, springHeavy: [object Object] → {"blend":0,"radius":1,"shapeScale":0.24,"lift":0.03,"wash":0.14,"warp":0.22}
- 4.78 s +0.87 s, springHeavy: canvas#global-halftone.clip → {"scale":1.06,"filter":"hue-rotate(0deg) saturate(1.08) blur(0px)"}
- 5.18 s +1.67 s, sine.inOut: canvas#global-halftone.clip → {"x":-15}
- 5.18 s +1.67 s, sine.inOut: [object Object] → {"centerX":0.51,"centerY":0.54}
- 5.18 s +0.00 s, custom: div#cursor.clip → {"left":"8%","top":"88%","opacity":0}
- 5.18 s +0.08 s, custom: div#cursor.clip → {"opacity":1}
- 5.22 s +0.25 s, springSoft: div#cursor.clip → {"left":"35%","top":"55%"}
- 5.47 s +0.33 s, springSoft: div#cursor.clip → {"left":"59.5%","top":"43.7%"}
- 5.85 s +0.00 s, custom: div#selection-highlight.clip → {"left":"58.3%","top":"44.3%","width":"0%","height":"0%","opacity":0}
- 5.90 s +0.42 s, springSoft: div#selection-highlight.clip → {"opacity":1,"width":"4.5%","height":"18%"}
- 5.90 s +0.42 s, springSoft: div#cursor.clip → {"left":"61.5%","top":"61.7%"}
- 6.52 s +0.60 s, sine.inOut: canvas#global-halftone.clip → {"x":10}
- 6.52 s +0.80 s, springSoft: div#inspector-panel.clip → {"right":0}
- 6.52 s +0.66 s, springSoft: div#inspector-text.clip → {"x":-90}
- 6.52 s +0.66 s, springSoft: div#selection-highlight.clip → {"x":-90}
- 6.65 s +0.54 s, springSoft: div#cursor.clip → {"left":"72%","top":"55%","x":0,"y":0}
- 6.93 s +4.33 s, sine.inOut: canvas#global-halftone.clip → {"x":5}
- 6.93 s +4.33 s, sine.inOut: [object Object] → {"centerX":0.49,"centerY":0.52,"palette":0.48}
- 7.32 s +0.26 s, springSoft: div#cursor.clip → {"left":"79.3%","top":"30%"}
- 7.32 s +0.00 s, custom: div#color-picker.clip → {"yPercent":-50,"scale":0.9}
- 7.45 s +0.34 s, springSoft: div#color-picker.clip → {"opacity":1,"scale":1,"yPercent":-50}
- 7.58 s +0.20 s, springSoft: div#cursor.clip → {"left":"66%","top":"42%"}
- 7.58 s +0.20 s, springSoft: div#picker-circle → {"left":"22%","top":"18%"}
- 7.78 s +0.46 s, springSoft: div#cursor.clip → {"left":"72%","top":"43.5%"}
- 7.78 s +0.46 s, springSoft: div#picker-circle → {"left":"78%","top":"28%"}
- 7.78 s +0.16 s, none: span#l-t.letter → {"color":"#8ed8dc"}
- 7.78 s +0.16 s, none: div#color-swatch → {"backgroundColor":"#8ed8dc"}
- 7.78 s +0.00 s, custom: span#hx-0 → {"opacity":0}
- 7.78 s +0.00 s, custom: span#hx-1 → {"opacity":1}
- 7.78 s +0.00 s, custom: span#cl-0 → {"opacity":0}
- 7.78 s +0.00 s, custom: span#cl-1 → {"opacity":1}
- 7.78 s +0.46 s, springSoft: div#hue-thumb → {"left":"53%","backgroundColor":"#19b7d5"}
- 7.94 s +0.16 s, none: span#l-t.letter → {"color":"#4cc8d9"}
- 7.94 s +0.16 s, none: div#color-swatch → {"backgroundColor":"#4cc8d9"}
- 7.94 s +0.00 s, custom: span#hx-1 → {"opacity":0}
- 7.94 s +0.00 s, custom: span#hx-2 → {"opacity":1}
- 7.94 s +0.00 s, custom: span#cl-1 → {"opacity":0}
- 7.94 s +0.00 s, custom: span#cl-2 → {"opacity":1}
- 8.10 s +0.14 s, none: span#l-t.letter → {"color":"#19b7d5"}
- 8.10 s +0.14 s, none: div#color-swatch → {"backgroundColor":"#19b7d5"}
- 8.10 s +0.00 s, custom: span#hx-2 → {"opacity":0}
- 8.10 s +0.00 s, custom: span#hx-3 → {"opacity":1}
- 8.10 s +0.00 s, custom: span#cl-2 → {"opacity":0}
- 8.10 s +0.00 s, custom: span#cl-3 → {"opacity":1}
- 8.18 s +0.20 s, springSoft: div#color-picker.clip → {"opacity":0,"scale":0.9,"yPercent":-50}
- 8.32 s +0.26 s, springSoft: div#cursor.clip → {"left":"88.5%","top":"40%"}
- 8.45 s +0.00 s, custom: div#font-list.clip → {"yPercent":-50,"scale":0.95}
- 8.45 s +0.26 s, springSoft: div#font-list.clip → {"opacity":1,"scale":1,"yPercent":-50}
- 8.45 s +0.00 s, custom: div#fo-inter.font-option → {"backgroundColor":"rgba(69,216,110,0.08)","color":"#45d86e"}
- 8.45 s +0.00 s, custom: span#fs-inter.font-source → {"color":"rgba(69,216,110,0.5)"}
- 8.61 s +0.20 s, springSoft: div#cursor.clip → {"left":"63%","top":"53.3%"}
- 8.69 s +0.00 s, custom: div#fo-inter.font-option → {"backgroundColor":"transparent","color":"rgba(255,248,233,0.5)"}
- 8.69 s +0.00 s, custom: span#fs-inter.font-source → {"color":"rgba(255,248,233,0.2)"}
- 8.69 s +0.00 s, custom: div#fo-fraunces.font-option → {"backgroundColor":"rgba(69,216,110,0.08)","color":"#45d86e"}
- 8.69 s +0.00 s, custom: span#fs-fraunces.font-source → {"color":"rgba(69,216,110,0.5)"}
- 8.69 s +0.01 s, custom: span#l-t.letter → {"fontFamily":"Fraunces, Georgia, serif"}
- 8.69 s +0.00 s, custom: span#fd-inter → {"opacity":0}
- 8.69 s +0.00 s, custom: span#fd-fraunces → {"opacity":1}
- 8.82 s +0.14 s, springSoft: div#cursor.clip → {"left":"63%","top":"57.2%"}
- 8.90 s +0.00 s, custom: div#fo-fraunces.font-option → {"backgroundColor":"transparent","color":"rgba(255,248,233,0.5)"}
- 8.90 s +0.00 s, custom: span#fs-fraunces.font-source → {"color":"rgba(255,248,233,0.2)"}
- 8.90 s +0.00 s, custom: div#fo-plex.font-option → {"backgroundColor":"rgba(69,216,110,0.08)","color":"#45d86e"}
- 8.90 s +0.00 s, custom: span#fs-plex.font-source → {"color":"rgba(69,216,110,0.5)"}
- 8.90 s +0.01 s, custom: span#l-t.letter → {"fontFamily":"'IBM Plex Mono', monospace"}
- 8.90 s +0.00 s, custom: span#fd-fraunces → {"opacity":0}
- 8.90 s +0.00 s, custom: span#fd-plex → {"opacity":1}
- 9.04 s +0.14 s, springSoft: div#cursor.clip → {"left":"63%","top":"61.2%"}
- 9.12 s +0.00 s, custom: div#fo-plex.font-option → {"backgroundColor":"transparent","color":"rgba(255,248,233,0.5)"}
- 9.12 s +0.00 s, custom: span#fs-plex.font-source → {"color":"rgba(255,248,233,0.2)"}
- 9.12 s +0.00 s, custom: div#fo-georgia.font-option → {"backgroundColor":"rgba(69,216,110,0.08)","color":"#45d86e"}
- 9.12 s +0.00 s, custom: span#fs-georgia.font-source → {"color":"rgba(69,216,110,0.5)"}
- 9.12 s +0.01 s, custom: span#l-t.letter → {"fontFamily":"Georgia, serif"}
- 9.12 s +0.00 s, custom: span#fd-plex → {"opacity":0}
- 9.12 s +0.00 s, custom: span#fd-georgia → {"opacity":1}
- 9.17 s +0.14 s, springSoft: div#cursor.clip → {"left":"63%","top":"57.2%"}
- 9.22 s +0.00 s, custom: div#fo-georgia.font-option → {"backgroundColor":"transparent","color":"rgba(255,248,233,0.5)"}
- 9.22 s +0.00 s, custom: span#fs-georgia.font-source → {"color":"rgba(255,248,233,0.2)"}
- 9.22 s +0.00 s, custom: div#fo-plex.font-option → {"backgroundColor":"rgba(69,216,110,0.08)","color":"#45d86e"}
- 9.22 s +0.00 s, custom: span#fs-plex.font-source → {"color":"rgba(69,216,110,0.5)"}
- 9.22 s +0.01 s, custom: span#l-t.letter → {"fontFamily":"'IBM Plex Mono', monospace"}
- 9.22 s +0.00 s, custom: span#fd-georgia → {"opacity":0}
- 9.22 s +0.00 s, custom: span#fd-plex → {"opacity":1}
- 9.28 s +0.20 s, springSoft: div#font-list.clip → {"opacity":0,"scale":0.95,"yPercent":-50}
- 9.44 s +0.25 s, springSoft: div#cursor.clip → {"left":"88.6%","top":"49.2%"}
- 9.71 s +0.01 s, custom: div#size-field.panel-field → {"borderColor":"rgba(25,183,213,0.5)"}
- 9.78 s +0.00 s, custom: span#sv-120 → {"opacity":0}
- 9.78 s +0.00 s, custom: span#sv-sel → {"opacity":1}
- 9.91 s +0.00 s, custom: span#sv-sel → {"opacity":0}
- 9.91 s +0.00 s, custom: span#sv-caret → {"opacity":1}
- 9.98 s +0.00 s, custom: span#sv-caret → {"opacity":0}
- 9.98 s +0.00 s, custom: span#sv-4a → {"opacity":1}
- 9.98 s +0.06 s, none: span#l-t.letter → {"scale":0.33}
- 10.08 s +0.00 s, custom: span#sv-4a → {"opacity":0}
- 10.08 s +0.00 s, custom: span#sv-48 → {"opacity":1}
- 10.08 s +0.12 s, springHeavy: span#l-t.letter → {"scale":0.4}
- 10.31 s +0.00 s, custom: span#sv-48 → {"opacity":0}
- 10.31 s +0.00 s, custom: span#sv-caret → {"opacity":1}
- 10.38 s +0.00 s, custom: span#sv-caret → {"opacity":0}
- 10.38 s +0.00 s, custom: span#sv-3a → {"opacity":1}
- 10.38 s +0.06 s, none: span#l-t.letter → {"scale":0.25}
- 10.48 s +0.00 s, custom: span#sv-3a → {"opacity":0}
- 10.48 s +0.00 s, custom: span#sv-36 → {"opacity":1}
- 10.58 s +0.00 s, custom: span#sv-36 → {"opacity":0}
- 10.58 s +0.00 s, custom: span#sv-360 → {"opacity":1}
- 10.58 s +0.15 s, springHeavy: span#l-t.letter → {"scale":3}
- 10.64 s +0.60 s, springSoft: canvas#global-halftone.clip → {"x":-120,"scale":1.1,"filter":"hue-rotate(4deg) saturate(1.14) blur(2px)"}
- 10.64 s +0.60 s, springSoft: [object Object] → {"blend":0.42,"radius":1.1,"shapeScale":0.38,"lift":0.07,"wash":0.2}
- 10.74 s +0.00 s, custom: div.stage → {"opacity":1,"x":0,"y":0,"scale":1,"filter":"blur(0px)"}
- 10.74 s +0.01 s, custom: div#size-field.panel-field → {"borderColor":"rgba(255,248,233,0.08)"}
- 10.74 s +0.50 s, springSoft: div#cursor.clip → {"left":"-10%"}
- 10.74 s +0.58 s, springSoft: div#inspector-text.clip → {"xPercent":-50,"yPercent":-50,"x":-2000,"filter":"blur(8px)"}
- 10.74 s +0.25 s, custom: div#selection-highlight.clip → {"opacity":0}
- 10.74 s +0.50 s, springSoft: div#inspector-panel.clip → {"right":-460}
- 10.74 s +0.00 s, custom: span.typed → {"innerText":""}
- 10.78 s +0.85 s, expo.out: div.dark-prompt → {"x":0,"filter":"blur(0px)"} (from {"x":1700,"opacity":1,"filter":"blur(6px)"})
- 10.86 s +0.16 s, none: span.dark-caret → {"opacity":0} (from {"opacity":1})
- 10.92 s +1.23 s, sine.inOut: [object Object] → {"centerX":0.49072727272727273,"centerY":0.5209473684210527}
- 10.94 s +0.28 s, power3.out: div.prompt-actions → {"opacity":1} (from {"opacity":0})
- 11.04 s +1.00 s, none: [object Object] → {"p":1}
- 11.06 s +0.25 s, custom: div#cursor.clip → {"opacity":0}
- 11.24 s +0.37 s, springHeavy: canvas#global-halftone.clip → {"x":60,"y":40,"scale":1.04,"filter":"hue-rotate(0deg) saturate(1.04) blur(0px)"}
- 11.24 s +0.37 s, springHeavy: [object Object] → {"density":0.94,"radius":1,"lift":0.012800000000000011,"centerX":0.4727272727272727,"centerY":0.5089473684210527,"palette":0.4,"wash":0.06,"warp":0.22,"shapeScale":0.24,"ribbonScale":0.06,"blend":0,"massShiftY":0}
- 11.61 s +0.00 s, custom: canvas#global-halftone.clip → {"x":60,"y":40,"scale":1.04,"filter":"hue-rotate(0deg) saturate(1.04) blur(0px)"}
- 11.61 s +0.00 s, custom: [object Object] → {"density":0.94,"radius":1,"lift":0.012800000000000011,"centerX":0.4727272727272727,"centerY":0.5089473684210527,"palette":0.4,"wash":0.06,"warp":0.22,"shapeScale":0.24,"ribbonScale":0.06,"blend":0,"massShiftY":0}
- 11.61 s +0.00 s, custom: () => drawHalftone(bgState) → {"lazy":false,"onCompleteParams":"null","onReverseCompleteParams":"null"}
- 12.06 s +0.20 s, back.out(2.2): div.send-btn → {"scale":1} (from {"scale":0.78})
- 12.15 s +0.36 s, power2.in: canvas#global-halftone.clip → {"x":27,"y":18,"scale":1.1300000000000001,"filter":"hue-rotate(0deg) saturate(1.2200000000000002) blur(3px)"}
- 12.15 s +0.36 s, power2.in: [object Object] → {"density":1.01,"radius":1.1400000000000001,"lift":0.06560000000000002,"centerX":0.48636363636363633,"centerY":0.5194736842105263,"palette":0.54,"wash":0.14000000000000007,"warp":0.27,"shapeScale":0.38,"ribbonScale":0.11,"blend":0.42}
- 12.25 s +0.22 s, power3.in: div.stage → {"scale":1.2,"filter":"blur(20px)"}
- 12.25 s +0.22 s, none: div.stage → {"opacity":0.15}
- 12.47 s +0.00 s, custom: div.stage → {"opacity":0.15,"x":0,"y":0,"scale":0.75,"filter":"blur(20px)"}
- 12.47 s +0.50 s, expo.out: div.stage → {"opacity":1,"scale":1,"filter":"blur(0px)"}
- 12.48 s +0.52 s, back.out(0.4): canvas#global-halftone.clip → {"x":0,"y":0,"scale":1.06,"filter":"hue-rotate(0deg) saturate(1.08) blur(0px)"}
- 12.48 s +0.52 s, back.out(0.4): [object Object] → {"density":0.98,"radius":1.04,"lift":0.025600000000000022,"centerX":0.5,"centerY":0.53,"palette":0.46,"wash":0.08000000000000007,"warp":0.22,"shapeScale":0.24,"ribbonScale":0.06,"blend":0}
- 12.97 s +1.39 s, sine.inOut: [object Object] → {"centerX":0.486,"centerY":0.52}
- 13.07 s +0.75 s, power2.out: span.opener-word.w2.video-word → {"--grad-clip":"0%"} (from {"--grad-clip":"100%"})
- 13.07 s +1.50 s, none: span.opener-word.w2.video-word → {"--grad-pos":"-300%"} (from {"--grad-pos":"0%"})
- 13.37 s +1.10 s, power2.out: h1.opener → {"x":170} (from {"x":0})
- 14.36 s +0.36 s, power2.in: canvas#global-halftone.clip → {"x":-33,"y":-5.5,"scale":1.1700000000000002,"filter":"hue-rotate(3deg) saturate(1.3199999999999998) blur(3px)"}
- 14.36 s +0.36 s, power2.in: [object Object] → {"density":1.07,"radius":1.2000000000000002,"lift":0.09759999999999999,"centerX":0.5136363636363637,"centerY":0.5326315789473685,"palette":0.6599999999999999,"wash":0.23999999999999994,"warp":0.27,"shapeScale":0.38,"ribbonScale":0.11,"blend":0.42}
- 14.46 s +0.22 s, power3.in: div.stage → {"scale":1.2,"filter":"blur(20px)"}
- 14.46 s +0.22 s, none: div.stage → {"opacity":0.15}
- 14.68 s +0.00 s, custom: div.stage → {"opacity":0.15,"x":0,"y":0,"scale":0.75,"filter":"blur(20px)"}
- 14.68 s +0.50 s, expo.out: div.stage → {"opacity":1,"scale":1,"filter":"blur(0px)"}
- 14.68 s +4.02 s, none: [object Object] → {"f":240}
- 14.69 s +0.52 s, back.out(0.4): canvas#global-halftone.clip → {"x":-60,"y":-10,"scale":1.12,"filter":"hue-rotate(6deg) saturate(1.18) blur(0px)"}
- 14.69 s +0.52 s, back.out(0.4): [object Object] → {"density":1.04,"radius":1.1,"lift":0.057599999999999985,"centerX":0.5272727272727272,"centerY":0.5352631578947369,"palette":0.58,"wash":0.17999999999999994,"warp":0.22,"shapeScale":0.24,"ribbonScale":0.06,"blend":0}
- 15.18 s +0.98 s, sine.inOut: [object Object] → {"centerX":0.5452727272727272,"centerY":0.5252631578947369}
- 15.32 s +0.55 s, power2.inOut: span.agent-inner → {"rotationY":180} (from {"rotationY":0})
- 16.16 s +0.36 s, power2.in: canvas#global-halftone.clip → {"x":-76.5,"y":-12.2,"scale":1.2200000000000002,"filter":"hue-rotate(9deg) saturate(1.3599999999999999) blur(3px)"}
- 16.16 s +0.36 s, power2.in: [object Object] → {"density":1.09,"radius":1.24,"lift":0.1104,"centerX":0.5340909090909091,"centerY":0.5363157894736843,"palette":0.7,"wash":0.27999999999999997,"warp":0.27,"shapeScale":0.38,"ribbonScale":0.11,"blend":0.42}
- 16.26 s +0.22 s, power3.in: div.stage → {"scale":1.2,"filter":"blur(20px)"}
- 16.26 s +0.22 s, none: div.stage → {"opacity":0.15}
- 16.48 s +0.00 s, custom: div.stage → {"opacity":0.15,"x":0,"y":0,"scale":0.75,"filter":"blur(20px)"}
- 16.48 s +0.50 s, expo.out: div.stage → {"opacity":1,"scale":1,"filter":"blur(0px)"}
- 16.49 s +0.52 s, back.out(0.4): canvas#global-halftone.clip → {"x":-90,"y":-14,"scale":1.16,"filter":"hue-rotate(12deg) saturate(1.22) blur(0px)"}
- 16.49 s +0.52 s, back.out(0.4): [object Object] → {"density":1.06,"radius":1.14,"lift":0.07039999999999999,"centerX":0.5409090909090909,"centerY":0.5373684210526316,"palette":0.62,"wash":0.21999999999999997,"warp":0.22,"shapeScale":0.24,"ribbonScale":0.06,"blend":0}
- 16.53 s +0.50 s, expo.out: div.bfn-but → {"y":0,"opacity":1,"filter":"blur(0px)"} (from {"y":-42,"opacity":0,"filter":"blur(10px)"})
- 16.69 s +0.46 s, expo.out: div.bfn-for → {"y":0,"opacity":1,"filter":"blur(0px)"} (from {"y":28,"opacity":0,"filter":"blur(8px)"})
- 16.85 s +0.60 s, expo.out: div.bfn-now → {"scale":1,"opacity":1,"filter":"blur(0px)","y":0} (from {"scale":0.86,"opacity":0.001,"filter":"blur(22px)","y":40})
- 16.98 s +0.66 s, sine.inOut: [object Object] → {"centerX":0.5269090909090909,"centerY":0.5493684210526316}
- 17.64 s +0.36 s, power2.in: canvas#global-halftone.clip → {"x":-106.5,"y":-16.2,"scale":1.27,"filter":"hue-rotate(11deg) saturate(1.38) blur(3px)"}
- 17.64 s +0.36 s, power2.in: [object Object] → {"density":1.11,"radius":1.3,"lift":0.11679999999999999,"centerX":0.5477272727272727,"centerY":0.5384210526315789,"palette":0.76,"wash":0.3,"warp":0.27,"shapeScale":0.38,"ribbonScale":0.11,"blend":0.42}
- 17.74 s +0.33 s, power3.in: div.stage → {"x":-220,"y":0,"filter":"blur(8px)"}
- 17.97 s +0.52 s, back.out(0.4): canvas#global-halftone.clip → {"x":-120,"y":-18,"scale":1.22,"filter":"hue-rotate(10deg) saturate(1.24) blur(0px)"}
- 17.97 s +0.52 s, back.out(0.4): [object Object] → {"density":1.08,"radius":1.2,"lift":0.0768,"centerX":0.5545454545454546,"centerY":0.5394736842105263,"palette":0.68,"wash":0.24,"warp":0.22,"shapeScale":0.24,"ribbonScale":0.06,"blend":0}
- 18.07 s +0.00 s, custom: div.stage → {"opacity":1,"x":220,"y":0,"scale":1,"filter":"blur(8px)"}
- 18.07 s +0.42 s, expo.out: div.stage → {"x":0,"y":0,"filter":"blur(0px)"}
- 18.09 s +0.42 s, power3.out: div.glass-frame → {"opacity":1,"filter":"blur(0px)"} (from {"opacity":0,"filter":"blur(10px)"})
- 18.27 s +1.60 s, none: div.vt-progress → {"width":"36%"} (from {"width":"0%"})
- 18.27 s +1.60 s, none: div.vt-handle → {"left":"36%"} (from {"left":"0%"})
- 18.29 s +1.14 s, power3.out: span.vs-word.vs-w1, span.vs-word.vs-w2, span.vs-word.vs-w3, span.vs-word.vs-w4, span.vs-word.vs-w5.vs-close → {"x":0,"opacity":1} (from {"x":320,"opacity":0})
- 18.57 s +1.07 s, sine.inOut: [object Object] → {"centerX":0.5725454545454546,"centerY":0.5294736842105263}
- 18.97 s +0.36 s, back.out(1.6): span.vs-word.vs-w5.vs-close → {"rotation":-4.5,"y":10}
- 19.64 s +0.36 s, power2.in: canvas#global-halftone.clip → {"x":-120,"y":-104.35000000000001,"scale":1.25,"filter":"hue-rotate(1deg) saturate(1.38) blur(3px)"}
- 19.64 s +0.36 s, power2.in: [object Object] → {"density":1.19,"radius":1.12,"lift":0.08479999999999997,"centerX":0.5545454545454546,"centerY":0.5807894736842105,"palette":0.42000000000000004,"wash":0.1999999999999999,"warp":0.27,"shapeScale":0.38,"ribbonScale":0.11,"blend":0.42,"massShiftY":"+=-0.018"}
- 19.74 s +0.33 s, power3.in: div.stage → {"x":0,"y":-170,"filter":"blur(8px)"}
- 19.97 s +0.52 s, back.out(0.4): canvas#global-halftone.clip → {"x":-120,"y":-175,"scale":1.12,"filter":"hue-rotate(-8deg) saturate(1.14) blur(0px)"}
- 19.97 s +0.52 s, back.out(0.4): [object Object] → {"density":1.16,"radius":1.02,"lift":0.04479999999999997,"centerX":0.5545454545454546,"centerY":0.6221052631578947,"palette":0.34,"wash":0.1399999999999999,"warp":0.22,"shapeScale":0.24,"ribbonScale":0.06,"blend":0,"massShiftY":"+=-0.018"}
- 20.07 s +0.00 s, custom: div.stage → {"opacity":1,"x":0,"y":170,"scale":1,"filter":"blur(8px)"}
- 20.07 s +0.42 s, expo.out: div.stage → {"x":0,"y":0,"filter":"blur(0px)"}
- 20.45 s +0.32 s, expo.out: h1.h1.serif → {"scale":1,"opacity":1,"filter":"blur(0px)"} (from {"scale":0.82,"opacity":0.1,"filter":"blur(20px)"})
- 20.57 s +0.77 s, sine.inOut: [object Object] → {"centerX":0.5405454545454546,"centerY":0.6121052631578947}
- 20.69 s +0.32 s, power3.inOut: path.ne-line.ne-top, path.ne-line.ne-bottom, path.ne-line.ne-slash → {"strokeDashoffset":0} (from {"strokeDashoffset":100})
- 21.05 s +0.34 s, power3.in: span.ship-letter → {"scale":0,"opacity":0,"width":0,"rotation":-28}
- 21.17 s +0.36 s, back.out(2): span.ship-final → {"width":"1.1em","opacity":1,"scale":1,"rotation":0}
- 21.52 s +0.36 s, power2.in: canvas#global-halftone.clip → {"x":-92.5,"y":-254.75,"scale":1.1700000000000002,"filter":"hue-rotate(-4deg) saturate(1.2799999999999998) blur(3px)"}
- 21.52 s +0.36 s, power2.in: [object Object] → {"density":1.11,"radius":1.06,"lift":0.056000000000000015,"centerX":0.5431818181818182,"centerY":0.6602631578947369,"palette":0.5599999999999999,"wash":0.11000000000000004,"warp":0.27,"shapeScale":0.38,"ribbonScale":0.11,"blend":0.42,"massShiftY":"+=-0.018"}
- 21.62 s +0.15 s, power3.in: div.stage → {"x":0,"y":-170,"filter":"blur(8px)"}
- 21.77 s +0.00 s, custom: div.stage → {"opacity":1,"x":0,"y":170,"scale":1,"filter":"blur(8px)"}
- 21.77 s +0.42 s, expo.out: div.stage → {"x":0,"y":0,"filter":"blur(0px)"}
- 21.79 s +0.50 s, expo.out: div.claude-app → {"y":0,"opacity":1,"filter":"blur(0px)"} (from {"y":70,"opacity":0.001,"filter":"blur(10px)"})
- 21.85 s +0.52 s, back.out(0.4): canvas#global-halftone.clip → {"x":-70,"y":-320,"scale":1.06,"filter":"hue-rotate(0deg) saturate(1.05) blur(0px)"}
- 21.85 s +0.52 s, back.out(0.4): [object Object] → {"density":1.08,"radius":0.96,"lift":0.016000000000000014,"centerX":0.5318181818181819,"centerY":0.6984210526315789,"palette":0.48,"wash":0.050000000000000044,"warp":0.22,"shapeScale":0.24,"ribbonScale":0.06,"blend":0,"massShiftY":"+=-0.018"}
- 22.01 s +0.50 s, steps(18): div.composer-text → {"clipPath":"inset(0 0% 0 0)"} (from {"clipPath":"inset(0 100% 0 0)"})
- 22.27 s +1.47 s, sine.inOut: [object Object] → {"centerX":0.5498181818181819,"centerY":0.710421052631579}
- 22.43 s +0.18 s, back.out(2): div.composer-send → {"scale":1} (from {"scale":0.72})
- 22.57 s +0.32 s, power4.out: div.bubble.user → {"y":0,"opacity":1} (from {"y":36,"opacity":0})
- 23.01 s +0.38 s, power3.out: div.reply-row → {"y":0,"opacity":1} (from {"y":28,"opacity":0})
- 23.74 s +1.00 s, power1.inOut: canvas#global-halftone.clip → {"x":-35,"y":-500,"scale":1.3,"filter":"hue-rotate(18deg) saturate(1.42) blur(0px)"}
- 23.74 s +1.00 s, power1.inOut: [object Object] → {"density":1.34,"radius":0.9,"lift":0.1344,"centerX":0.5159090909090909,"centerY":0.78,"palette":0.92,"wash":0.42,"warp":0.22,"shapeScale":0.24,"ribbonScale":0.06,"blend":0}
- 24.17 s +0.00 s, custom: div.stage → {"opacity":1,"x":0,"y":0,"scale":1,"filter":"blur(0px)"}
- 24.17 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div.exchange → {"opacity":0,"y":30}
- 24.17 s +0.00 s, custom: div#scene05-thread-scroll.thread-scroll → {"y":0,"filter":"blur(0px)"}
- 24.25 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 24.27 s +0.20 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 24.29 s +0.04 s, power2.out: div.composer-send → {"scale":0.9}
- 24.30 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 24.33 s +0.08 s, back.out(2): div.composer-send → {"scale":1}
- 24.35 s +2.40 s, sine.inOut: [object Object] → {"centerX":0.5019090909090909,"centerY":0.77}
- 24.55 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 24.57 s +0.20 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 24.59 s +0.04 s, power2.out: div.composer-send → {"scale":0.9}
- 24.60 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 24.63 s +0.08 s, back.out(2): div.composer-send → {"scale":1}
- 24.85 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 24.87 s +0.20 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 24.89 s +0.04 s, power2.out: div.composer-send → {"scale":0.9}
- 24.89 s +0.20 s, power2.out: div#scene05-thread-scroll.thread-scroll → {"y":-100}
- 24.90 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 24.93 s +0.08 s, back.out(2): div.composer-send → {"scale":1}
- 25.15 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 25.17 s +0.14 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 25.19 s +0.14 s, power2.out: div#scene05-thread-scroll.thread-scroll → {"y":-200}
- 25.20 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 25.29 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 25.31 s +0.14 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 25.33 s +0.14 s, power2.out: div#scene05-thread-scroll.thread-scroll → {"y":-300}
- 25.34 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 25.43 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 25.45 s +0.14 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 25.47 s +0.14 s, power2.out: div#scene05-thread-scroll.thread-scroll → {"y":-400}
- 25.48 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 25.57 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 25.57 s +0.50 s, power2.in: div#scene05-thread-scroll.thread-scroll → {"filter":"blur(1.8px)"}
- 25.59 s +0.14 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 25.61 s +0.14 s, power2.out: div#scene05-thread-scroll.thread-scroll → {"y":-500}
- 25.62 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 25.71 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 25.73 s +0.14 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 25.75 s +0.14 s, power2.out: div#scene05-thread-scroll.thread-scroll → {"y":-600}
- 25.76 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 25.85 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 25.87 s +0.14 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 25.89 s +0.14 s, power2.out: div#scene05-thread-scroll.thread-scroll → {"y":-700}
- 25.90 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 25.99 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.01 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 26.03 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-800}
- 26.04 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.04 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.06 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 26.08 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-900}
- 26.08 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.09 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.10 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 26.12 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-1000}
- 26.13 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.13 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.15 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 26.17 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-1100}
- 26.17 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.18 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.19 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 26.21 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-1200}
- 26.22 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.22 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.24 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 26.26 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-1300}
- 26.27 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.27 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.29 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 26.31 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-1400}
- 26.31 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.32 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.33 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 26.35 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-1500}
- 26.36 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.36 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.38 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 26.40 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-1600}
- 26.40 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.41 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.42 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 26.44 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-1700}
- 26.45 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.45 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.47 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 26.49 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-1800}
- 26.50 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.50 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.52 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 26.54 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-1900}
- 26.54 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.55 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.56 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 26.58 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-2000}
- 26.59 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.59 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.61 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 26.63 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-2100}
- 26.63 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.64 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.65 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 26.67 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-2200}
- 26.68 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.68 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.70 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 26.72 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-2300}
- 26.73 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.73 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.75 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 26.75 s +0.36 s, power2.in: canvas#global-halftone.clip → {"x":-180.75,"y":-500,"scale":1.3050000000000002,"filter":"hue-rotate(7deg) saturate(1.56) blur(3px)"}
- 26.75 s +0.36 s, power2.in: [object Object] → {"density":1.1500000000000001,"radius":1.1400000000000001,"lift":0.10399999999999998,"centerX":0.5761363636363637,"centerY":0.78,"palette":0.5,"wash":0.25999999999999995,"warp":0.27,"shapeScale":0.38,"ribbonScale":0.11,"blend":0.42}
- 26.77 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-2400}
- 26.77 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.78 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.79 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 26.81 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-2500}
- 26.82 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.82 s +0.22 s, power3.out: div#scene05-thread-scroll.thread-scroll → {"filter":"blur(0px)"}
- 26.82 s +0.00 s, custom: function () { composer.textContent = "Keep nudging until it feels right..."; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.82 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.84 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 26.85 s +0.33 s, power3.in: div.stage → {"x":-220,"y":0,"filter":"blur(8px)"}
- 26.86 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-2600}
- 26.86 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.87 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.88 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 26.90 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-2700}
- 26.91 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.91 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.93 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 26.95 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-2800}
- 26.96 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.96 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 26.98 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 27.00 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-2900}
- 27.00 s +0.00 s, custom: function () { composer.textContent = p; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 27.01 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 27.02 s +0.05 s, power2.out: div.exchange → {"opacity":1,"y":0}
- 27.04 s +0.05 s, none: div#scene05-thread-scroll.thread-scroll → {"y":-3000}
- 27.05 s +0.00 s, custom: function () { composer.textContent = ""; } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 27.08 s +0.52 s, back.out(0.4): canvas#global-halftone.clip → {"x":-300,"y":-500,"scale":1.15,"filter":"hue-rotate(-4deg) saturate(1.2) blur(0px)"}
- 27.08 s +0.52 s, back.out(0.4): [object Object] → {"density":1.12,"radius":1.04,"lift":0.06399999999999999,"centerX":0.6363636363636364,"centerY":0.78,"palette":0.42,"wash":0.19999999999999996,"warp":0.22,"shapeScale":0.24,"ribbonScale":0.06,"blend":0}
- 27.18 s +0.00 s, custom: div.stage → {"opacity":1,"x":220,"y":0,"scale":1,"filter":"blur(8px)"}
- 27.18 s +0.42 s, expo.out: div.stage → {"x":0,"y":0,"filter":"blur(0px)"}
- 27.61 s +0.62 s, steps(14): span.ask-text → {"clipPath":"inset(0 0% 0 0)"} (from {"clipPath":"inset(0 100% 0 0)"})
- 27.65 s +0.22 s, none: div.move-ghost → {"opacity":1} (from {"opacity":0})
- 27.68 s +1.16 s, sine.inOut: [object Object] → {"centerX":0.6543636363636364,"centerY":0.77}
- 27.82 s +0.58 s, power3.inOut: div.move-object → {"x":0} (from {"x":90})
- 28.21 s +0.34 s, power2.out: div.measure → {"scaleX":1} (from {"scaleX":0,"transformOrigin":"0% 50%"})
- 28.33 s +0.26 s, power4.out: div.measure-label → {"y":0,"opacity":1} (from {"y":18,"opacity":0})
- 28.84 s +0.36 s, power2.in: canvas#global-halftone.clip → {"x":-432,"y":-483.5,"scale":1.245,"filter":"hue-rotate(2deg) saturate(1.3399999999999999) blur(3px)"}
- 28.84 s +0.36 s, power2.in: [object Object] → {"density":1.05,"radius":1.06,"lift":0.09759999999999999,"centerX":0.6681818181818182,"centerY":0.7786842105263159,"palette":0.6599999999999999,"wash":0.23999999999999994,"warp":0.27,"shapeScale":0.38,"ribbonScale":0.11,"blend":0.42}
- 28.94 s +0.33 s, power3.in: div.stage → {"x":-220,"y":0,"filter":"blur(8px)"}
- 29.17 s +0.52 s, back.out(0.4): canvas#global-halftone.clip → {"x":-540,"y":-470,"scale":1.18,"filter":"hue-rotate(8deg) saturate(1.18) blur(0px)"}
- 29.17 s +0.52 s, back.out(0.4): [object Object] → {"density":1.02,"radius":0.96,"lift":0.057599999999999985,"centerX":0.7,"centerY":0.7773684210526316,"palette":0.58,"wash":0.17999999999999994,"warp":0.22,"shapeScale":0.24,"ribbonScale":0.06,"blend":0}
- 29.27 s +0.00 s, custom: div.stage → {"opacity":1,"x":220,"y":0,"scale":1,"filter":"blur(8px)"}
- 29.27 s +0.42 s, expo.out: div.stage → {"x":0,"y":0,"filter":"blur(0px)"}
- 29.69 s +0.66 s, steps(15): span.ask-text → {"clipPath":"inset(0 0% 0 0)"} (from {"clipPath":"inset(0 100% 0 0)"})
- 29.71 s +0.42 s, expo.out: div.curve-card → {"x":0,"opacity":1,"filter":"blur(0px)"} (from {"x":64,"opacity":0,"filter":"blur(8px)"})
- 29.77 s +1.17 s, sine.inOut: [object Object] → {"centerX":0.6859999999999999,"centerY":0.7893684210526316}
- 30.02 s +0.72 s, sine.inOut: path → {"opacity":1,"strokeDashoffset":0} (from {"opacity":0,"strokeDasharray":920,"strokeDashoffset":920})
- 30.51 s +0.34 s, back.out(1.8): div.curve-percent → {"scale":1,"opacity":1,"filter":"blur(0px)"} (from {"scale":0.72,"opacity":0,"filter":"blur(8px)"})
- 30.94 s +0.36 s, power2.in: canvas#global-halftone.clip → {"x":-540,"y":-560.75,"scale":1.25,"filter":"hue-rotate(14deg) saturate(1.4100000000000001) blur(3px)"}
- 30.94 s +0.36 s, power2.in: [object Object] → {"density":1.19,"radius":1.1800000000000002,"lift":0.1264,"centerX":0.7,"centerY":0.7786842105263159,"palette":0.94,"wash":0.33,"warp":0.27,"shapeScale":0.38,"ribbonScale":0.11,"blend":0.42,"massShiftY":"+=-0.018"}
- 31.04 s +0.33 s, power3.in: div.stage → {"x":0,"y":-170,"filter":"blur(8px)"}
- 31.27 s +0.52 s, back.out(0.4): canvas#global-halftone.clip → {"x":-540,"y":-635,"scale":1.16,"filter":"hue-rotate(20deg) saturate(1.27) blur(0px)"}
- 31.27 s +0.52 s, back.out(0.4): [object Object] → {"density":1.16,"radius":1.08,"lift":0.0864,"centerX":0.7,"centerY":0.78,"palette":0.86,"wash":0.27,"warp":0.22,"shapeScale":0.24,"ribbonScale":0.06,"blend":0,"massShiftY":"+=-0.018"}
- 31.37 s +0.00 s, custom: div.stage → {"opacity":1,"x":0,"y":170,"scale":1,"filter":"blur(8px)"}
- 31.37 s +0.42 s, expo.out: div.stage → {"x":0,"y":0,"filter":"blur(0px)"}
- 31.79 s +0.58 s, steps(11): span.ask-text → {"clipPath":"inset(0 0% 0 0)"} (from {"clipPath":"inset(0 100% 0 0)"})
- 31.81 s +0.42 s, expo.out: div.caption-frame → {"y":0,"opacity":1,"filter":"blur(0px)"} (from {"y":70,"opacity":0.001,"filter":"blur(8px)"})
- 31.87 s +1.38 s, sine.inOut: [object Object] → {"centerX":0.718,"centerY":0.77}
- 32.17 s +0.18 s, steps(1): span.caret → {"opacity":0} (from {"opacity":1})
- 32.67 s +0.00 s, custom: function () {
          const el = document.getElementById("scene08-caption");
          if (el) el.textContent = "Ship it.";
        } → {"lazy":false,"onCompleteParams":"[]","onReverseCompleteParams":"[]"}
- 32.67 s +0.26 s, back.out(2.4): span#scene08-caption.caption-text → {"scale":1} (from {"scale":0.92})
- 33.25 s +0.36 s, power2.in: canvas#global-halftone.clip → {"x":-501.5,"y":-714.75,"scale":1.29,"filter":"hue-rotate(4deg) saturate(1.46) blur(3px)"}
- 33.25 s +0.36 s, power2.in: [object Object] → {"density":1.17,"radius":1.24,"lift":0.14240000000000003,"centerX":0.7,"centerY":0.78,"palette":0.32,"wash":0.38000000000000006,"warp":0.27,"shapeScale":0.38,"ribbonScale":0.11,"blend":0.42}
- 33.35 s +0.22 s, power3.in: div.stage → {"scale":1.2,"filter":"blur(20px)"}
- 33.35 s +0.22 s, none: div.stage → {"opacity":0.15}
- 33.57 s +0.00 s, custom: div.stage → {"opacity":0.15,"x":0,"y":0,"scale":0.75,"filter":"blur(20px)"}
- 33.57 s +0.50 s, expo.out: div.stage → {"opacity":1,"scale":1,"filter":"blur(0px)"}
- 33.57 s +0.52 s, expo.out: h1.h1 → {"scale":1,"opacity":1,"filter":"blur(0px)"} (from {"scale":0.75,"opacity":0.15,"filter":"blur(20px)"})
- 33.58 s +0.52 s, back.out(0.4): canvas#global-halftone.clip → {"x":-470,"y":-780,"scale":1.26,"filter":"hue-rotate(-12deg) saturate(1.32) blur(0px)"}
- 33.58 s +0.52 s, back.out(0.4): [object Object] → {"density":1.14,"radius":1.14,"lift":0.10240000000000002,"centerX":0.7,"centerY":0.78,"palette":0.24,"wash":0.32000000000000006,"warp":0.22,"shapeScale":0.24,"ribbonScale":0.06,"blend":0}
- 34.07 s +1.07 s, sine.inOut: [object Object] → {"centerX":0.6859999999999999,"centerY":0.77}
- 34.09 s +0.36 s, power4.out: span.direct-word → {"opacity":1,"filter":"blur(0px)"} (from {"opacity":0.2,"filter":"blur(10px)"})
- 35.14 s +0.36 s, power2.in: canvas#global-halftone.clip → {"x":-596.5,"y":-752.5,"scale":1.28,"filter":"hue-rotate(-6deg) saturate(1.46) blur(3px)"}
- 35.14 s +0.36 s, power2.in: [object Object] → {"density":1.1300000000000001,"radius":1.1,"lift":0.09759999999999999,"centerX":0.7,"centerY":0.78,"palette":0.58,"wash":0.23999999999999994,"warp":0.27,"shapeScale":0.38,"ribbonScale":0.11,"blend":0.42}
- 35.24 s +0.33 s, power3.in: div.stage → {"x":-220,"y":0,"filter":"blur(8px)"}
- 35.47 s +0.52 s, back.out(0.4): canvas#global-halftone.clip → {"x":-700,"y":-730,"scale":1.14,"filter":"hue-rotate(0deg) saturate(1.18) blur(0px)"}
- 35.47 s +0.52 s, back.out(0.4): [object Object] → {"density":1.1,"radius":1,"lift":0.057599999999999985,"centerX":0.7,"centerY":0.78,"palette":0.5,"wash":0.17999999999999994,"warp":0.22,"shapeScale":0.24,"ribbonScale":0.06,"blend":0}
- 35.57 s +0.00 s, custom: div.stage → {"opacity":1,"x":220,"y":0,"scale":1,"filter":"blur(8px)"}
- 35.57 s +0.42 s, expo.out: div.stage → {"x":0,"y":0,"filter":"blur(0px)"}
- 35.99 s +0.42 s, expo.out: div.editor-mock → {"x":0,"opacity":1,"filter":"blur(0px)"} (from {"x":82,"opacity":0.001,"filter":"blur(8px)"})
- 36.07 s +1.99 s, sine.inOut: [object Object] → {"centerX":0.718,"centerY":0.792}
- 36.25 s +0.36 s, back.out(1.5): div.canvas-title → {"scale":1,"boxShadow":"0 0 0 1px rgba(7, 16, 12, 0.4), 0 0 40px rgba(69, 216, 110, 0.24)"} (from {"scale":0.86,"boxShadow":"0 0 0 rgba(69,216,110,0)"})
- 36.39 s +0.64 s, back.out(1.6): div.tl-clip.tl-c1, div.tl-clip.tl-c2, div.tl-clip.tl-c3 → {"scaleY":1,"opacity":1} (from {"scaleY":0,"opacity":0,"transformOrigin":"50% 100%"})
- 36.81 s +0.20 s, power2.out: div.click-cursor → {"opacity":1} (from {"x":540,"y":420,"opacity":0})
- 36.91 s +0.72 s, power2.inOut: div.click-cursor → {"x":1180,"y":32}
- 37.65 s +0.08 s, power2.in: div.click-cursor → {"scale":0.82}
- 37.65 s +0.10 s, power2.in: span.ib-glow → {"opacity":1}
- 37.71 s +0.50 s, expo.out: aside.editor-sidebar → {"x":0}
- 37.73 s +0.18 s, back.out(2): div.click-cursor → {"scale":1}
- 37.81 s +0.55 s, power2.out: span.ib-glow → {"opacity":0}
- 37.87 s +0.49 s, power3.out: div.sb-row.sb-r1, div.sb-row.sb-r2, div.sb-row.sb-r3, div.sb-row.sb-r4 → {"opacity":1,"x":0} (from {"opacity":0,"x":28})
- 38.06 s +0.36 s, power2.in: canvas#global-halftone.clip → {"x":-700,"y":-730,"scale":1.27,"filter":"hue-rotate(-9deg) saturate(1.44) blur(3px)"}
- 38.06 s +0.36 s, power2.in: [object Object] → {"density":1.23,"radius":1.28,"lift":0.16,"centerX":0.7,"centerY":0.78,"palette":0.22000000000000003,"wash":0.36000000000000004,"warp":0.27,"shapeScale":0.38,"ribbonScale":0.11,"blend":0.42}
- 38.16 s +0.22 s, power3.in: div.stage → {"scale":1.2,"filter":"blur(20px)"}
- 38.16 s +0.22 s, none: div.stage → {"opacity":0.15}
- 38.38 s +0.00 s, custom: div.stage → {"opacity":0.15,"x":0,"y":0,"scale":0.75,"filter":"blur(20px)"}
- 38.38 s +0.50 s, expo.out: div.stage → {"opacity":1,"scale":1,"filter":"blur(0px)"}
- 38.38 s +0.50 s, expo.out: h1.h1 → {"scale":1,"opacity":1,"filter":"blur(0px)"} (from {"scale":0.75,"opacity":0.15,"filter":"blur(20px)"})
- 38.39 s +0.52 s, back.out(0.4): canvas#global-halftone.clip → {"x":-700,"y":-730,"scale":1.24,"filter":"hue-rotate(-18deg) saturate(1.3) blur(0px)"}
- 38.39 s +0.52 s, back.out(0.4): [object Object] → {"density":1.2,"radius":1.18,"lift":0.12,"centerX":0.7,"centerY":0.78,"palette":0.14,"wash":0.30000000000000004,"warp":0.22,"shapeScale":0.24,"ribbonScale":0.06,"blend":0}
- 38.88 s +0.97 s, sine.inOut: [object Object] → {"centerX":0.6859999999999999,"centerY":0.77}
- 38.99 s +0.22 s, power3.in: span.see-letter → {"scale":0,"opacity":0,"width":0}
- 39.11 s +0.36 s, back.out(2): span.eyes-final → {"width":"1.25em","opacity":1,"scale":1,"rotation":0}
- 39.85 s +0.36 s, power2.in: canvas#global-halftone.clip → {"x":-700,"y":-730,"scale":1.36,"filter":"hue-rotate(-7deg) saturate(1.5) blur(3px)"}
- 39.85 s +0.36 s, power2.in: [object Object] → {"density":1.01,"radius":1.2000000000000002,"lift":0.15520000000000003,"centerX":0.7,"centerY":0.78,"palette":0.64,"wash":0.4200000000000001,"warp":0.27,"shapeScale":0.38,"ribbonScale":0.11,"blend":0.42}
- 39.95 s +0.22 s, power3.in: div.stage → {"scale":1.2,"filter":"blur(20px)"}
- 39.95 s +0.22 s, none: div.stage → {"opacity":0.15}
- 40.17 s +0.00 s, custom: div.stage → {"opacity":0.15,"x":0,"y":0,"scale":0.75,"filter":"blur(20px)"}
- 40.17 s +0.50 s, expo.out: div.stage → {"opacity":1,"scale":1,"filter":"blur(0px)"}
- 40.17 s +0.55 s, expo.out: h1.h1 → {"scale":1,"opacity":1,"filter":"blur(0px)"} (from {"scale":0.75,"opacity":0.15,"filter":"blur(20px)"})
- 40.18 s +0.52 s, back.out(0.4): canvas#global-halftone.clip → {"x":-700,"y":-730,"scale":1.32,"filter":"hue-rotate(4deg) saturate(1.36) blur(0px)"}
- 40.18 s +0.52 s, back.out(0.4): [object Object] → {"density":0.98,"radius":1.1,"lift":0.11520000000000004,"centerX":0.7,"centerY":0.78,"palette":0.56,"wash":0.3600000000000001,"warp":0.22,"shapeScale":0.24,"ribbonScale":0.06,"blend":0}
- 40.67 s +1.18 s, sine.inOut: [object Object] → {"centerX":0.718,"centerY":0.77}
- 40.83 s +0.90 s, sine.inOut: h1.h1 → {"y":-10}
- 41.85 s +0.36 s, power2.in: canvas#global-halftone.clip → {"x":-653.25,"y":-796,"scale":1.33,"filter":"hue-rotate(2deg) saturate(1.5) blur(3px)"}
- 41.85 s +0.36 s, power2.in: [object Object] → {"density":1.07,"radius":1.1,"lift":0.09759999999999999,"centerX":0.7,"centerY":0.78,"palette":0.58,"wash":0.23999999999999994,"warp":0.27,"shapeScale":0.38,"ribbonScale":0.11,"blend":0.42}
- 41.95 s +0.22 s, power3.in: div.stage → {"scale":1.2,"filter":"blur(20px)"}
- 41.95 s +0.22 s, none: div.stage → {"opacity":0.15}
- 42.17 s +0.00 s, custom: div.stage → {"opacity":0.15,"x":0,"y":0,"scale":0.75,"filter":"blur(20px)"}
- 42.17 s +0.50 s, expo.out: div.stage → {"opacity":1,"scale":1,"filter":"blur(0px)"}
- 42.17 s +0.00 s, custom: section#scene-00.scene.clip, section#scene-01.scene.clip, section#scene-01b.scene.clip, section#scene-01c.scene.clip, section#scene-02.scene.clip, section#scene-03.scene.clip, section#scene-04.scene.clip, section#scene-05.scene.clip, section#scene-06.scene.clip, section#scene-07.scene.clip, section#scene-08.scene.clip, section#scene-10.scene.clip, section#scene-11.scene.clip, section#scene-12.scene.clip, section#scene-13.scene.clip → {"opacity":0}
- 42.18 s +0.52 s, back.out(0.4): canvas#global-halftone.clip → {"x":-615,"y":-850,"scale":1.18,"filter":"hue-rotate(0deg) saturate(1.18) blur(0px)"}
- 42.18 s +0.52 s, back.out(0.4): [object Object] → {"density":1.04,"radius":1,"lift":0.057599999999999985,"centerX":0.7,"centerY":0.78,"palette":0.5,"wash":0.17999999999999994,"warp":0.22,"shapeScale":0.24,"ribbonScale":0.06,"blend":0}
- 42.67 s +2.10 s, sine.inOut: [object Object] → {"centerX":0.6859999999999999,"centerY":0.792}
