/**
 * The `sandbox-desktop` capability: computer use inside the sandbox computer.
 *
 * One file per capability (the W0-A pre-wire, deliverables/research/PLAN.md
 * §2.3). Its one tool registers only when the app runs this chat's commands in
 * the sandbox VM (tools/sandbox-screen.ts), so the group exists for the model
 * exactly then — and in that case the Mac's own computer use does not register
 * (the user, 2026-11-28: "computer use, bash, on user's system is not available
 * by default").
 */
import type { Capability } from './types.js';

export const sandboxDesktop: Capability = {
  name: 'sandbox-desktop',
  summary:
    'Sandbox desktop: a Linux desktop in the sandbox computer (Firefox, a terminal, files) to see ' +
    'and use — "open a browser", "click that", "fill in the form"; a program you start with bash ' +
    'opens there.',
  guidance:
    'sandbox_screen action:"screenshot" first, to see it. Then act at x,y in pixels of the last ' +
    'screenshot: click, double_click, right_click, move, drag (to x2,y2), scroll (amount +down / ' +
    '-up); type text; key with xdotool names (ctrl+l, Return, Tab, alt+F4). Every action returns ' +
    'the screen after it — read it before the next. Start a program from bash with `&` ' +
    '(`firefox-esr https://example.com &`). The first use installs the desktop: a few minutes, once.',
  tools: ['sandbox_screen'],
};
