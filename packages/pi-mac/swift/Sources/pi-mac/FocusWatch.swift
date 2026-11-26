import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

// ── the person's keyboard stays theirs ───────────────────────────────────────
//
// THE INVARIANT: an app Bobble opened onto the agent display, with no window on
// the person's screen, never holds their keyboard unless they chose it.
//
// The person, watching Godot launch: "quickly take focus and then go back …
// my typing get interrupted for a second". MEASURED: front Claude → Godot for
// 340 ms → Claude; the keystrokes in between went to Godot.
//
// It cannot be prevented at the source. The window server decides who comes
// forward (log: com.apple.SkyLight:processes, "CPS: …"), and an app that wants
// the front asks for it itself: activateIgnoringOtherApps:, or Carbon's
// SetFrontProcess. MEASURED, none of these was general:
//   - a stopped launch held past the window server's grace: Godot was still
//     accepted 0.3 s after it ran, even after a 4 s hold;
//   - a UIElement launch: the app's own setActivationPolicy(.regular) undid it;
//   - a cross-process type change: reported success and changed nothing;
//   - its windows on a Space not being shown: macOS SWITCHED the person's
//     display to that Space.
//
// So the guarantee is about the person's INPUT, which is general whatever the
// app does. One watcher sees every change of the front app:
//   - The person chose it: a ⌘ chord (⌘-Tab, ⌘-`), a click on the Dock, or Return
//     in a launcher (Spotlight and the like) just before. Its windows come to
//     their screen, and nothing hands the front "back"; that is them observing
//     it. Bobble's own Open (doFocus) releases the app before it activates it.
//   - It took the front itself: the person's app is made front again at once.
//   - Keys typed while it holds the front: an event tap moves each one to the
//     person's app instead. No keystroke lands in an app they did not choose.

private let skyLight = dlopen("/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight", RTLD_NOW)
private let appServices = dlopen(
  "/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices", RTLD_NOW)
private typealias GetFrontProcessFn = @convention(c) (UnsafeMutablePointer<ProcessSerialNumber>) -> Int32
private typealias GetProcessPIDFn = @convention(c) (
  UnsafePointer<ProcessSerialNumber>, UnsafeMutablePointer<pid_t>
) -> Int32
private let getFrontProcess = dlsym(skyLight, "SLPSGetFrontProcess").map {
  unsafeBitCast($0, to: GetFrontProcessFn.self)
}
private let getProcessPID = dlsym(appServices, "GetProcessPID").map {
  unsafeBitCast($0, to: GetProcessPIDFn.self)
}

/// The front process's pid straight from the window server: no run loop, safe
/// on any thread, ~40 µs (MEASURED). 0 when it cannot be read.
func frontPidNow() -> pid_t {
  guard let getFrontProcess, let getProcessPID else {
    return NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0
  }
  var psn = ProcessSerialNumber()
  var pid: pid_t = 0
  guard getFrontProcess(&psn) == 0, getProcessPID(&psn, &pid) == 0 else { return 0 }
  return pid
}

final class FocusWatch {
  static let shared = FocusWatch()

  private let lock = NSLock()
  /// Apps opened onto the agent display that the person has not taken.
  private var agentPids = Set<pid_t>()
  /// The app the person was last in (never one of `agentPids`).
  private var personFront: pid_t = 0
  private var lastFront: pid_t = 0
  /// The person's choosing signals, recorded by the tap.
  private var lastCommandAt = Date.distantPast
  private var lastClick: (at: Date, point: CGPoint)?
  private var lastKeyAt = Date.distantPast
  private var handingBack = false
  private var stolenAt: Date?
  private var stats = (steals: 0, handedBack: 0, choices: 0, keysMoved: 0, lastHandBackMs: -1)

  private var tap: CFMachPort?
  private var started = false
  private let handQueue = DispatchQueue(label: "pi-mac.focus-hand-back")

  /// Start guarding `pid`, an app just opened onto the agent display.
  func watch(_ pid: pid_t) {
    // The off switch, for measuring without it (and if it ever misbehaves).
    if ProcessInfo.processInfo.environment["PI_MAC_FOCUS_WATCH"] == "0" { return }
    lock.lock()
    agentPids.insert(pid)
    if personFront == 0 || agentPids.contains(personFront) {
      let f = frontPidNow()
      if f != 0, !agentPids.contains(f) { personFront = f }
    }
    let needsStart = !started
    started = true
    lock.unlock()
    if needsStart { startThread() }
  }

