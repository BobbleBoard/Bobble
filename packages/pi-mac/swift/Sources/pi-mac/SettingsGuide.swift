import AppKit
import ApplicationServices

/*
 * WHERE TO CLICK IN SYSTEM SETTINGS — read, never touched.
 *
 * The person asked for Bobble to point at the right place in System Settings
 * while they grant a permission (2026-11-26), and NEVER to draw on macOS's own
 * permission dialogs. So this method only READS System Settings' Accessibility
 * tree and reports frames; Bobble's overlay draws boxes over the ordinary pane
 * (the row to open, Bobble's switch, the + button) and hides the moment
 * anything modal is up: a sheet on the window, a second window, or the
 * system's own authentication dialog.
 *
 * Read by role and identifier, not by position, so it follows the real layout.
 * MEASURED on macOS 27 (System Settings 27):
 *   - the window title is the pane's name ("Full Disk Access", "Screen & System
 *     Audio Recording", "System & App Protection Override", "Privacy & Security");
 *   - the Privacy & Security list's rows are AXButtons "<Pane>_Navigator, n";
 *   - a pane's app rows have "<App>_Title" and either "<App>_Toggle" (an
 *     AXSwitch, value 0/1) or "<App>_Details" (the Override pane);
 *   - "+" is an AXButton described "Add" under the list;
 *   - the sidebar row is "com.apple.settings.privacyAndSecurity";
 *   - Privacy_AllFiles lands on the Privacy & Security list, not on the pane.
 * Nothing here needs a grant beyond Accessibility, which Bobble needs to read
 * another app at all. Without it the answer says so, and the guide stays words.
 */

private let SETTINGS_BUNDLE = "com.apple.systempreferences"

/// Processes that draw the system's own password / Touch ID prompts.
private let AUTH_OWNERS: Set<String> = [
  "SecurityAgent", "coreautha", "LocalAuthenticationRemoteService", "UserNotificationCenter",
]

func sgAttr(_ e: AXUIElement, _ a: String) -> AnyObject? {
  var v: AnyObject?
  return AXUIElementCopyAttributeValue(e, a as CFString, &v) == .success ? v : nil
}

func sgString(_ e: AXUIElement, _ a: String) -> String {
  (sgAttr(e, a) as? String) ?? ""
}

func sgRect(_ e: AXUIElement) -> CGRect? {
  var p = CGPoint.zero
  var s = CGSize.zero
  guard let pv = sgAttr(e, kAXPositionAttribute), let sv = sgAttr(e, kAXSizeAttribute) else { return nil }
  AXValueGetValue(pv as! AXValue, .cgPoint, &p)
  AXValueGetValue(sv as! AXValue, .cgSize, &s)
  return CGRect(origin: p, size: s)
}

/// An on-screen window of the system's authentication UI.
func authDialogUp() -> Bool {
  let list = (CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]]) ?? []
  for w in list {
    guard let owner = w[kCGWindowOwnerName as String] as? String, AUTH_OWNERS.contains(owner) else { continue }
    if let b = w[kCGWindowBounds as String] as? [String: Any],
      let r = CGRect(dictionaryRepresentation: b as CFDictionary), r.width > 80, r.height > 60
    {
      return true
    }
  }
  return false
}

/// One reading of System Settings: the pane on screen, what is modal over it,
/// and the live elements a guide can point at (kept so a box can follow its
/// element every display frame — GuideBoxes.swift).
struct SettingsSnapshot {
  let pid: pid_t
  let front: Bool
  let main: AXUIElement
  let blocked: Bool
  let title: String
  let windowRect: CGRect
  /// The pane's own scroll area (not the sidebar's): what is shown of it.
  let paneArea: AXUIElement?
  let targets: [(kind: String, element: AXUIElement, on: Bool?)]
}

func settingsPid() -> pid_t? {
  NSRunningApplication.runningApplications(withBundleIdentifier: SETTINGS_BUNDLE).first?
    .processIdentifier
}

