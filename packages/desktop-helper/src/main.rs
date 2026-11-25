//! `pi-desktop` — computer use for Windows and Linux.
//!
//! The macOS helper is `packages/pi-mac` (Swift). This binary is its
//! counterpart on the other two OSes and speaks the SAME NDJSON protocol
//! (protocol.rs), so the desktop app's bridge and every `mac_*` tool work
//! against it unchanged; only the helper path differs per OS.
//!
//!   pi-desktop --serve     the persistent request loop the app spawns
//!   pi-desktop --check     one-shot grant/platform report (JSON)
//!
//! See README.md for the design per OS and what is left to build.

mod backend;
mod platform;
mod protocol;

use protocol::{emit, emit_reply, Params};
use serde_json::Value;
use std::io::BufRead;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut backend = platform::make_backend();
    match args.first().map(String::as_str) {
        Some("--check") => match backend.check() {
            Ok(v) => emit(&v),
            Err(e) => {
                eprintln!("check failed: {e}");
                std::process::exit(1);
            }
        },
        Some("--serve") | None => serve(backend.as_mut()),
        Some(other) => {
            eprintln!("usage: pi-desktop --serve | --check  (unknown: {other})");
            std::process::exit(2);
        }
    }
}

/// One request per stdin line, one reply per stdout line; EOF ends the loop
/// (the app closed the pipe), exactly as `runServe` in Serve.swift.
fn serve(backend: &mut dyn backend::Backend) {
    let stdin = std::io::stdin();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let Ok(Value::Object(obj)) = serde_json::from_str::<Value>(&line) else {
            emit_reply(None, Err("malformed request".into()));
            continue;
        };
        let id = obj.get("id").and_then(Value::as_i64);
        let Some(method) = obj.get("method").and_then(Value::as_str) else {
            emit_reply(id, Err("missing method".into()));
            continue;
        };
        let params: Params = match obj.get("params") {
            Some(Value::Object(m)) => m.clone(),
            _ => Params::new(),
        };
        emit_reply(id, backend::dispatch(backend, method, &params));
    }
}
