//! macOS (and anything else): computer use there is the Swift helper's job.

use crate::backend::Backend;
use crate::protocol::Reply;
use serde_json::json;

pub struct Unsupported;

impl Backend for Unsupported {
    fn check(&mut self) -> Reply {
        Ok(json!({
            "platform": std::env::consts::OS,
            "accessibility": false,
            "screenRecording": false,
            "note": "on macOS computer use is served by pi-mac; this helper is for Windows and Linux",
        }))
    }
}
