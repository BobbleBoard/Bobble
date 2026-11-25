//! The wire, identical to the macOS helper's (`packages/pi-mac`, Protocol.swift).
//!
//! One JSON object per line on stdin: `{ "id": n, "method": "...", "params": {...} }`.
//! One per line on stdout: `{ "id": n, "ok": true, "result": {...} }` or
//! `{ "id": n, "ok": false, "error": "..." }`. Unsolicited lines carry no id:
//! `{ "event": "...", "data": {...} }`. Diagnostics go to stderr, never stdout.
//!
//! Keeping the wire byte-compatible is the whole point: the desktop app's
//! bridge (apps/desktop/electron/mac/mac-agent.ts) and every tool in
//! packages/mac-computer-use talk to this binary exactly as they talk to pi-mac.

use serde_json::{json, Map, Value};
use std::io::Write;

pub type Params = Map<String, Value>;

/// A method's answer. `Err` becomes `{ ok: false, error }`; a refusal that the
/// tools should read as words (Accessibility off, no window) is an `Ok` result
/// carrying `found: false` / `error`, exactly as on macOS.
pub type Reply = Result<Value, String>;

pub fn emit(obj: &Value) {
    let mut out = std::io::stdout().lock();
    let _ = serde_json::to_writer(&mut out, obj);
    let _ = out.write_all(b"\n");
    let _ = out.flush();
}

pub fn emit_reply(id: Option<i64>, reply: Reply) {
    let mut obj = match reply {
        Ok(result) => json!({ "ok": true, "result": result }),
        Err(error) => json!({ "ok": false, "error": error }),
    };
    if let Some(id) = id {
        obj["id"] = json!(id);
    }
    emit(&obj);
}

#[allow(dead_code)]
pub fn emit_event(event: &str, data: Value) {
    emit(&json!({ "event": event, "data": data }));
}

// ── param readers (the same leniency as Serve.swift's intOf/doubleOf) ──────

pub fn int_of(p: &Params, key: &str) -> Option<i64> {
    match p.get(key)? {
        Value::Number(n) => n.as_i64().or_else(|| n.as_f64().map(|f| f as i64)),
        Value::String(s) => s.trim().parse().ok(),
        _ => None,
    }
}

pub fn f64_of(p: &Params, key: &str) -> Option<f64> {
    match p.get(key)? {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => s.trim().parse().ok(),
        _ => None,
    }
}

pub fn str_of<'a>(p: &'a Params, key: &str) -> Option<&'a str> {
    p.get(key)?.as_str()
}

pub fn bool_of(p: &Params, key: &str) -> bool {
    matches!(p.get(key), Some(Value::Bool(true)))
}

/// `windowIds: [n…]` and/or `windowId: n` — the windows a look or act is
/// limited to (see `windowIdSet` in Serve.swift).
pub fn window_ids(p: &Params) -> Vec<i64> {
    let mut ids: Vec<i64> = p
        .get("windowIds")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_i64).collect())
        .unwrap_or_default();
    if let Some(id) = int_of(p, "windowId") {
        if !ids.contains(&id) {
            ids.push(id);
        }
    }
    ids
}

/// A rectangle in the global top-left, points-not-pixels space every method
/// speaks (the macOS helper's `rectDict`).
pub fn rect(x: f64, y: f64, w: f64, h: f64) -> Value {
    json!({ "x": x, "y": y, "w": w, "h": h })
}
