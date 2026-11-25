//! Windows 10/11 backend. NOT YET BUILT OR RUN ON WINDOWS — written from the
//! API documentation as a starting point, so the first session on a Windows
//! machine compiles, fixes and measures rather than designs from scratch.
//!
//! THE MODEL (same three rules as macOS, backend.rs):
//!
//! | macOS (pi-mac)                         | Windows (this file)                                  |
//! |----------------------------------------|------------------------------------------------------|
//! | AX tree, AXPress/AXSetValue            | UI Automation: ElementFromHandle + FindAll; Invoke / |
//! |                                        | Value / Toggle / ExpandCollapse patterns (no input)  |
//! | CGEvent.postToPid + window stamp       | PostMessageW(WM_LBUTTONDOWN/UP, WM_MOUSEMOVE,        |
//! |                                        | WM_CHAR, WM_KEYDOWN) to the HWND under the point,    |
//! |                                        | client coordinates — no SendInput, no cursor move    |
//! | ScreenCaptureKit per window            | Windows.Graphics.Capture from the HWND (covered      |
//! |                                        | windows fine, minimized not) → PrintWindow(          |
//! |                                        | PW_RENDERFULLCONTENT) as the fallback                |
//! | `open -g`, then never above the user   | CreateProcess with SW_SHOWNOACTIVATE + a foreground  |
//! |                                        | lock during launch, then SetWindowPos(HWND_BOTTOM,   |
//! |                                        | SWP_NOACTIVATE): it opens BEHIND the person's windows|
//! | focus guard (Serve.swift handBackFocus)| GetForegroundWindow before/after; LockSetForeground- |
//! |                                        | Window(LSFW_LOCK) around acts that may self-activate |
//! | TCC grants                             | none needed for same-integrity apps; an elevated     |
//! |                                        | (admin) target refuses UIA/PostMessage from a normal |
//! |                                        | process (UIPI) — say so, never retry                 |
//!
//! WHAT IS KNOWN TO BE HARD (decide on the machine, with measurements):
//! - Apps that read input through Raw Input / DirectInput (games, some 3D
//!   tools) ignore posted WM_* messages, the way Blender's button-down read the
//!   real pointer on macOS. Those need the agent desktop (below) or must be
//!   refused in words.
//! - Modifier chords: a posted WM_KEYDOWN carries no modifier state;
//!   GetKeyState in the target still reports the real keyboard. Prefer UIA
//!   (Invoke on the menu item / a pattern) for chords like Ctrl+S.
//! - Coordinates: run per-monitor-DPI-aware (v2) and convert to the logical
//!   points the protocol speaks (divide by GetDpiForWindow / 96).
//! - TOTAL BACKGROUND option, for apps that misbehave behind other windows:
//!   a second Win32 desktop (CreateDesktopW + STARTUPINFO.lpDesktop) is fully
//!   invisible and has its own input queue — SendInput there never touches
//!   the person's desktop. Capture on a non-input desktop is limited (DWM does
//!   not compose it), so measure PrintWindow there before choosing it. This is
//!   the counterpart of the macOS virtual display / Linux Xvfb agent display.

#![allow(clippy::missing_safety_doc)]