/// The main window of System Settings, and whether anything modal is over it.
func settingsMainWindow(_ pid: pid_t) -> (main: AXUIElement, blocked: Bool)? {
  let root = AXUIElementCreateApplication(pid)
  let windows = (sgAttr(root, kAXWindowsAttribute) as? [AXUIElement]) ?? []
  guard
    let main = windows.first(where: { sgString($0, kAXSubroleAttribute) == "AXStandardWindow" })
      ?? windows.first
  else { return nil }
  // Anything modal over the pane: a sheet, a second window, the password prompt.
  var blocked = windows.count > 1 || authDialogUp()
  for child in (sgAttr(main, kAXChildrenAttribute) as? [AXUIElement]) ?? []
  where sgString(child, kAXRoleAttribute) == "AXSheet" {
    blocked = true
  }
  return (main, blocked)
}

func readSettings(panes: [String], app: String) -> SettingsSnapshot? {
  guard let pid = settingsPid(), let (main, blocked) = settingsMainWindow(pid) else { return nil }
  let winRect = sgRect(main) ?? .zero
  var paneArea: AXUIElement?
  var targets: [(kind: String, element: AXUIElement, on: Bool?)] = []
  func walk(_ e: AXUIElement, _ depth: Int) {
    if depth > 24 { return }
    let role = sgString(e, kAXRoleAttribute)
    let id = sgString(e, kAXIdentifierAttribute)
    if role == "AXScrollArea", let r = sgRect(e), r.minX > winRect.minX + 200 { paneArea = e }
    if role == "AXButton" {
      let label = sgString(e, kAXDescriptionAttribute).isEmpty
        ? sgString(e, kAXTitleAttribute) : sgString(e, kAXDescriptionAttribute)
      if id == "com.apple.settings.privacyAndSecurity" {
        targets.append(("sidebar", e, nil))
      } else if panes.contains(where: { id.hasPrefix("\($0)_Navigator") }) {
        targets.append(("navigator", e, nil))
      } else if id == "\(app)_Details" {
        targets.append(("details", e, nil))
      } else if label == "Add" {
        targets.append(("add", e, nil))
      } else if label == "Remove" {
        targets.append(("remove", e, nil))
      }
    } else if role == "AXTextField", sgString(e, kAXSubroleAttribute) == "AXSearchField" {
      // The sidebar's search: always on screen, the way to any pane.
      targets.append(("search", e, nil))
    } else if role == "AXCheckBox", id == "\(app)_Toggle" {
      targets.append(("toggle", e, (sgAttr(e, kAXValueAttribute) as? NSNumber)?.boolValue ?? false))
    } else if role == "AXStaticText", id == "\(app)_Title" {
      targets.append(("row", e, nil))
    }
    for c in (sgAttr(e, kAXChildrenAttribute) as? [AXUIElement]) ?? [] { walk(c, depth + 1) }
  }
  walk(main, 0)
  return SettingsSnapshot(
    pid: pid, front: frontPidNow() == pid, main: main, blocked: blocked,
    title: sgString(main, kAXTitleAttribute), windowRect: winRect, paneArea: paneArea,
    targets: targets)
}

func doSettingsGuide(_ params: [String: Any]) -> [String: Any] {
  let panes = (params["panes"] as? [String]) ?? []
  let app = (params["app"] as? String) ?? "Bobble"
  guard AXIsProcessTrusted() else { return ["ok": false, "reason": "no-accessibility"] }
  guard settingsPid() != nil else { return ["ok": true, "running": false] }
  guard let snap = readSettings(panes: panes, app: app) else {
    return ["ok": true, "running": true, "front": false, "window": false]
  }
  let visible = snap.paneArea.flatMap(sgRect).map { $0.intersection(snap.windowRect) }
    ?? snap.windowRect
  var targets: [[String: Any]] = []
  for t in snap.targets {
    guard let r = sgRect(t.element), r.width > 0, r.height > 0 else { continue }
    // Sidebar and search sit outside the pane's area; only pane rows can scroll out of it.
    let inPane = t.kind == "sidebar" || t.kind == "search" ? snap.windowRect : visible
    var d: [String: Any] = ["kind": t.kind, "frame": rectDict(r), "visible": inPane.contains(r)]
    if let on = t.on { d["on"] = on }
    targets.append(d)
  }
  return [
    "ok": true, "running": true, "front": snap.front, "window": true, "blocked": snap.blocked,
    "title": snap.title, "frame": rectDict(snap.windowRect), "onPane": panes.contains(snap.title),
    "targets": targets,
  ]
}
