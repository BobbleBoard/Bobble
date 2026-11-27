import AppKit
import ApplicationServices
import QuartzCore

/*
 * "GUIDE ME" BOXES, DRAWN NATIVELY AND MOVED EVERY DISPLAY FRAME.
 *
 * The first cut drew the boxes in a web page that Node refreshed every 320 ms
 * with a CSS transition, so a box trailed its button by up to half a second and
 * jumped when the page was rebuilt. The user: "can the box track the button in
 * realtime (~120 fps) so there's no visible lag? it currently has a lot of
 * jitter".
 *
 * Now Node only decides WHICH targets to box (the plan, every 320 ms is plenty
 * for that) and this draws them: it holds each target's live Accessibility
 * element and, on every display refresh (FrameLink), reads its frame and moves
 * the ring there in the same frame with animations off. A scroll, a window
 * drag, a resize: the box is on the button the frame it gets there.
 *
 * The rules from the first cut stand, checked on every frame:
 *   - System Settings must be the front app, or nothing is drawn;
 *   - a sheet, a second window or the password prompt hides everything (checked
 *     every 4th frame, ~30 Hz: it costs a window-list read);
 *   - a row scrolled out of the pane's visible area is not boxed;
 *   - the panel ignores the mouse: every click lands in System Settings.
 */

struct GuideBoxSpec {
  let kind: String
  let label: String
  let pad: CGFloat
}

final class GuideBoxesController {
  static let shared = GuideBoxesController()

  private var specs: [GuideBoxSpec] = []
  private var panes: [String] = []
  private var app = "Bobble"
  private var elements: [String: AXUIElement] = [:]
  private var paneArea: AXUIElement?
  private var mainWindow: AXUIElement?
  private var windowNumber = 0
  private var pid: pid_t = 0
  private var lastResolve: CFTimeInterval = 0
  private var needResolve = true
  private var frameCount = 0
  private var blocked = false
  private var link: FrameLink?
  private var log: FileHandle?
  private var started: CFTimeInterval = 0

  private lazy var panel: NSPanel = {
    let p = NSPanel(
      contentRect: unionFrame(), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered,
      defer: false)
    p.isOpaque = false
    p.backgroundColor = .clear
    p.hasShadow = false
    p.ignoresMouseEvents = true
    // Above System Settings' window; macOS's alerts and password prompts sit higher still.
    p.level = .floating
    p.collectionBehavior = [.canJoinAllSpaces, .transient, .ignoresCycle, .fullScreenAuxiliary]
    p.hidesOnDeactivate = false
    p.isReleasedWhenClosed = false
    p.animationBehavior = .none
    let v = NSView(frame: CGRect(origin: .zero, size: p.frame.size))
    v.wantsLayer = true
    v.layer = root
    p.contentView = v
    return p
  }()
  private let root = CALayer()
  private var rings: [(halo: CALayer, ring: CALayer, pill: CALayer, text: CATextLayer)] = []

  /// The union of every screen, in Cocoa coordinates.
  private func unionFrame() -> CGRect {
    NSScreen.screens.reduce(CGRect.null) { $0.union($1.frame) }
  }

  /// Top-left of the panel in Accessibility (top-left, global) coordinates.
  private var origin: CGPoint {
    let primaryH = NSScreen.screens.first?.frame.height ?? 0
    let f = panel.frame
    return CGPoint(x: f.minX, y: primaryH - f.maxY)
  }

  private var dark: Bool {
    NSApp.effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
  }

  func set(boxes: [GuideBoxSpec], panes: [String], app: String) {
    if boxes.isEmpty {
      stop()
      return
    }
    self.specs = boxes
    self.panes = panes
    self.app = app
    needResolve = true
    resolve(force: true)
    buildLayers()
    panel.setFrame(unionFrame(), display: false)
    root.frame = CGRect(origin: .zero, size: panel.frame.size)
    if link == nil {
      link = FrameLink { [weak self] t in self?.frame(t) }
      if let path = ProcessInfo.processInfo.environment["PI_MAC_GUIDE_LOG"] {
        FileManager.default.createFile(atPath: path, contents: nil)
        log = FileHandle(forWritingAtPath: path)
      }
      started = CACurrentMediaTime()
    }
    panel.orderFrontRegardless()
    if let v = panel.contentView { link?.start(on: v) }
  }

