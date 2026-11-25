//! Linux backend (Ubuntu / Debian first). NOT YET BUILT OR RUN ON LINUX —
//! written from the X11/XTest documentation as a starting point.
//!
//! THE MODEL: AN AGENT DISPLAY.
//!
//! On macOS the person's pointer and focus are protected by delivering input
//! to one process. X11 has no per-process input queue that toolkits trust
//! (GTK and Qt drop XSendEvent events, which carry `send_event = true`), and
//! Wayland forbids a client from injecting input into another at all. Both
//! problems disappear if the controlled apps run on a DISPLAY OF THEIR OWN:
//!
//!   Xvfb :<n> -screen 0 1920x1080x24 -nolisten tcp        (package: xvfb)
//!
//! Apps launched with DISPLAY=:<n> (and WAYLAND_DISPLAY unset, so GTK/Qt pick
//! X11) draw there. XTest on THAT display moves THAT display's pointer and
//! types into THAT display's focus — the person's own session is never
//! touched, on X11 and Wayland alike. It is total background by construction,
//! and the same idea as the macOS virtual display.
//!
//! | macOS (pi-mac)                 | Linux (this file)                                   |
//! |--------------------------------|-----------------------------------------------------|
//! | AX tree                        | AT-SPI2 over D-Bus (at-spi2-core; apps on the agent |
//! |                                | display join the same session bus). Action.DoAction |
//! |                                | / EditableText.SetTextContents = AXPress / SetValue |
//! | CGEvent.postToPid              | XTest FakeInput on the agent display                |
//! | ScreenCaptureKit               | GetImage of the window on the agent display (or     |
//! |                                | MIT-SHM for speed); the whole agent display for the |
//! |                                | monitor stream                                      |
//! | open -g                        | spawn with DISPLAY=:<n>; it can never appear on the |
//! |                                | person's screen                                     |
//! | windows                        | _NET_CLIENT_LIST (needs a WM on the agent display — |
//! |                                | run a tiny one, e.g. `openbox`, or read QueryTree   |
//! |                                | children with _NET_WM_PID)                          |
//!
//! APPS ALREADY OPEN ON THE PERSON'S DISPLAY cannot be moved to the agent
//! display. For those: AT-SPI actions only (they need no input), and say in
//! words that clicking by position needs the app relaunched by Bobble.
//!
//! PACKAGES (apt): xvfb at-spi2-core libx11-6 libxtst6 — plus `openbox` if
//! window management is wanted on the agent display. Grants: none on X11; on
//! a Wayland session nothing is needed either, because the person's
//! compositor is never asked for anything.

use crate::backend::Backend;
use crate::protocol::{f64_of, int_of, rect, str_of, Params, Reply};
use serde_json::{json, Value};
use std::process::{Child, Command};
use x11rb::connection::Connection;
use x11rb::protocol::xproto::{AtomEnum, ConnectionExt as _, Window};
use x11rb::protocol::xtest::ConnectionExt as _;
use x11rb::rust_connection::RustConnection;

/// The display number the agent display lives on. High enough not to clash
/// with the person's :0/:1 or with an SSH-forwarded :10.
const AGENT_DISPLAY: u32 = 87;

pub struct LinuxBackend {
    xvfb: Option<Child>,
    conn: Option<(RustConnection, usize)>,
    controlled: Option<u32>,
}

impl LinuxBackend {
    pub fn new() -> Self {
        Self { xvfb: None, conn: None, controlled: None }
    }

    fn display_name() -> String {
        format!(":{AGENT_DISPLAY}")
    }

    /// Start the agent display once, and connect to it.
    fn agent(&mut self) -> Result<&(RustConnection, usize), String> {
        if self.conn.is_none() {
            if self.xvfb.is_none() {
                let child = Command::new("Xvfb")
                    .args([
                        &Self::display_name(),
                        "-screen",
                        "0",
                        "1920x1080x24",
                        "-nolisten",
                        "tcp",
                    ])
                    .spawn()
                    .map_err(|e| {
                        format!(
                            "could not start the agent display (Xvfb): {e} — install it with \
                             `sudo apt install xvfb`"
                        )
                    })?;
                self.xvfb = Some(child);
                std::thread::sleep(std::time::Duration::from_millis(400));
            }
            let (conn, screen) = x11rb::connect(Some(&Self::display_name()))
                .map_err(|e| format!("could not reach the agent display: {e}"))?;
            self.conn = Some((conn, screen));
        }
        Ok(self.conn.as_ref().expect("just set"))
    }

