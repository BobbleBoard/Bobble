import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

// ── the agent display ────────────────────────────────────────────────────────
//
// TOTAL BACKGROUND FOR AN APP WE OPEN.
//
// The user, watching a run: Blender "opened in a small window directly in
// front, not in the background … total background control is a priority".
// `open -g` keeps an app from taking the FOCUS, but its new window is still
// ordered above every other window on the person's screen — and nothing
// outside that app may reorder another app's windows below its own.
//
// So an app Bobble opens never gets a window on the person's screen at all.
// Its windows are CREATED on a display of Bobble's own: the app is bound to
// that display's Space while it starts. The display is a virtual one macOS
// treats as real, so the app draws, ScreenCaptureKit sees it and pid-targeted
// input reaches it.
// The app is also launched HIDDEN, so one that activates itself on startup
// (Godot does, MEASURED) cannot take the person's focus. It is unhidden through
// Accessibility, which (MEASURED) does not activate the app. The person's
// windows, focus and pointer never change.
//
// The display touches the built-in one only at a CORNER (macOS remembers the
// arrangement per display), so the person's pointer cannot wander onto it.
// It lives as long as this helper (`--serve`); when Bobble quits, macOS moves
// its windows back to the person's screen, where they can pick the work up.
//
// CGVirtualDisplay is not public API; it is what display utilities (DeskPad,
// BetterDisplay) are built on and has been stable since macOS 11. It is reached
// by name at run time, so a macOS without it degrades to the old behaviour
// (open in the background on the person's screen) instead of failing to load.

/// Its own queue: the serve loop blocks the main thread in readLine between
/// requests, and the display must not depend on that thread being free.
private let agentDisplayQueue = DispatchQueue(label: "pi-mac.agent-display")
private var agentDisplayObject: NSObject?
private var agentDisplayID: CGDirectDisplayID = 0

private func makeObject(_ className: String) -> NSObject? {
  (NSClassFromString(className) as? NSObject.Type)?.init()
}