  func stop() {
    link?.stop()
    link = nil
    try? log?.close()
    log = nil
    specs = []
    elements = [:]
    for r in rings { [r.halo, r.ring, r.pill].forEach { $0.removeFromSuperlayer() } }
    rings = []
    panel.orderOut(nil)
  }

  private func resolve(force: Bool = false) {
    let now = CACurrentMediaTime()
    if !force && now - lastResolve < 0.25 { return }
    lastResolve = now
    needResolve = false
    guard let snap = readSettings(panes: panes, app: app) else {
      elements = [:]
      pid = settingsPid() ?? 0
      return
    }
    pid = snap.pid
    paneArea = snap.paneArea
    mainWindow = snap.main
    // The same window in the window server's list, by owner and frame.
    windowNumber = 0
    let list = (CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]]) ?? []
    var best = CGFloat.greatestFiniteMagnitude
    for w in list where (w[kCGWindowOwnerPID as String] as? pid_t) == pid && (w[kCGWindowLayer as String] as? Int) == 0 {
      guard let b = w[kCGWindowBounds as String] as? [String: Any],
        let r = CGRect(dictionaryRepresentation: b as CFDictionary), let n = w[kCGWindowNumber as String] as? Int
      else { continue }
      let d = abs(r.minX - snap.windowRect.minX) + abs(r.minY - snap.windowRect.minY)
      if d < best { best = d; windowNumber = n }
    }
    var map: [String: AXUIElement] = [:]
    for t in snap.targets where map[t.kind] == nil { map[t.kind] = t.element }
    elements = map
  }

  private func buildLayers() {
    for r in rings { [r.halo, r.ring, r.pill].forEach { $0.removeFromSuperlayer() } }
    rings = []
    let accent = dark
      ? NSColor(srgbRed: 0.561, green: 0.604, blue: 1.0, alpha: 1)
      : NSColor(srgbRed: 0.255, green: 0.322, blue: 0.961, alpha: 1)
    let scale = panel.backingScaleFactor > 0 ? panel.backingScaleFactor : 2
    for spec in specs {
      let halo = CALayer()
      halo.borderColor = accent.withAlphaComponent(0.28).cgColor
      halo.borderWidth = 5
      halo.cornerRadius = 13
      let breathe = CABasicAnimation(keyPath: "opacity")
      breathe.fromValue = 0.35
      breathe.toValue = 1
      breathe.duration = 0.8
      breathe.autoreverses = true
      breathe.repeatCount = .infinity
      breathe.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
      halo.add(breathe, forKey: "breathe")
      let ring = CALayer()
      ring.borderColor = accent.cgColor
      ring.borderWidth = 2
      ring.cornerRadius = 9
      let pill = CALayer()
      pill.backgroundColor = (dark ? NSColor(white: 0.93, alpha: 1) : NSColor(white: 0.11, alpha: 1)).cgColor
      pill.cornerRadius = 12
      pill.shadowColor = NSColor.black.cgColor
      pill.shadowOpacity = 0.22
      pill.shadowRadius = 7
      pill.shadowOffset = CGSize(width: 0, height: -3)
      let text = CATextLayer()
      let font = NSFont.systemFont(ofSize: 12.5, weight: .semibold)
      text.font = font
      text.fontSize = 12.5
      text.string = spec.label
      text.foregroundColor = (dark ? NSColor(white: 0.11, alpha: 1) : NSColor.white).cgColor
      text.alignmentMode = .center
      text.contentsScale = scale
      let size = (spec.label as NSString).size(withAttributes: [.font: font])
      pill.bounds = CGRect(x: 0, y: 0, width: ceil(size.width) + 20, height: 24)
      text.frame = CGRect(x: 10, y: (24 - ceil(size.height)) / 2, width: ceil(size.width), height: ceil(size.height))
      pill.addSublayer(text)
      for l in [halo, ring, pill] {
        l.actions = ["position": NSNull(), "bounds": NSNull(), "frame": NSNull(), "hidden": NSNull()]
        root.addSublayer(l)
      }
      rings.append((halo, ring, pill, text))
    }
  }

  private func hideAll() {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    for r in rings {
      r.halo.isHidden = true
      r.ring.isHidden = true
      r.pill.isHidden = true
    }
    CATransaction.commit()
  }

  /// One display frame: read every target where it is now, and put its box there.
  private func frame(_ t: CFTimeInterval) {
    frameCount += 1
    if pid == 0 || frontPidNow() != pid {
      hideAll()
      if frameCount % 30 == 0 { resolve() }
      return
    }
    if frameCount % 4 == 0 { blocked = settingsMainWindow(pid)?.blocked ?? true }
    if blocked {
      hideAll()
      return
    }
    if needResolve { resolve() }
    let o = origin
    /* WHERE THE WINDOW IS, FROM THE WINDOW SERVER. Accessibility frames come
       from System Settings itself and trail a drag of its window; the window
       server has the window where it is drawn this frame. So an element's
       place INSIDE the window comes from Accessibility (it changes on a
       scroll), and the window's place from the window server: the box rides a
       drag the way the window does. */
    var shift = CGPoint.zero
    if let w = mainWindow, let ax = sgRect(w), let ws = windowServerFrame(windowNumber) {
      shift = CGPoint(x: ws.minX - ax.minX, y: ws.minY - ax.minY)
    }
    let area = paneArea.flatMap(sgRect)?.offsetBy(dx: shift.x, dy: shift.y)
    let W = panel.frame.width
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    for (i, spec) in specs.enumerated() where i < rings.count {
      let r = rings[i]
      guard let el = elements[spec.kind], let raw = sgRect(el), raw.width > 0, raw.height > 0 else {
        needResolve = true
        r.halo.isHidden = true
        r.ring.isHidden = true
        r.pill.isHidden = true
        continue
      }
      let f = raw.offsetBy(dx: shift.x, dy: shift.y)
      let inPane = spec.kind != "sidebar" && spec.kind != "search"
      let shown = !inPane || area.map { $0.insetBy(dx: -2, dy: -2).contains(f) } ?? true
      r.halo.isHidden = !shown
      r.ring.isHidden = !shown
      r.pill.isHidden = !shown
      if !shown { continue }
      /* Accessibility frames are top-left, global; the layers are the panel's
         own bottom-left space. MEASURED: relying on isGeometryFlipped put the
         box ~130 pt below its row, because AppKit resets the flag on a
         layer-backed view, so the flip is done here, explicitly. */
      let H = root.bounds.height
      let top = CGRect(x: f.minX - o.x, y: f.minY - o.y, width: f.width, height: f.height)
        .insetBy(dx: -spec.pad, dy: -spec.pad)
      let box = CGRect(x: top.minX, y: H - top.maxY, width: top.width, height: top.height)
      r.ring.frame = box
      r.halo.frame = box.insetBy(dx: -4, dy: -4)
      let pw = r.pill.bounds.width
      var px = box.maxX + 10
      var py = box.midY - 12
      if px + pw > W - 8 { px = box.minX - pw - 10 }
      if px < 8 {
        px = max(8, box.minX)
        py = box.minY - 8 - 24
      }
      r.pill.frame = CGRect(x: px, y: py, width: pw, height: 24)
      if let log = log {
        // Logged back in top-left global space, to compare with the element's frame.
        let line = String(
          format: "%.4f %@ %.1f %.1f %.1f %.1f\n", t, spec.kind, f.minX, f.minY, box.minX + o.x,
          (H - box.maxY) + o.y)
        log.write(line.data(using: .utf8)!)
      }
    }
    CATransaction.commit()
  }
}

/// The overlay command: `guideBoxes {boxes: [{kind, label, pad}], panes, app}`; no boxes stops it.
func handleGuideBoxes(_ params: [String: Any]) -> [String: Any] {
  let boxes = ((params["boxes"] as? [[String: Any]]) ?? []).compactMap { b -> GuideBoxSpec? in
    guard let kind = b["kind"] as? String else { return nil }
    return GuideBoxSpec(
      kind: kind, label: (b["label"] as? String) ?? "",
      pad: CGFloat((b["pad"] as? NSNumber)?.doubleValue ?? 4))
  }
  guard AXIsProcessTrusted() || boxes.isEmpty else { return ["ok": false, "reason": "no-accessibility"] }
  GuideBoxesController.shared.set(
    boxes: boxes, panes: (params["panes"] as? [String]) ?? [], app: (params["app"] as? String) ?? "Bobble")
  return ["ok": true]
}
