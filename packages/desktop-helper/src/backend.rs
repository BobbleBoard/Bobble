//! What every OS has to provide — one method per helper verb, mirroring the
//! `dispatchInner` switch in packages/pi-mac/swift/Sources/pi-mac/Serve.swift.
//!
//! Each default answers "not implemented on this OS yet" so a half-built
//! backend fails in words, per verb, instead of the app reading silence as
//! success (the macOS lesson: an act that "succeeded" and did nothing sent a
//! model to osascript). Fill these in per OS in platform/*.rs.
//!
//! THE THREE RULES every implementation keeps (they are the product):
//!   1. Background. Never move the person's real pointer, never take their
//!      keyboard focus, never bring a window above theirs. Input is delivered
//!      to the target window/process; looks are taken of the target window.
//!   2. Honest. An act that could not be delivered says so (`found: false`,
//!      `error: "<why, and what to do>"`), never `ok`.
//!   3. Same shapes. Results carry the same keys as on macOS, in the same
//!      global top-left coordinate space (logical points, not device pixels),
//!      so the tool layer — including 0–1000 picture coordinates — is shared.

use crate::protocol::{Params, Reply};
use serde_json::{json, Value};

pub trait Backend {
    /// The OS, and whether the grants computer use needs are in place.
    /// macOS answers `{ accessibility, screenRecording }`; other OSes add their
    /// own keys but keep those two meaning "can act" and "can see".
    fn check(&mut self) -> Reply;

    /// Ask the OS for what `check` found missing, as the app the person sees.
    fn prompt_grants(&mut self) -> Reply {
        self.check()
    }

    // ── looking ─────────────────────────────────────────────────────────
    /// The app's controls as an indexed list (+ optional picture). Params:
    /// `app` | `pid`, `cap`, `find`, `from`, `screenshot`, `windowIds`.
    fn snapshot(&mut self, p: &Params) -> Reply {
        not_yet("snapshot", p)
    }
    /// Every window the app has: `{ app, pid, windows: [{ windowId, title,
    /// role, subrole, frame, main, focused, modal, sheet, hostPid }], union,
    /// active, dialog }`. Params: `app` | `pid`, `all`.
    fn windows(&mut self, p: &Params) -> Reply {
        not_yet("windows", p)
    }
    /// A picture of the app's windows (or `windowIds` only): `{ base64,
    /// mimeType, rect, width, height, inlineWidth, inlineHeight, path }`.
    fn screenshot(&mut self, p: &Params) -> Reply {
        not_yet("screenshot", p)
    }
    /// Union frame of the app's surfaces + occlusion: `{ x, y, w, h, pid,
    /// windowId, frontmost, onScreen, occluded, covered }`.
    fn bounds(&mut self, p: &Params) -> Reply {
        not_yet("bounds", p)
    }
    /// The app the person is in: `{ app, pid, bundleId, userSwitchInputMsAgo }`.
    fn frontmost(&mut self, p: &Params) -> Reply {
        not_yet("frontmost", p)
    }

    // ── acting (always delivered to the target, never through the person's
    //    pointer or focus) ──────────────────────────────────────────────────
    /// `index` | `x,y` (+ `windowId`): `{ found, mode, background, x, y }`.
    fn click(&mut self, p: &Params) -> Reply {
        not_yet("click", p)
    }
    /// `fromIndex|fromX,fromY`, `toIndex|toX,toY`, `button`, `durationMs`,
    /// `windowId`: `{ found, mode, button, fromX, fromY, toX, toY }`.
    fn drag(&mut self, p: &Params) -> Reply {
        not_yet("drag", p)
    }
    /// `text`, `index?`, `append?`, `submit?`: `{ found, mode, submitted }`.
    fn type_text(&mut self, p: &Params) -> Reply {
        not_yet("type", p)
    }
    /// `combo` ("ctrl+s", "return", …): `{ ok, background }`.
    fn key(&mut self, p: &Params) -> Reply {
        not_yet("key", p)
    }
    /// `dx`, `dy` (pixels, + direction/amount): `{ ok, mode, moved }`.
    fn scroll(&mut self, p: &Params) -> Reply {
        not_yet("scroll", p)
    }
    /// A menu-bar path ("File > Save"): Windows has per-window menus and
    /// ribbons, Linux has per-window menus — both reachable through the
    /// Accessibility tree (UIA ExpandCollapse/Invoke, AT-SPI Action).
    fn menu_click(&mut self, p: &Params) -> Reply {
        not_yet("menuClick", p)
    }

    // ── opening ─────────────────────────────────────────────────────────
    /// Open an app in the background: never activated, never above the
    /// person's windows (on Linux: on the agent display, see linux.rs).
    /// `{ ok, app, pid, bounds }`.
    fn launch(&mut self, p: &Params) -> Reply {
        not_yet("launch", p)
    }
    /// Explicit, person-requested activation only (the monitor's Open button).
    fn focus(&mut self, p: &Params) -> Reply {
        not_yet("focus", p)
    }
}

pub fn not_yet(method: &str, _p: &Params) -> Reply {
    Ok(json!({
        "ok": false,
        "found": false,
        "error": format!(
            "{method} is not implemented on {} yet — computer use on this OS is still being built",
            std::env::consts::OS
        ),
    }))
}

/// Route one request to the backend. Unknown methods are an error, as in
/// Serve.swift, so a typo never reads as success.
pub fn dispatch(b: &mut dyn Backend, method: &str, p: &Params) -> Reply {
    match method {
        "check" => b.check(),
        "promptGrants" => b.prompt_grants(),
        "snapshot" => b.snapshot(p),
        "windows" => b.windows(p),
        "screenshot" => b.screenshot(p),
        "bounds" => b.bounds(p),
        "frontmost" => b.frontmost(p),
        "click" => b.click(p),
        "drag" => b.drag(p),
        "type" => b.type_text(p),
        "key" => b.key(p),
        "scroll" => b.scroll(p),
        "menuClick" => b.menu_click(p),
        "launch" => b.launch(p),
        "focus" => b.focus(p),
        // macOS-only verbs (Chrome tab strip, recording, overlay) answer in
        // words until their counterparts exist.
        other => Err(format!("unknown method: {other}")),
    }
}

#[allow(dead_code)]
pub fn value_or_null(v: Option<Value>) -> Value {
    v.unwrap_or(Value::Null)
}