/// The agent display's bounds in global points, creating it on first use.
/// nil when this macOS offers no virtual displays.
func agentDisplayBounds() -> CGRect? {
  if agentDisplayObject != nil, agentDisplayID != 0 {
    let b = CGDisplayBounds(agentDisplayID)
    if b.width > 0 { return b }
  }
  guard let desc = makeObject("CGVirtualDisplayDescriptor"),
    let vdClass = NSClassFromString("CGVirtualDisplay") as? NSObject.Type,
    let modeClass = NSClassFromString("CGVirtualDisplayMode") as? NSObject.Type,
    let settings = makeObject("CGVirtualDisplaySettings")
  else { return nil }
  // The person's own screen size: an app opened here lays itself out exactly
  // as it would there, and a window moved back later fits.
  let main = CGDisplayBounds(CGMainDisplayID())
  let pointsW = max(1280, Int(main.width))
  let pointsH = max(800, Int(main.height))
  desc.setValue("Bobble Agent Display", forKey: "name")
  desc.setValue(pointsW * 2, forKey: "maxPixelsWide")
  desc.setValue(pointsH * 2, forKey: "maxPixelsHigh")
  desc.setValue(NSValue(size: NSSize(width: 340, height: 220)), forKey: "sizeInMillimeters")
  desc.setValue(0xB0B1, forKey: "productID")
  desc.setValue(0xB0B0, forKey: "vendorID")
  desc.setValue(1, forKey: "serialNum")
  _ = desc.perform(NSSelectorFromString("setDispatchQueue:"), with: agentDisplayQueue)

  guard
    let allocated = vdClass.perform(NSSelectorFromString("alloc"))?.takeUnretainedValue(),
    let display = allocated.perform(NSSelectorFromString("initWithDescriptor:"), with: desc)?
      .takeUnretainedValue() as? NSObject
  else { return nil }

  typealias InitMode = @convention(c) (AnyObject, Selector, UInt32, UInt32, Double) -> AnyObject
  let modeSel = NSSelectorFromString("initWithWidth:height:refreshRate:")
  guard let modeAlloc = modeClass.perform(NSSelectorFromString("alloc"))?.takeUnretainedValue()
      as? NSObject,
    modeAlloc.responds(to: modeSel)
  else { return nil }
  let mode = unsafeBitCast(modeAlloc.method(for: modeSel), to: InitMode.self)(
    modeAlloc, modeSel, UInt32(pointsW * 2), UInt32(pointsH * 2), 60)
  settings.setValue(1, forKey: "hiDPI")
  settings.setValue([mode], forKey: "modes")

  typealias Apply = @convention(c) (AnyObject, Selector, AnyObject) -> Bool
  let applySel = NSSelectorFromString("applySettings:")
  guard display.responds(to: applySel),
    unsafeBitCast(display.method(for: applySel), to: Apply.self)(display, applySel, settings)
  else { return nil }
  let id = (display.value(forKey: "displayID") as? NSNumber)?.uint32Value ?? 0
  guard id != 0 else { return nil }
  agentDisplayObject = display
  agentDisplayID = id
  // Let the window server bring it up before anything is placed on it.
  RunLoop.current.run(until: Date().addingTimeInterval(0.6))

  // Corner-to-corner with the main display: no shared edge for the pointer.
  var cfg: CGDisplayConfigRef?
  if CGBeginDisplayConfiguration(&cfg) == .success {
    CGConfigureDisplayOrigin(cfg, id, Int32(main.maxX), Int32(main.maxY))
    _ = CGCompleteDisplayConfiguration(cfg, .forSession)
  }
  RunLoop.current.run(until: Date().addingTimeInterval(0.3))
  // A helper killed while an app was bound cannot have restored the Dock's
  // bindings; the display it bound to is this one again, so do it now.
  _ = setAppBindings(dockAppBindings())
  let b = CGDisplayBounds(id)
  writeStderr("agent display \(id) at \(b)\n")
  return b.width > 0 ? b : nil
}

// ── creating windows ON the agent display ────────────────────────────────────
//
// THE ROOT FIX FOR THE FLASH. Moving a window after it appears can never be
// zero: the window server composites it on the person's screen first.
// MEASURED: Blender, which unhides itself at startup, spent ~73 ms there under
// a hidden launch plus a 5 ms catch-and-move watch.
//
// The window server places a new window wherever the app is BOUND to a Space.
// That is the mechanism behind the Dock's "Options → Assign To → Desktop on
// Display N". While the app starts, it is bound to the agent display's Space,
// so every window it creates is created there.
// MEASURED: 0 samples on the person's screen (≈1 ms polling of the on-screen
// window list) for Blender, TextEdit (with its Open panel), Godot and
// Calculator. That held even with no hidden launch and no watcher.
//
// The binding table is session-wide, and the Dock owns it. We set the Dock's own
// table (read from its `com.apple.spaces` defaults) plus this one app, and put
// the Dock's table back afterwards, on a signal, and the next time a helper
// creates the display. This matters because macOS keeps the agent display's
// Space across helper runs. A binding a killed helper left behind would
// otherwise send the person's own copy of that app to a display they cannot see.
//
// Needs "Displays have separate Spaces" (the default). Without it there is no
// Space of the agent display's own to bind to, the call is skipped, and the
// catch-and-move watch below is the fallback.

private let sky = dlopen("/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight", RTLD_NOW)
private typealias SLSMainConnectionID = @convention(c) () -> Int32
private typealias SLSCopyManagedDisplaySpaces = @convention(c) (Int32) -> Unmanaged<CFArray>?
private typealias SLSSetAppBindings = @convention(c) (Int32, CFDictionary) -> Int32

private func skyFn<T>(_ name: String, _: T.Type) -> T? {
  guard let sky, let p = dlsym(sky, name) else { return nil }
  return unsafeBitCast(p, to: T.self)
}