    fn root(&mut self) -> Result<Window, String> {
        let (conn, screen) = self.agent()?;
        Ok(conn.setup().roots[*screen].root)
    }

    /// (window, pid, title, frame) for every top-level window on the agent display.
    fn agent_windows(&mut self) -> Result<Vec<(Window, Option<u32>, String, [i32; 4])>, String> {
        let root = self.root()?;
        let (conn, _) = self.agent()?;
        let err = |e: x11rb::errors::ReplyError| e.to_string();
        let pid_atom = conn
            .intern_atom(false, b"_NET_WM_PID")
            .map_err(|e| e.to_string())?
            .reply()
            .map_err(err)?
            .atom;
        let tree = conn.query_tree(root).map_err(|e| e.to_string())?.reply().map_err(err)?;
        let mut out = Vec::new();
        for w in tree.children {
            let Ok(attrs) = conn.get_window_attributes(w).map_err(|e| e.to_string())?.reply() else {
                continue;
            };
            if attrs.map_state != x11rb::protocol::xproto::MapState::VIEWABLE {
                continue;
            }
            let geo = conn.get_geometry(w).map_err(|e| e.to_string())?.reply().map_err(err)?;
            let pid = conn
                .get_property(false, w, pid_atom, AtomEnum::CARDINAL, 0, 1)
                .map_err(|e| e.to_string())?
                .reply()
                .ok()
                .and_then(|r| r.value32().and_then(|mut v| v.next()));
            let title = conn
                .get_property(false, w, AtomEnum::WM_NAME, AtomEnum::ANY, 0, 256)
                .map_err(|e| e.to_string())?
                .reply()
                .map(|r| String::from_utf8_lossy(&r.value).into_owned())
                .unwrap_or_default();
            out.push((
                w,
                pid,
                title,
                [geo.x as i32, geo.y as i32, geo.width as i32, geo.height as i32],
            ));
        }
        Ok(out)
    }

    /// XTest on the AGENT display: its own pointer, never the person's.
    fn fake(&mut self, kind: u8, detail: u8, x: i16, y: i16) -> Result<(), String> {
        let root = self.root()?;
        let (conn, _) = self.agent()?;
        conn.xtest_fake_input(kind, detail, 0, root, x, y, 0)
            .map_err(|e| e.to_string())?;
        conn.flush().map_err(|e| e.to_string())
    }
}

impl Drop for LinuxBackend {
    fn drop(&mut self) {
        if let Some(mut x) = self.xvfb.take() {
            let _ = x.kill();
        }
    }
}

// X11 core event codes for XTest FakeInput.
const KEY_PRESS: u8 = 2;
const KEY_RELEASE: u8 = 3;
const BUTTON_PRESS: u8 = 4;
const BUTTON_RELEASE: u8 = 5;
const MOTION_NOTIFY: u8 = 6;

impl Backend for LinuxBackend {
    fn check(&mut self) -> Reply {
        let xvfb = Command::new("sh").args(["-c", "command -v Xvfb"]).output();
        let has_xvfb = xvfb.map(|o| o.status.success()).unwrap_or(false);
        Ok(json!({
            "platform": "linux",
            "session": std::env::var("XDG_SESSION_TYPE").unwrap_or_default(),
            "agentDisplay": Self::display_name(),
            // "can act" / "can see" — both come from having the agent display.
            "accessibility": has_xvfb,
            "screenRecording": has_xvfb,
            "missing": if has_xvfb { Value::Null } else { json!("xvfb (sudo apt install xvfb)") },
        }))
    }

