# pi-desktop: computer use on Windows and Linux

This is the counterpart of the macOS helper (`packages/pi-mac`, Swift). It speaks the same newline-delimited JSON protocol: one request per line on stdin, one reply per line on stdout (see `src/protocol.rs`). The desktop app's bridge (`apps/desktop/electron/mac/mac-agent.ts`) and every `mac_*` tool in `packages/mac-computer-use` therefore work against it unchanged. Only the helper path the app spawns differs per OS.

```
cargo build --release      # target/release/pi-desktop
pi-desktop --check         # platform + grants, one JSON line
pi-desktop --serve         # the loop the app spawns
```

**Status:** the request loop, the protocol and the per-verb dispatch build and run today; on macOS they answer that this OS is served by pi-mac. The Windows and Linux backends are written from the API documentation and have **not been compiled or run on those OSes yet**. Every verb not built so far answers in words (`found: false`, `error: "… not implemented on <os> yet"`), so a half-built backend can never report success for an act that did nothing.

## The contract every backend keeps

These three rules are the product. They were learned on macOS, mostly from failures.

1. **Background.** Never move the person's real pointer. Never take their keyboard focus. Never put a window above theirs. Input goes to the target window or process, and pictures are taken of the target window.
   - On macOS this is pid-targeted `CGEvent`s stamped with the target window number. An app Bobble opens goes onto a virtual "agent display" the person cannot see.
2. **Honest.** An act that could not be delivered says so, with the reason and what to do. MEASURED on macOS: when Accessibility was off, every click "succeeded" and did nothing, and the model reached for osascript.
3. **Same shapes.** Results use the same keys and the same global, top-left, logical-point coordinate space as macOS. The tool layer then stays shared, including x,y given as 0–1000 on the picture the model was sent, window ids, and the window-change notices.

## Research: how others do background control (2026-11)

