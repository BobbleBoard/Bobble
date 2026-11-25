//! One backend per OS. macOS is served by the Swift helper (pi-mac), so on a
//! Mac this binary only builds the unsupported stub — which keeps `cargo
//! check` meaningful on the machine the app is developed on.

use crate::backend::Backend;

#[cfg(target_os = "linux")]
mod linux;
#[cfg(not(any(windows, target_os = "linux")))]
mod other;
#[cfg(windows)]
mod windows;

pub fn make_backend() -> Box<dyn Backend> {
    #[cfg(windows)]
    {
        Box::new(windows::WinBackend::new())
    }
    #[cfg(target_os = "linux")]
    {
        Box::new(linux::LinuxBackend::new())
    }
    #[cfg(not(any(windows, target_os = "linux")))]
    {
        Box::new(other::Unsupported)
    }
}
