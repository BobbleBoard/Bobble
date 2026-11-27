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

private func sgAttr(_ e: AXUIElement, _ a: String) -> AnyObject? {
  var v: AnyObject?
  return AXUIElementCopyAttributeValue(e, a as CFString, &v) == .success ? v : nil
}

private func sgString(_ e: AXUIElement, _ a: String) -> String {
  (sgAttr(e, a) as? String) ?? ""
}

private func sgRect(_ e: AXUIElement) -> CGRect? {
  var p = CGPoint.zero
  var s = CGSize.zero
  guard let pv = sgAttr(e, kAXPositionAttribute), let sv = sgAttr(e, kAXSizeAttribute) else { return nil }
  AXValueGetValue(pv as! AXValue, .cgPoint, &p)
  AXValueGetValue(sv as! AXValue, .cgSize, &s)
  return CGRect(origin: p, size: s)
}

/// An on-screen window of the system's authentication UI.
private func authDialogUp() -> Bool {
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

func doSettingsGuide(_ params: [String: Any]) -> [String: Any] {
  let panes = (params["panes"] as? [String]) ?? []
  let app = (params["app"] as? String) ?? "Bobble"
  guard AXIsProcessTrusted() else { return ["ok": false, "reason": "no-accessibility"] }
  guard let settings = NSRunningApplication.runningApplications(withBundleIdentifier: SETTINGS_BUNDLE).first
  else { return ["ok": true, "running": false] }
  let front = frontPidNow() == settings.processIdentifier
  let root = AXUIElementCreateApplication(settings.processIdentifier)
  let windows = (sgAttr(root, kAXWindowsAttribute) as? [AXUIElement]) ?? []
  guard
    let main = windows.first(where: { sgString($0, kAXSubroleAttribute) == "AXStandardWindow" })
      ?? windows.first
  else { return ["ok": true, "running": true, "front": front, "window": false] }

  // Anything modal over the pane: a sheet, a second window, the password prompt.
  var blocked = windows.count > 1 || authDialogUp()
  for child in (sgAttr(main, kAXChildrenAttribute) as? [AXUIElement]) ?? []
  where sgString(child, kAXRoleAttribute) == "AXSheet" {
    blocked = true
  }

  let title = sgString(main, kAXTitleAttribute)
  let winRect = sgRect(main) ?? .zero
  var targets: [[String: Any]] = []

  // The pane's visible area: rows scrolled out of it are not pointed at.
  var visible = winRect
  func note(_ kind: String, _ e: AXUIElement, _ extra: [String: Any] = [:]) {
    guard let r = sgRect(e), r.width > 0, r.height > 0 else { return }
    var t: [String: Any] = ["kind": kind, "frame": rectDict(r), "visible": visible.contains(r)]
    for (k, v) in extra { t[k] = v }
    targets.append(t)
  }

  func walk(_ e: AXUIElement, _ depth: Int) {
    if depth > 24 { return }
    let role = sgString(e, kAXRoleAttribute)
    let id = sgString(e, kAXIdentifierAttribute)
    if role == "AXScrollArea", let r = sgRect(e), r.minX > winRect.minX + 200 {
      // The pane's own scroll area (not the sidebar): what is shown of it.
      visible = r.intersection(winRect)
    }
    if role == "AXButton" {
      let label = sgString(e, kAXDescriptionAttribute).isEmpty
        ? sgString(e, kAXTitleAttribute) : sgString(e, kAXDescriptionAttribute)
      if id == "com.apple.settings.privacyAndSecurity" {
        note("sidebar", e)
      } else if panes.contains(where: { id.hasPrefix("\($0)_Navigator") }) {
        note("navigator", e)
      } else if id == "\(app)_Details" {
        note("details", e)
      } else if label == "Add" {
        note("add", e)
      } else if label == "Remove" {
        note("remove", e)
      }
    } else if role == "AXTextField", sgString(e, kAXSubroleAttribute) == "AXSearchField" {
      // The sidebar's search: always on screen, the way to any pane.
      note("search", e)
    } else if role == "AXCheckBox", id == "\(app)_Toggle" {
      note("toggle", e, ["on": (sgAttr(e, kAXValueAttribute) as? NSNumber)?.boolValue ?? false])
    } else if role == "AXStaticText", id == "\(app)_Title" {
      note("row", e)
    }
    for c in (sgAttr(e, kAXChildrenAttribute) as? [AXUIElement]) ?? [] { walk(c, depth + 1) }
  }
  walk(main, 0)

  return [
    "ok": true, "running": true, "front": front, "window": true, "blocked": blocked,
    "title": title, "frame": rectDict(winRect), "onPane": panes.contains(title),
    "targets": targets,
  ]
}