use crate::backend::Backend;
use crate::protocol::{f64_of, int_of, rect, str_of, Params, Reply};
use serde_json::{json, Value};
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{BOOL, HWND, LPARAM, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
use windows::Win32::Graphics::Gdi::ScreenToClient;
use windows::Win32::System::Threading::{
    CreateProcessW, PROCESS_CREATION_FLAGS, PROCESS_INFORMATION, STARTUPINFOW,
};
use windows::Win32::UI::WindowsAndMessaging::{
    ChildWindowFromPointEx, EnumWindows, GetForegroundWindow, GetWindowTextW,
    GetWindowThreadProcessId, IsWindowVisible, LockSetForegroundWindow, PostMessageW,
    SetWindowPos, CWP_SKIPINVISIBLE, CWP_SKIPTRANSPARENT, HWND_BOTTOM, LSFW_LOCK, LSFW_UNLOCK,
    STARTF_USESHOWWINDOW, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SW_SHOWNOACTIVATE,
    WM_CHAR, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MOUSEMOVE,
};

pub struct WinBackend {
    /// The app last launched/looked at — acts with no pid go here, never to
    /// whatever is in front (the macOS rule from bcc80221).
    controlled: Option<u32>,
}

impl WinBackend {
    pub fn new() -> Self {
        Self { controlled: None }
    }

    fn target_pid(&self, p: &Params) -> Option<u32> {
        int_of(p, "pid").map(|v| v as u32).or(self.controlled)
        // TODO(windows): resolve `app` by executable / window title, like
        // resolveTargetPid on macOS (substring match on the process name).
    }
}

/// One top-level window: what `windows` reports and what acts aim at.
struct Win {
    hwnd: HWND,
    pid: u32,
    title: String,
    frame: RECT,
}

fn top_level_windows() -> Vec<Win> {
    unsafe extern "system" fn each(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let out = &mut *(lparam.0 as *mut Vec<Win>);
        if !IsWindowVisible(hwnd).as_bool() {
            return BOOL(1);
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        let mut buf = [0u16; 512];
        let n = GetWindowTextW(hwnd, &mut buf);
        let title = String::from_utf16_lossy(&buf[..n.max(0) as usize]);
        let mut frame = RECT::default();
        // The visible frame, without the invisible resize borders GetWindowRect includes.
        let _ = DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            &mut frame as *mut RECT as *mut _,
            std::mem::size_of::<RECT>() as u32,
        );
        if frame.right - frame.left > 40 && frame.bottom - frame.top > 40 {
            out.push(Win { hwnd, pid, title, frame });
        }
        BOOL(1)
    }
    let mut out: Vec<Win> = Vec::new();
    unsafe {
        let _ = EnumWindows(Some(each), LPARAM(&mut out as *mut Vec<Win> as isize));
    }
    out // EnumWindows walks top-to-bottom z-order: index 0 is frontmost
}

fn frame_value(r: &RECT) -> Value {
    // TODO(windows): divide by the window's DPI scale so these are logical
    // points like macOS's (GetDpiForWindow(hwnd) / 96.0).
    rect(
        r.left as f64,
        r.top as f64,
        (r.right - r.left) as f64,
        (r.bottom - r.top) as f64,
    )
}

fn make_lparam(x: i32, y: i32) -> LPARAM {
    LPARAM(((y as u16 as u32) << 16 | (x as u16 as u32)) as isize)
}

impl Backend for WinBackend {
    fn check(&mut self) -> Reply {
        // No TCC: a same-integrity process may use UIA and post messages. An
        // elevated target is the one refusal (UIPI); report it per act.
        Ok(json!({ "platform": "windows", "accessibility": true, "screenRecording": true }))
    }

    fn windows(&mut self, p: &Params) -> Reply {
        let Some(pid) = self.target_pid(p) else {
            return Ok(json!({ "ok": false, "error": "no such app" }));
        };
        let list: Vec<Value> = top_level_windows()
            .into_iter()
            .filter(|w| w.pid == pid)
            .enumerate()
            .map(|(i, w)| {
                json!({
                    "windowId": w.hwnd.0 as isize,
                    "title": w.title,
                    "role": "AXWindow",
                    "subrole": "",
                    "frame": frame_value(&w.frame),
                    "main": i == 0,
                    "focused": unsafe { GetForegroundWindow() } == w.hwnd,
                    // TODO(windows): modal = owned window with WS_EX_DLGMODALFRAME
                    // whose owner is disabled (IsWindowEnabled(owner) == false).
                    "modal": false,
                    "sheet": false,
                    "hostPid": pid,
                })
            })
            .collect();
        Ok(json!({ "ok": true, "pid": pid, "windows": list }))
    }

    fn frontmost(&mut self, _p: &Params) -> Reply {
        let hwnd = unsafe { GetForegroundWindow() };
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
        // TODO(windows): userSwitchInputMsAgo from GetLastInputInfo is ANY
        // input; a person's switch is a click or Alt/Win — hook-free estimate:
        // record GetForegroundWindow changes not caused by our own acts.
        Ok(json!({ "ok": true, "pid": pid, "app": "" }))
    }

    fn click(&mut self, p: &Params) -> Reply {
        let (Some(x), Some(y)) = (f64_of(p, "x"), f64_of(p, "y")) else {
            // TODO(windows): `index` → the UIA element from the last snapshot;
            // InvokePattern.Invoke() first (no input at all), then a posted
            // click at its BoundingRectangle centre.
            return Ok(json!({ "found": false, "error": "click by index is not built on Windows yet" }));
        };
        let Some(pid) = self.target_pid(p) else {
            return Ok(json!({ "found": false, "error": "no app to deliver the click to" }));
        };
        // The window the model named, else the target app's topmost window under the point.
        let named = int_of(p, "windowId").map(|v| HWND(v as isize as *mut _));
        let top = named.or_else(|| {
            top_level_windows().into_iter().find(|w| {
                w.pid == pid
                    && (x as i32) >= w.frame.left
                    && (x as i32) < w.frame.right
                    && (y as i32) >= w.frame.top
                    && (y as i32) < w.frame.bottom
            })
            .map(|w| w.hwnd)
        });
        let Some(top) = top else {
            return Ok(json!({ "found": false, "error": "no window of that app is at that point" }));
        };
        unsafe {
            // Deepest child under the point, in its own client coordinates.
            let mut pt = POINT { x: x as i32, y: y as i32 };
            let mut client = pt;
            let _ = ScreenToClient(top, &mut client);
            let child = ChildWindowFromPointEx(top, client, CWP_SKIPINVISIBLE | CWP_SKIPTRANSPARENT);
            let hwnd = if child.0.is_null() { top } else { child };
            let _ = ScreenToClient(hwnd, &mut pt);
            let lp = make_lparam(pt.x, pt.y);
            let _ = PostMessageW(hwnd, WM_MOUSEMOVE, WPARAM(0), lp);
            let _ = PostMessageW(hwnd, WM_LBUTTONDOWN, WPARAM(0x0001), lp); // MK_LBUTTON
            let _ = PostMessageW(hwnd, WM_LBUTTONUP, WPARAM(0), lp);
        }
        Ok(json!({ "found": true, "mode": "postMessage", "background": true, "x": x, "y": y }))
    }

    fn type_text(&mut self, p: &Params) -> Reply {
        let Some(text) = str_of(p, "text") else {
            return Ok(json!({ "found": false, "error": "type needs text" }));
        };
        // TODO(windows): with `index`, ValuePattern.SetValue first (no
        // keystrokes at all, like AXSetValue). Without one: WM_CHAR to the
        // target's focused control — GetGUIThreadInfo(thread).hwndFocus.
        let Some(pid) = self.target_pid(p) else {
            return Ok(json!({ "found": false, "error": "no app to type into" }));
        };
        let Some(w) = top_level_windows().into_iter().find(|w| w.pid == pid) else {
            return Ok(json!({ "found": false, "error": "that app has no window" }));
        };
        for unit in text.encode_utf16() {
            unsafe {
                let _ = PostMessageW(w.hwnd, WM_CHAR, WPARAM(unit as usize), LPARAM(1));
            }
        }
        Ok(json!({ "found": true, "mode": "wmChar", "background": true }))
    }

    fn launch(&mut self, p: &Params) -> Reply {
        let Some(app) = str_of(p, "app") else {
            return Ok(json!({ "ok": false, "error": "launch needs an app" }));
        };
        // TODO(windows): resolve a display name ("Blender") to an executable
        // via the Start-menu .lnk targets / App Paths registry, and UWP apps
        // via IApplicationActivationManager::ActivateApplication(AO_NOFOCUS…).
        let mut cmd: Vec<u16> = app.encode_utf16().chain(std::iter::once(0)).collect();
        let si = STARTUPINFOW {
            cb: std::mem::size_of::<STARTUPINFOW>() as u32,
            dwFlags: STARTF_USESHOWWINDOW,
            wShowWindow: SW_SHOWNOACTIVATE.0 as u16,
            ..Default::default()
        };
        let mut pi = PROCESS_INFORMATION::default();
        unsafe {
            // Nobody but the person may take the foreground while this app starts.
            let _ = LockSetForegroundWindow(LSFW_LOCK);
            let created = CreateProcessW(
                PCWSTR::null(),
                PWSTR(cmd.as_mut_ptr()),
                None,
                None,
                false,
                PROCESS_CREATION_FLAGS(0),
                None,
                PCWSTR::null(),
                &si,
                &mut pi,
            );
            if created.is_err() {
                let _ = LockSetForegroundWindow(LSFW_UNLOCK);
                return Ok(json!({ "ok": false, "app": app, "error": "could not start it" }));
            }
        }
        let pid = pi.dwProcessId;
        self.controlled = Some(pid);
        // Wait for its first window, then put it BEHIND everything without activating it.
        let mut bounds = Value::Null;
        for _ in 0..80 {
            std::thread::sleep(std::time::Duration::from_millis(100));
            if let Some(w) = top_level_windows().into_iter().find(|w| w.pid == pid) {
                unsafe {
                    let _ = SetWindowPos(
                        w.hwnd,
                        HWND_BOTTOM,
                        0,
                        0,
                        0,
                        0,
                        SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE,
                    );
                }
                bounds = frame_value(&w.frame);
                break;
            }
        }
        unsafe {
            let _ = LockSetForegroundWindow(LSFW_UNLOCK);
        }
        Ok(json!({ "ok": true, "app": app, "pid": pid, "bounds": bounds }))
    }
}