- **OpenAI Codex (macOS, April 2026).**
  - Works "in the background" with its own drawn cursor, so the person keeps using the Mac.
  - The primary mechanism is the Accessibility tree. Screenshots, coordinate clicks and AppleScript are fallbacks.
  - One unverified write-up says input is routed to windows "without changing the visible z-order" through private SkyLight APIs (a "focus-without-raise" pattern). No primary source confirms this.
  - Sources: [MacStories](https://www.macstories.net/notes/openais-new-codex-app-has-the-best-computer-use-feature-ive-ever-tested/), [9to5Mac](https://9to5mac.com/2026/04/16/openais-codex-app-adds-three-key-features-for-expanding-beyond-agentic-coding/), [Codex blog](https://codex.danielvaughan.com/2026/04/17/codex-app-computer-use-macos-background-gui-automation/), [buildmvpfast](https://www.buildmvpfast.com/blog/openai-codex-background-computer-use-desktop-agent-2026).
- **Anthropic Claude (macOS; the Desktop app also on Windows).**
  - On macOS 15 and later it "works in background windows" by default; full takeover is a setting.
  - The Claude Code CLI variant hides the other apps instead.
  - Sources: [support article](https://support.claude.com/en/articles/14128542-let-claude-use-your-computer-in-cowork), [Claude Code docs](https://code.claude.com/docs/en/computer-use).
- **Bobble on macOS (this repo), measured:**
  - pid-targeted events stamped with the window number and window-relative location. A click, a drag and a key all landed in background Blender without moving the pointer.
  - Accessibility actions are used first.
  - ScreenCaptureKit captures individual windows, covered ones included.
  - An app Bobble opens has its windows **created** on a `CGVirtualDisplay` that touches the built-in display only at a corner. While the app starts, it is bound to that display's Space. This is the window server's app → Space binding, the mechanism behind the Dock's "Assign To". The app is launched hidden, so it cannot take focus, and is then unhidden through Accessibility, which does not activate it.
  - MEASURED (on-screen window list polled about every 1 ms): Blender, Godot, TextEdit and Calculator spent 0 ms on the person's screen.
  - Moving windows after they appeared, the earlier approach, left Blender visible for about 73 ms. Catch-and-move can only shorten a flash, never remove it.
  - **Lesson for every OS:** the window has to be born on the agent display.
  - **Focus cannot be refused at the source on macOS.** The window server decides who comes forward, following its own rules (log: `CPS: … presents 0 windows`, `… activation count being 0`). Godot came forward after every attempt: a stopped launch held past the grace period, an agent-type launch, a type change, and a hidden Space.
  - **So the guarantee is about the person's input.** A watcher in the helper sees every change of the front app:
    - A steal is handed back at once.
    - Keys typed meanwhile are moved to the person's app by an event tap.
    - The person's own ⌘-Tab, Dock click or launcher Return counts as choosing the app: its windows come to their screen and nothing undoes that.
  - **Windows:** `LockSetForegroundWindow` refuses steals at the source, so it is the primary mechanism there. Keep the same watcher as the backstop.

## Windows (`src/platform/windows.rs`)

| macOS (pi-mac) | Windows |
|---|---|
| AX tree; AXPress / AXSetValue | UI Automation: `ElementFromHandle`, `FindAll`; the Invoke, Value, Toggle and ExpandCollapse patterns need no input at all |
| `CGEvent.postToPid` + window stamp | `PostMessageW(WM_MOUSEMOVE / WM_LBUTTONDOWN / WM_LBUTTONUP / WM_CHAR)` to the HWND under the point, in client coordinates. No `SendInput`, no cursor move |
| ScreenCaptureKit, per window | Windows.Graphics.Capture from the HWND (covered windows work, minimized ones do not); `PrintWindow(PW_RENDERFULLCONTENT)` as the fallback |
| launch hidden onto the agent display | `CreateProcess` with `SW_SHOWNOACTIVATE`, plus `LockSetForegroundWindow` during launch, then `SetWindowPos(HWND_BOTTOM, SWP_NOACTIVATE)`: the window opens **behind** the person's windows. Unlike macOS, Windows lets one process re-order another's window |
| agent display (total background) | Option: a second Win32 desktop (`CreateDesktopW` + `STARTUPINFO.lpDesktop`). It is invisible and has its own input queue. DWM does not compose it, so capture must be measured with `PrintWindow` first |
| focus guard | `GetForegroundWindow` before and after each act; `LockSetForegroundWindow(LSFW_LOCK)` around acts that may activate the app |
| TCC grants | None for apps at the same integrity level. An elevated (admin) target refuses UIA and posted messages (UIPI): say so, never retry |

Known hard parts, to measure on the machine:

- **Raw Input / DirectInput apps** (games, some 3D tools) ignore posted `WM_*` messages. They need the second desktop, or a refusal in words.
- **Modifier chords:** a posted `WM_KEYDOWN` carries no modifier state. Prefer UIA (Invoke on the menu item) for Ctrl+S and the like.
- **DPI:** run per-monitor-DPI-aware (v2) and report logical points (divide by `GetDpiForWindow / 96`).

## Linux: Ubuntu / Debian (`src/platform/linux.rs`)

**The agent display is the model.**

- **Why not deliver into the person's session:**
  - **X11:** there is no per-process input queue that toolkits trust. GTK and Qt drop `XSendEvent` events, and XTest moves the real pointer.
  - **Wayland:** one client is forbidden from injecting input into another at all.
- **What Bobble does instead:** it starts its own display, `Xvfb :87 -screen 0 1920x1080x24 -nolisten tcp`. Apps run there with `DISPLAY=:87`, `WAYLAND_DISPLAY` unset, `GDK_BACKEND=x11` and `QT_QPA_PLATFORM=xcb`.
- **Result:** XTest on that display moves that display's pointer and types into that display's focus. This is total background by construction, on X11 and Wayland sessions alike, and the same idea as the macOS virtual display.

| macOS (pi-mac) | Linux |
|---|---|
| AX tree | AT-SPI2 over D-Bus: `Action.DoAction`, `EditableText.SetTextContents` (apps on the agent display join the same session bus) |
| `CGEvent.postToPid` | XTest `FakeInput` on the agent display |
| ScreenCaptureKit | `GetImage` (or MIT-SHM) of the window on the agent display |
| `open -g` | spawn with `DISPLAY=:87`; flatpak needs `--env=DISPLAY=:87` |
| windows | `QueryTree` + `_NET_WM_PID` (or `_NET_CLIENT_LIST` under a small window manager such as openbox on the agent display) |

- **Apps already open on the person's display** cannot be moved onto the agent display. Use AT-SPI actions only, since they need no input. Clicking by position needs the app relaunched by Bobble, and the result says so.
- **Packages (apt):** `xvfb at-spi2-core libx11-6 libxtst6`, plus `openbox` if window management is wanted on the agent display. No grants are needed on X11 or Wayland.
- **Coming later:** an "Open" that hands an app to the person by relaunching it on their display, or with `xpra` attach/detach to move a live app between displays.

## What is left, per OS (in order)

1. **Windows:**
   - compile on Windows and fix the API drift;
   - `snapshot` via UIA, with the index map per pid as in Serve.swift;
   - `screenshot` via Windows.Graphics.Capture;
   - `key` (a VK map, with UIA preferred for chords);
   - `bounds` / `frontmost`;
   - wire the helper path for `process.platform === 'win32'` in `apps/desktop/electron/mac/pi-mac-path.ts`.
2. **Linux:**
   - compile on Ubuntu;
   - `snapshot` via the `atspi` crate (zbus);
   - `screenshot` (`GetImage` → PNG);
   - `key` / `type` (keysym → keycode through `GetKeyboardMapping`);
   - `.desktop` name resolution in `launch`;
   - the monitor stream (`--stream`) from the agent display;
   - wire the helper path for `linux`.
3. **Both:**
   - port the focus guard and the window-change notice (shared; already in the TS tool layer);
   - the overlay is macOS-only for now. On an agent display the person cannot see it anyway, and the monitor in the canvas shows the work.