  /// The person took `pid` (Open, or their own switch): it is theirs now.
  func release(_ pid: pid_t) {
    lock.lock()
    agentPids.remove(pid)
    lock.unlock()
  }

  func isGuarded(_ pid: pid_t) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    return agentPids.contains(pid)
  }

  func summary() -> [String: Any] {
    lock.lock()
    defer { lock.unlock() }
    return [
      "guarded": agentPids.count, "keyGuard": tap != nil, "steals": stats.steals,
      "handedBack": stats.handedBack, "personChoices": stats.choices, "keysMoved": stats.keysMoved,
      "lastHandBackMs": stats.lastHandBackMs,
    ]
  }

  // ── the watcher thread: an event tap and a 5 ms look at the front ──────────

  private func startThread() {
    let t = Thread { [self] in
      installTap()
      let timer = CFRunLoopTimerCreateWithHandler(nil, CFAbsoluteTimeGetCurrent(), 0.005, 0, 0) {
        [self] _ in poll()
      }
      CFRunLoopAddTimer(CFRunLoopGetCurrent(), timer, .commonModes)
      CFRunLoopRun()
    }
    t.name = "pi-mac.focus-watch"
    t.qualityOfService = .userInteractive
    t.start()
  }

  private func installTap() {
    let types: [CGEventType] = [
      .keyDown, .keyUp, .flagsChanged, .leftMouseDown, .rightMouseDown, .otherMouseDown,
    ]
    let mask = types.reduce(CGEventMask(0)) { $0 | (CGEventMask(1) << $1.rawValue) }
    let refcon = Unmanaged.passUnretained(self).toOpaque()
    guard
      let port = CGEvent.tapCreate(
        tap: .cgSessionEventTap, place: .headInsertEventTap, options: .defaultTap,
        eventsOfInterest: mask,
        callback: { _, type, event, refcon in
          guard let refcon else { return Unmanaged.passUnretained(event) }
          let me = Unmanaged<FocusWatch>.fromOpaque(refcon).takeUnretainedValue()
          return me.onEvent(type, event)
        }, userInfo: refcon)
    else {
      // No Accessibility: steals are still handed back, keys cannot be moved.
      writeStderr("focus-watch: no event tap (Accessibility?); hand-back only\n")
      return
    }
    let src = CFMachPortCreateRunLoopSource(nil, port, 0)
    CFRunLoopAddSource(CFRunLoopGetCurrent(), src, .commonModes)
    CGEvent.tapEnable(tap: port, enable: true)
    lock.lock()
    tap = port
    lock.unlock()
  }

  /// Runs before the event reaches any app, so it must stay fast: no AX, no
  /// window lists. It only reads the front pid (~40 µs) and the guarded set.
  private func onEvent(_ type: CGEventType, _ event: CGEvent) -> Unmanaged<CGEvent>? {
    if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
      lock.lock()
      if let tap { CGEvent.tapEnable(tap: tap, enable: true) }
      lock.unlock()
      return Unmanaged.passUnretained(event)
    }
    // Only the person's own hardware input. Bobble's acts are posted to a pid
    // and never pass through here, but anything else synthetic is left alone.
    let fromHardware =
      event.getIntegerValueField(.eventSourceStateID)
      == Int64(CGEventSourceStateID.hidSystemState.rawValue)
    guard fromHardware else { return Unmanaged.passUnretained(event) }
    let now = Date()
    switch type {
    case .flagsChanged:
      if event.flags.contains(.maskCommand) || lastFlagsHadCommand {
        lock.lock()
        lastCommandAt = now
        lock.unlock()
      }
      lastFlagsHadCommand = event.flags.contains(.maskCommand)
      return Unmanaged.passUnretained(event)
    case .leftMouseDown, .rightMouseDown, .otherMouseDown:
      lock.lock()
      lastClick = (now, event.location)
      lock.unlock()
      return Unmanaged.passUnretained(event)
    case .keyDown, .keyUp:
      let front = frontPidNow()
      lock.lock()
      if type == .keyDown { lastKeyAt = now }
      let stolen = front != 0 && agentPids.contains(front)
      let target = personFront
      if stolen, target != 0, target != front { stats.keysMoved += 1 }
      lock.unlock()
      guard stolen, target != 0, target != front else { return Unmanaged.passUnretained(event) }
      // The key was meant for the app the person is in: it goes there, and
      // the front goes back to it.
      event.copy()?.postToPid(target)
      handBack(from: front)
      return nil
    default:
      return Unmanaged.passUnretained(event)
    }
  }
  private var lastFlagsHadCommand = false

  /// Every 5 ms: did the front change, and to whom?
  private func poll() {
    let front = frontPidNow()
    lock.lock()
    for pid in agentPids where kill(pid, 0) != 0 && errno == ESRCH { agentPids.remove(pid) }
    let changed = front != lastFront
    let previous = lastFront
    lastFront = front
    let guarded = front != 0 && agentPids.contains(front)
    let stuckSince = stolenAt
    lock.unlock()

    if !guarded {
      if changed, front != 0 {
        lock.lock()
        personFront = front
        stolenAt = nil
        lock.unlock()
      }
      return
    }
    if changed {
      if personChose(front, previous: previous) {
        lock.lock()
        agentPids.remove(front)
        personFront = front
        stolenAt = nil
        stats.choices += 1
        lock.unlock()
        // Observing it: bring its windows where the person can see them.
        let name = NSRunningApplication(processIdentifier: front)?.localizedName ?? "pid \(front)"
        handQueue.async {
          let moved = bringToPersonsScreen(front)
          writeStderr("focus-watch: the person chose \(name); \(moved) window(s) brought to their screen\n")
        }
        return
      }
      lock.lock()
      stats.steals += 1
      stolenAt = Date()
      lock.unlock()
      handBack(from: front)
    } else if let since = stuckSince, Date().timeIntervalSince(since) > 0.3 {
      // A hand-back that did not land: try again.
      handBack(from: front)
    }
  }

  /// Did the person bring `pid` forward themselves, just now?
  private func personChose(_ pid: pid_t, previous: pid_t) -> Bool {
    lock.lock()
    let cmdAt = lastCommandAt
    let click = lastClick
    let keyAt = lastKeyAt
    lock.unlock()
    let now = Date()
    // ⌘-Tab / ⌘-`: the switch lands as ⌘ is released.
    if now.timeIntervalSince(cmdAt) < 0.6 { return true }
    // A click on the Dock (its icon, or a menu of it).
    if let click, now.timeIntervalSince(click.at) < 1.2, ownerOfWindow(at: click.point) == "Dock" {
      return true
    }
    // Return in a launcher (Spotlight, Raycast…): the app in front before was
    // not a regular app.
    if now.timeIntervalSince(keyAt) < 0.6, previous != 0,
      let prev = NSRunningApplication(processIdentifier: previous),
      prev.activationPolicy != .regular
    {
      return true
    }
    return false
  }

  private func handBack(from stealer: pid_t) {
    lock.lock()
    if handingBack {
      lock.unlock()
      return
    }
    handingBack = true
    let target = personFront
    lock.unlock()
    let started = Date()
    handQueue.async { [self] in
      defer {
        lock.lock()
        handingBack = false
        lock.unlock()
      }
      guard target != 0, target != stealer,
        let app = NSRunningApplication(processIdentifier: target), !app.isTerminated
      else { return }
      // Measurement only: hold the hand-back so the key guard can be seen
      // working on its own (a hand-back that is slow, or refused).
      if let ms = ProcessInfo.processInfo.environment["PI_MAC_FOCUS_HANDBACK_DELAY_MS"].flatMap(Int.init) {
        usleep(useconds_t(max(0, min(ms, 10_000)) * 1000))
      }
      let ok = activateApp(app)
      let ms = Int(Date().timeIntervalSince(started) * 1000)
      lock.lock()
      if ok {
        stats.handedBack += 1
        stats.lastHandBackMs = ms
      }
      lock.unlock()
      let who = NSRunningApplication(processIdentifier: stealer)?.localizedName ?? "pid \(stealer)"
      writeStderr("focus-watch: \(who) took the front; handed back to \(app.localizedName ?? "?") in \(ms) ms (\(ok))\n")
    }
  }
}

/// The owner name of the topmost on-screen window at `point` (global points).
private func ownerOfWindow(at point: CGPoint) -> String? {
  let list =
    (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
      as? [[String: Any]]) ?? []
  for w in list {
    guard let b = w[kCGWindowBounds as String] as? [String: Any],
      let r = CGRect(dictionaryRepresentation: b as CFDictionary), r.contains(point)
    else { continue }
    return w[kCGWindowOwnerName as String] as? String
  }
  return nil
}