/// The Dock's own app → Space bindings, as it saved them.
private func dockAppBindings() -> [String: Any] {
  UserDefaults(suiteName: "com.apple.spaces")?.dictionary(forKey: "app-bindings") ?? [:]
}

private func setAppBindings(_ table: [String: Any]) -> Bool {
  guard let cid = skyFn("SLSMainConnectionID", SLSMainConnectionID.self)?(),
    let set = skyFn("SLSSessionSetCurrentSessionWorkspaceApplicationBindings", SLSSetAppBindings.self)
  else { return false }
  return set(cid, table as CFDictionary) == 0
}

/// The UUID of the Space the agent display currently shows.
private func agentDisplaySpaceUUID() -> String? {
  guard agentDisplayID != 0,
    let cid = skyFn("SLSMainConnectionID", SLSMainConnectionID.self)?(),
    let copy = skyFn("SLSCopyManagedDisplaySpaces", SLSCopyManagedDisplaySpaces.self),
    let displays = copy(cid)?.takeRetainedValue() as? [[String: Any]],
    let uuidRef = CGDisplayCreateUUIDFromDisplayID(agentDisplayID)?.takeRetainedValue(),
    let displayUUID = CFUUIDCreateString(nil, uuidRef) as String?
  else { return nil }
  let mine = displays.first { ($0["Display Identifier"] as? String) == displayUUID }
  return (mine?["Current Space"] as? [String: Any])?["uuid"] as? String
}

/// Set while one of our bindings is in force, so a signal can undo it.
private var bindingOutstanding = false
private var restoreSignalSources: [DispatchSourceSignal] = []

private func restoreDockBindings() {
  _ = setAppBindings(dockAppBindings())
  bindingOutstanding = false
}

private func installRestoreOnSignals() {
  guard restoreSignalSources.isEmpty else { return }
  for sig in [SIGTERM, SIGINT, SIGHUP] {
    signal(sig, SIG_IGN)
    let src = DispatchSource.makeSignalSource(signal: sig, queue: .global(qos: .userInitiated))
    src.setEventHandler {
      if bindingOutstanding { restoreDockBindings() }
      exit(0)
    }
    src.resume()
    restoreSignalSources.append(src)
  }
}

/// Bind `bundleId` to the agent display's Space. Returns whether it took.
private func bindToAgentDisplay(_ bundleId: String) -> Bool {
  guard let space = agentDisplaySpaceUUID() else { return false }
  installRestoreOnSignals()
  var table = dockAppBindings()
  table[bundleId.lowercased()] = space
  bindingOutstanding = true
  if setAppBindings(table) { return true }
  restoreDockBindings()
  return false
}

/// Is this rect (global points) on the agent display?
func onAgentDisplay(_ r: CGRect) -> Bool {
  guard agentDisplayID != 0 else { return false }
  return CGDisplayBounds(agentDisplayID).intersects(r)
}

private func axWindows(_ pid: pid_t) -> [AXUIElement] {
  var v: CFTypeRef?
  AXUIElementCopyAttributeValue(
    AXUIElementCreateApplication(pid), kAXWindowsAttribute as CFString, &v)
  return (v as? [AXUIElement]) ?? []
}

private func axFrame(_ w: AXUIElement) -> CGRect? {
  guard let p = axPoint(w, kAXPositionAttribute), let s = axSize(w, kAXSizeAttribute) else {
    return nil
  }
  return CGRect(origin: p, size: s)
}

private func setAxPosition(_ w: AXUIElement, _ p: CGPoint) -> Bool {
  var pt = p
  guard let v = AXValueCreate(.cgPoint, &pt) else { return false }
  return AXUIElementSetAttributeValue(w, kAXPositionAttribute as CFString, v) == .success
}

