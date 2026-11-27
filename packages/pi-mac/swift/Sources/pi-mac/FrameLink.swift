import AppKit
import QuartzCore

/*
 * ONE CALL PER DISPLAY REFRESH, ON THE MAIN THREAD.
 *
 * The user (2026-11-26): "can the box track the button in realtime (~120 fps)
 * so there's no visible lag? … also apply this to the fake cursor". Anything
 * that follows something on screen reads its target here, once per frame of
 * the display it is on (120 Hz on a ProMotion Mac), and moves in the same
 * frame with no animation: no poll interval to wait out, no tween to lag
 * behind, no pipe to Node and back.
 */
final class FrameLink: NSObject {
  private var link: CADisplayLink?
  private let onFrame: (CFTimeInterval) -> Void

  init(onFrame: @escaping (CFTimeInterval) -> Void) {
    self.onFrame = onFrame
  }

  var running: Bool { link != nil }

  /// Start ticking with the refresh of the display `view` is on.
  func start(on view: NSView) {
    guard link == nil else { return }
    let l = view.displayLink(target: self, selector: #selector(tick(_:)))
    l.add(to: .main, forMode: .common)
    link = l
  }

  func stop() {
    link?.invalidate()
    link = nil
  }

  @objc private func tick(_ l: CADisplayLink) {
    onFrame(l.timestamp)
  }
}

/// A window's live frame from the window server, by number — top-left global
/// coordinates, the same space as Accessibility frames. About 50 µs.
func windowServerFrame(_ number: Int) -> CGRect? {
  guard number > 0 else { return nil }
  // The array holds the window ids themselves, as pointer-sized values.
  var value: UnsafeRawPointer? = UnsafeRawPointer(bitPattern: UInt(number))
  let array = CFArrayCreate(nil, &value, 1, nil)
  guard let ids = array,
    let info = CGWindowListCreateDescriptionFromArray(ids) as? [[String: Any]],
    let first = info.first,
    let b = first[kCGWindowBounds as String] as? [String: Any],
    let r = CGRect(dictionaryRepresentation: b as CFDictionary)
  else { return nil }
  return r
}