    fn launch(&mut self, p: &Params) -> Reply {
        let Some(app) = str_of(p, "app") else {
            return Ok(json!({ "ok": false, "error": "launch needs an app" }));
        };
        self.agent()?;
        // TODO(linux): resolve a display name to its .desktop file
        // (/usr/share/applications, ~/.local/share/applications) and run its
        // Exec line; flatpak apps need `flatpak run --env=DISPLAY=:87 …`.
        let child = Command::new(app)
            .env("DISPLAY", Self::display_name())
            .env_remove("WAYLAND_DISPLAY")
            .env("GDK_BACKEND", "x11")
            .env("QT_QPA_PLATFORM", "xcb")
            .spawn()
            .map_err(|e| format!("could not start {app}: {e}"))?;
        let pid = child.id();
        self.controlled = Some(pid);
        let mut bounds = Value::Null;
        for _ in 0..80 {
            std::thread::sleep(std::time::Duration::from_millis(100));
            if let Some(w) = self.agent_windows()?.into_iter().find(|w| w.1 == Some(pid)) {
                bounds = rect(w.3[0] as f64, w.3[1] as f64, w.3[2] as f64, w.3[3] as f64);
                break;
            }
        }
        Ok(json!({ "ok": true, "app": app, "pid": pid, "bounds": bounds }))
    }

    fn windows(&mut self, p: &Params) -> Reply {
        let pid = int_of(p, "pid").map(|v| v as u32).or(self.controlled);
        let list: Vec<Value> = self
            .agent_windows()?
            .into_iter()
            .filter(|w| pid.is_none() || w.1 == pid)
            .enumerate()
            .map(|(i, w)| {
                json!({
                    "windowId": w.0,
                    "title": w.2,
                    "role": "AXWindow",
                    "subrole": "",
                    "frame": rect(w.3[0] as f64, w.3[1] as f64, w.3[2] as f64, w.3[3] as f64),
                    "main": i == 0,
                    "focused": false,
                    "modal": false,
                    "sheet": false,
                    "hostPid": w.1,
                })
            })
            .collect();
        Ok(json!({ "ok": true, "pid": pid, "windows": list }))
    }

    fn click(&mut self, p: &Params) -> Reply {
        let (Some(x), Some(y)) = (f64_of(p, "x"), f64_of(p, "y")) else {
            // TODO(linux): `index` → AT-SPI Action.DoAction(0) on the element.
            return Ok(json!({ "found": false, "error": "click by index is not built on Linux yet" }));
        };
        let (x, y) = (x as i16, y as i16);
        self.fake(MOTION_NOTIFY, 0, x, y)?;
        self.fake(BUTTON_PRESS, 1, x, y)?;
        self.fake(BUTTON_RELEASE, 1, x, y)?;
        Ok(json!({ "found": true, "mode": "xtestAgentDisplay", "background": true, "x": x, "y": y }))
    }

    fn drag(&mut self, p: &Params) -> Reply {
        let (Some(fx), Some(fy), Some(tx), Some(ty)) =
            (f64_of(p, "fromX"), f64_of(p, "fromY"), f64_of(p, "toX"), f64_of(p, "toY"))
        else {
            return Ok(json!({ "found": false, "error": "drag needs fromX,fromY,toX,toY" }));
        };
        let button = match str_of(p, "button") {
            Some("middle") => 2,
            Some("right") => 3,
            _ => 1,
        };
        self.fake(MOTION_NOTIFY, 0, fx as i16, fy as i16)?;
        self.fake(BUTTON_PRESS, button, fx as i16, fy as i16)?;
        for i in 1..=20 {
            let t = i as f64 / 20.0;
            let (x, y) = (fx + (tx - fx) * t, fy + (ty - fy) * t);
            self.fake(MOTION_NOTIFY, 0, x as i16, y as i16)?;
            std::thread::sleep(std::time::Duration::from_millis(16));
        }
        self.fake(BUTTON_RELEASE, button, tx as i16, ty as i16)?;
        Ok(json!({ "found": true, "mode": "xtestAgentDisplay", "background": true,
                   "fromX": fx, "fromY": fy, "toX": tx, "toY": ty }))
    }

    fn key(&mut self, p: &Params) -> Reply {
        let Some(combo) = str_of(p, "combo") else {
            return Ok(json!({ "ok": false, "error": "key needs a combo" }));
        };
        // TODO(linux): map the combo's keysyms to keycodes with
        // GetKeyboardMapping (the macOS parseCombo vocabulary: cmd→Super is
        // wrong for Linux apps — map cmd to Control here), press modifiers,
        // the key, release in reverse.
        let _ = (KEY_PRESS, KEY_RELEASE);
        Ok(json!({ "ok": false, "error": format!("key combos are not built on Linux yet ({combo})") }))
    }
}