private func setHidden(_ pid: pid_t, _ hidden: Bool) -> Bool {
  AXUIElementSetAttributeValue(
    AXUIElementCreateApplication(pid), kAXHiddenAttribute as CFString,
    (hidden ? kCFBooleanTrue : kCFBooleanFalse)!) == .success
}

/// Move every window of `pid` into `area`, keeping each one's offset from the
/// app's top-left so a window and its palettes stay arranged.
@discardableResult
private func moveWindows(_ pid: pid_t, into area: CGRect) -> Int {
  let wins = axWindows(pid)
  let frames = wins.compactMap(axFrame)
  guard let first = frames.first else { return 0 }
  let union = frames.dropFirst().reduce(first) { $0.union($1) }
  var moved = 0
  for (w, f) in zip(wins, frames) {
    let target = CGPoint(
      x: area.minX + 40 + (f.minX - union.minX),
      y: area.minY + 40 + (f.minY - union.minY))
    if setAxPosition(w, target) { moved += 1 }
  }
  return moved
}

/// Move each of `pid`'s windows that is not on the agent display there, at
/// the same offset it had from the main display's corner (clamped inside), so
/// an app's own layout survives. Returns how many moved.
private func strayWindowsToAgentDisplay(_ pid: pid_t, _ area: CGRect) -> Int {
  let main = CGDisplayBounds(CGMainDisplayID())
  var moved = 0
  for w in axWindows(pid) {
    guard let f = axFrame(w), !area.intersects(f) else { continue }
    let x = min(max(area.minX + (f.minX - main.minX), area.minX), max(area.minX, area.maxX - f.width))
    let y = min(max(area.minY + (f.minY - main.minY), area.minY), max(area.minY, area.maxY - f.height))
    if setAxPosition(w, CGPoint(x: x, y: y)) { moved += 1 }
  }
  return moved
}

/// `launchHidden` method: open an app that is NOT running without a window
/// ever reaching the person's screen. `{ ok, app, pid, agentDisplay }`.
func doLaunchHidden(_ params: [String: Any]) -> [String: Any] {
  guard let name = params["app"] as? String, !name.isEmpty else {
    return ["ok": false, "error": "launchHidden needs an app name"]
  }
  guard
    let url = (name.hasPrefix("/") && name.hasSuffix(".app")
      ? URL(fileURLWithPath: name) : nil)
      ?? NSWorkspace.shared.urlForApplication(withBundleIdentifier: name)
      ?? appURL(named: name)
  else {
    // In words, with what it might have meant: never `open`'s own error.
    let loose = appsNamedLoosely(name)
    let close = (loose.sure + loose.maybe).map { $0.deletingPathExtension().lastPathComponent }
    let hint = close.isEmpty
      ? "Check the name in /Applications, or say which app it is."
      : "Did you mean \(close.map { "\"\($0)\"" }.joined(separator: " or "))?"
    return ["ok": false, "notFound": true, "error": "No app named \"\(name)\" on this Mac. \(hint)"]
  }
  // An app that is ALREADY RUNNING is the person's: its windows stay where
  // they put them (hiding it would hide their work). The caller opens it the
  // ordinary background way instead.
  if let bid = Bundle(url: url)?.bundleIdentifier,
    !NSRunningApplication.runningApplications(withBundleIdentifier: bid).isEmpty
  {
    return ["ok": false, "running": true, "error": "\(name) is already open"]
  }
  guard let area = agentDisplayBounds() else {
    return ["ok": false, "unsupported": true, "error": "no agent display on this macOS"]
  }
  let bundleId = Bundle(url: url)?.bundleIdentifier
  // Created there, not moved there: see "creating windows ON the agent
  // display". Held for the whole startup watch below (splash screens, palettes
  // and the main window arrive at different times), then the Dock's table
  // goes back.
  let bound = bundleId.map(bindToAgentDisplay) ?? false
  defer { if bound { restoreDockBindings() } }
  let done = DispatchSemaphore(value: 0)
  var launched: NSRunningApplication?
  var failure: String?
  let cfg = NSWorkspace.OpenConfiguration()
  cfg.activates = false
  cfg.hides = true
  cfg.addsToRecentItems = false
  NSWorkspace.shared.openApplication(at: url, configuration: cfg) { app, err in
    launched = app
    failure = err?.localizedDescription
    done.signal()
  }
  // The completion is delivered on a background queue; keep the run loop
  // turning meanwhile so nothing that needs the main thread stalls.
  //
  // …and do not wait for it to START WATCHING. The completion arrives after the
  // app is already up, and an app that shows a window on its own (Blender)
  // had done so by then: ~50 ms on the person's screen, MEASURED. The process
  // is found by bundle id as soon as it exists and the watch below starts then.
  let deadline = Date().addingTimeInterval(15)
  while launched == nil, Date() < deadline {
    if done.wait(timeout: .now()) == .success { break }
    if let bid = bundleId,
      let early = NSRunningApplication.runningApplications(withBundleIdentifier: bid).first
    {
      launched = early
      break
    }
    RunLoop.current.run(until: Date().addingTimeInterval(0.005))
  }
  guard let app = launched else {
    return ["ok": false, "error": failure ?? "the app did not start"]
  }
  let pid = app.processIdentifier
  // From now on the app cannot keep the person's keyboard: FocusWatch.swift.
  FocusWatch.shared.watch(pid)
  /*
   * CATCH EVERY WINDOW THE MOMENT IT EXISTS — the FALLBACK.
   *
   * With the binding in force every window is created on the agent display
   * and this loop only unhides the app. It is what remains when the binding
   * could not be made (Spaces span displays, or a macOS without the call),
   * and it can only shorten the time a window is visible, never make it zero.
   *
   * A hidden launch is a request, like `open -g`: MEASURED, Blender shows its
   * main window itself on startup, and a 0.4 s settle before moving it left it
   * on the person's screen for that long. So the window list is polled every
   * 15 ms and any window not yet on the agent display is moved the instant it
   * appears — for the whole startup, since splash screens, palettes and the
   * main window arrive at different times.
   */
  var moved = 0
  let start = Date()
  var firstWindowAt: Date?
  var unhid = false
  while Date().timeIntervalSince(start) < 12 {
    // An app that unhides ITSELF on startup (Blender does, MEASURED: its main
    // window sat on the person's screen for ~0.4 s before Accessibility could
    // see it) is hidden again at once — NSRunningApplication.hide needs no
    // Accessibility, so it works before the app's AX tree is up.
    if !unhid, !app.isHidden { _ = app.hide() }
    moved += strayWindowsToAgentDisplay(pid, area)
    if !axWindows(pid).isEmpty {
      if firstWindowAt == nil { firstWindowAt = Date() }
      // Unhide once the first window is safely there; keep watching after.
      let allThere = axWindows(pid).compactMap(axFrame).allSatisfy { area.intersects($0) }
      if !unhid, allThere, Date().timeIntervalSince(firstWindowAt!) > 0.1 {
        _ = setHidden(pid, false)
        unhid = true
      }
      if Date().timeIntervalSince(firstWindowAt!) > 2.5 { break }
    }
    RunLoop.current.run(until: Date().addingTimeInterval(0.005))
  }
  if !unhid { _ = setHidden(pid, false) }
  moved += strayWindowsToAgentDisplay(pid, area)
  return [
    "ok": true, "app": app.localizedName ?? name, "pid": Int(pid), "moved": moved, "bound": bound,
    "agentDisplay": rectDict(area),
  ]
}

/// Bring an app's windows from the agent display to the person's screen —
/// for the person's own "Open" (it activates next) and nothing else.
/// Returns how many windows moved, or -1 when there is no agent display.
@discardableResult
func bringToPersonsScreen(_ pid: pid_t) -> Int {
  // The person is taking it: from here on it may hold the front.
  FocusWatch.shared.release(pid)
  guard agentDisplayID != 0 else { return -1 }
  // The menu-bar screen, never NSScreen.main: that is the screen of the key
  // window, which is the agent display while the app working there is in
  // front. MEASURED: with NSScreen.main the window "moved" onto the display
  // it was already on, and the person saw nothing.
  let menuBarScreen = NSScreen.screens.first(where: {
    ($0.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value
      == CGMainDisplayID()
  }) ?? NSScreen.screens.first
  let visible = menuBarScreen.map { flipToCocoa($0.visibleFrame) } ?? CGDisplayBounds(
    CGMainDisplayID())
  if axWindows(pid).compactMap(axFrame).contains(where: { onAgentDisplay($0) }) {
    return moveWindows(pid, into: visible)
  }
  return 0
}

private func appURL(named name: String) -> URL? {
  let fm = FileManager.default
  let dirs = [
    "/Applications", "/System/Applications", "/Applications/Utilities",
    "/System/Applications/Utilities", (NSHomeDirectory() as NSString).appendingPathComponent("Applications"),
  ]
  let wanted = name.hasSuffix(".app") ? name : "\(name).app"
  for d in dirs {
    let p = (d as NSString).appendingPathComponent(wanted)
    if fm.fileExists(atPath: p) { return URL(fileURLWithPath: p) }
  }
  // Case-insensitive pass, then LaunchServices' own answer for a display name.
  for d in dirs {
    if let items = try? fm.contentsOfDirectory(atPath: d),
      let hit = items.first(where: { $0.lowercased() == wanted.lowercased() })
    {
      return URL(fileURLWithPath: (d as NSString).appendingPathComponent(hit))
    }
  }
  if let path = NSWorkspace.shared.fullPath(forApplication: name) {
    return URL(fileURLWithPath: path)
  }
  // A name with words more or fewer than the app's own: see appsNamedLoosely.
  let loose = appsNamedLoosely(name).sure
  return loose.count == 1 ? loose[0] : nil
}

/// The apps a name means when it is not the app's exact name, matched by
/// whole words. MEASURED 2026-11-26: a 4B asked for "Godot Engine", the
/// exact-name lookup missed, and the launch fell through to `open -a`, which
/// failed with a raw error.
///
/// `sure` are safe to open: the app's whole name plus words ("Godot Engine",
/// "Blender 4.2"), or two words or more of it ("Visual Studio" is Visual Studio
/// Code). `maybe` are only named back: ONE word of a longer name opened the
/// wrong app in a test ("Visual" opened Visual Studio Code - Insiders, "Studio"
/// opened Unsloth Studio).
func appsNamedLoosely(_ name: String) -> (sure: [URL], maybe: [URL]) {
  let fm = FileManager.default
  let asked = name.lowercased().replacingOccurrences(of: ".app", with: "")
    .trimmingCharacters(in: .whitespaces)
  guard asked.count >= 3 else { return ([], []) }
  let dirs = [
    "/Applications", "/System/Applications", "/Applications/Utilities",
    "/System/Applications/Utilities", (NSHomeDirectory() as NSString).appendingPathComponent("Applications"),
  ]
  var sure: [URL] = []
  var maybe: [URL] = []
  var seen = Set<String>()
  for d in dirs {
    for item in (try? fm.contentsOfDirectory(atPath: d)) ?? [] where item.hasSuffix(".app") {
      let app = String(item.dropLast(4)).lowercased()
      guard app.count >= 3, !seen.contains(app) else { continue }
      let url = URL(fileURLWithPath: (d as NSString).appendingPathComponent(item))
      let part = app.hasPrefix(asked + " ") || app.hasSuffix(" " + asked)
        || app.contains(" " + asked + " ")
      if asked.hasPrefix(app + " ") || (part && asked.contains(" ")) {
        seen.insert(app)
        sure.append(url)
      } else if part {
        seen.insert(app)
        maybe.append(url)
      }
    }
  }
  return (sure, maybe)
}
