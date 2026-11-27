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
  private var rings: [GuideBoxLayers] = []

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
    for r in rings { r.remove() }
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
    for r in rings { r.remove() }
    rings = []
    let scale = panel.backingScaleFactor > 0 ? panel.backingScaleFactor : 2
    for spec in specs {
      let l = GuideBoxLayers(label: spec.label, dark: dark, scale: scale)
      l.add(to: root)
      rings.append(l)
    }
  }

  private func hideAll() {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    for r in rings { r.setHidden(true) }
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
        r.setHidden(true)
        continue
      }
      let f = raw.offsetBy(dx: shift.x, dy: shift.y)
      let inPane = spec.kind != "sidebar" && spec.kind != "search"
      let shown = !inPane || area.map { $0.insetBy(dx: -2, dy: -2).contains(f) } ?? true
      r.setHidden(!shown)
      if !shown { continue }
      /* Accessibility frames are top-left, global; the layers are the panel's
         own bottom-left space. MEASURED: relying on isGeometryFlipped put the
         box ~130 pt below its row, because AppKit resets the flag on a
         layer-backed view, so the flip is done here, explicitly. */
      let H = root.bounds.height
      let top = CGRect(x: f.minX - o.x, y: f.minY - o.y, width: f.width, height: f.height)
        .insetBy(dx: -spec.pad, dy: -spec.pad)
      let box = CGRect(x: top.minX, y: H - top.maxY, width: top.width, height: top.height)
      r.layout(box: box, width: W)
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

/*
 * ONE TARGET'S LAYERS: a ring with a soft glow around it, and a blue arrow tag that points at it
 * and bounces toward it.
 *
 * The user (2026-11-26): "a little blue bouncing |=Click Here=> looking button
 * … pointing at the area to literally be clicked". The tag is the step's own
 * words ("Switch on Bobble") in a pill with a pointed tip aimed at the target,
 * nudging 5 pt toward it twice a second. It sits left of the target pointing
 * right when there is room, else right of it pointing left, else above it
 * pointing down. The bounce is a transform on an inner layer, so it never
 * fights the per-frame placement of the outer one.
 */
final class GuideBoxLayers {
  enum Dir { case right, left, down }

  let ring = CALayer()
  /// Placed every frame; holds the bouncing part.
  let tag = CALayer()
  private let bouncer = CALayer()
  private let shape = CAShapeLayer()
  private let text = CATextLayer()
  private let bodyW: CGFloat
  private let bodyH: CGFloat = 28
  private let tip: CGFloat = 11
  private var dir: Dir?

  init(label: String, dark: Bool, scale: CGFloat) {
    let accent = dark
      ? NSColor(srgbRed: 0.561, green: 0.604, blue: 1.0, alpha: 1)
      : NSColor(srgbRed: 0.255, green: 0.322, blue: 0.961, alpha: 1)
    let fill = dark
      ? NSColor(srgbRed: 0.36, green: 0.42, blue: 1.0, alpha: 1)
      : NSColor(srgbRed: 0.255, green: 0.322, blue: 0.961, alpha: 1)
    ring.borderColor = accent.cgColor
    ring.borderWidth = 2
    ring.cornerRadius = 9
    /* A soft glow of the same blue, not a translucent band: the user (2026-11-26)
       "remove [the] translucent border or make it a very subtle glow instead".
       The ring's own shadow, centred, breathing gently. */
    ring.shadowColor = accent.cgColor
    ring.shadowOffset = .zero
    ring.shadowRadius = 6
    ring.shadowOpacity = 0.3
    let breathe = CABasicAnimation(keyPath: "shadowOpacity")
    breathe.fromValue = 0.18
    breathe.toValue = 0.45
    breathe.duration = 0.9
    breathe.autoreverses = true
    breathe.repeatCount = .infinity
    breathe.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
    ring.add(breathe, forKey: "breathe")

    let font = NSFont.systemFont(ofSize: 13, weight: .semibold)
    let size = (label as NSString).size(withAttributes: [.font: font])
    bodyW = ceil(size.width) + 26
    shape.fillColor = fill.cgColor
    shape.shadowColor = NSColor.black.cgColor
    shape.shadowOpacity = 0.28
    shape.shadowRadius = 6
    shape.shadowOffset = CGSize(width: 0, height: -2)
    text.font = font
    text.fontSize = 13
    text.string = label
    text.foregroundColor = NSColor.white.cgColor
    text.alignmentMode = .center
    text.contentsScale = scale
    text.bounds = CGRect(x: 0, y: 0, width: ceil(size.width) + 2, height: ceil(size.height))
    bouncer.addSublayer(shape)
    bouncer.addSublayer(text)
    tag.addSublayer(bouncer)
    for l in [ring, tag, bouncer, shape, text] {
      l.actions = [
        "position": NSNull(), "bounds": NSNull(), "frame": NSNull(), "hidden": NSNull(),
        "path": NSNull(), "transform": NSNull(),
      ]
    }
  }

  func add(to root: CALayer) {
    for l in [ring, tag] { root.addSublayer(l) }
  }

  func remove() {
    for l in [ring, tag] { l.removeFromSuperlayer() }
  }

  func setHidden(_ h: Bool) {
    ring.isHidden = h
    tag.isHidden = h
  }

  /// Put the ring on `box` and the tag beside it, in the panel's bottom-left space.
  func layout(box: CGRect, width W: CGFloat) {
    ring.frame = box
    let gap: CGFloat = 8
    let sideW = bodyW + tip
    let d: Dir
    let origin: CGPoint
    if box.minX - gap - sideW >= 6 {
      d = .right
      origin = CGPoint(x: box.minX - gap - sideW, y: box.midY - bodyH / 2)
    } else if box.maxX + gap + sideW <= W - 6 {
      d = .left
      origin = CGPoint(x: box.maxX + gap, y: box.midY - bodyH / 2)
    } else {
      d = .down
      origin = CGPoint(x: box.midX - bodyW / 2, y: box.maxY + gap)
    }
    let size = d == .down ? CGSize(width: bodyW, height: bodyH + tip) : CGSize(width: sideW, height: bodyH)
    tag.frame = CGRect(origin: origin, size: size)
    if d != dir { shapeFor(d, size: size) }
  }

  private func shapeFor(_ d: Dir, size: CGSize) {
    dir = d
    bouncer.frame = CGRect(origin: .zero, size: size)
    shape.frame = bouncer.bounds
    let r = bodyH / 2
    let p = CGMutablePath()
    switch d {
    case .right:  // body on the left, tip on the right
      let w = bodyW
      p.move(to: CGPoint(x: r, y: 0))
      p.addLine(to: CGPoint(x: w - 3, y: 0))
      p.addQuadCurve(to: CGPoint(x: w + tip, y: bodyH / 2), control: CGPoint(x: w + 2, y: 0))
      p.addQuadCurve(to: CGPoint(x: w - 3, y: bodyH), control: CGPoint(x: w + 2, y: bodyH))
      p.addLine(to: CGPoint(x: r, y: bodyH))
      p.addArc(center: CGPoint(x: r, y: r), radius: r, startAngle: .pi / 2, endAngle: 3 * .pi / 2, clockwise: false)
      text.position = CGPoint(x: w / 2 + 1, y: bodyH / 2)
    case .left:  // tip on the left, body on the right
      let x0 = tip
      let w = x0 + bodyW
      p.move(to: CGPoint(x: w - r, y: 0))
      p.addArc(center: CGPoint(x: w - r, y: r), radius: r, startAngle: -.pi / 2, endAngle: .pi / 2, clockwise: false)
      p.addLine(to: CGPoint(x: x0 + 3, y: bodyH))
      p.addQuadCurve(to: CGPoint(x: 0, y: bodyH / 2), control: CGPoint(x: x0 - 2, y: bodyH))
      p.addQuadCurve(to: CGPoint(x: x0 + 3, y: 0), control: CGPoint(x: x0 - 2, y: 0))
      p.closeSubpath()
      text.position = CGPoint(x: x0 + bodyW / 2 - 1, y: bodyH / 2)
    case .down:  // body on top, tip at the bottom centre
      let y0 = tip
      let mid = bodyW / 2
      p.addRoundedRect(in: CGRect(x: 0, y: y0, width: bodyW, height: bodyH), cornerWidth: r, cornerHeight: r)
      p.move(to: CGPoint(x: mid - 9, y: y0 + 1))
      p.addLine(to: CGPoint(x: mid, y: 0))
      p.addLine(to: CGPoint(x: mid + 9, y: y0 + 1))
      p.closeSubpath()
      text.position = CGPoint(x: mid, y: y0 + bodyH / 2)
    }
    shape.path = p
    shape.shadowPath = p
    // The bounce: toward the target and back, twice a second.
    bouncer.removeAnimation(forKey: "bounce")
    let b = CABasicAnimation(keyPath: d == .down ? "transform.translation.y" : "transform.translation.x")
    b.fromValue = 0
    b.toValue = d == .right ? 5 : d == .left ? -5 : -5
    b.duration = 0.42
    b.autoreverses = true
    b.repeatCount = .infinity
    b.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
    bouncer.add(b, forKey: "bounce")
  }

  /// For the render probe: the bounce frozen at its far end.
  func freezeAtReach() {
    bouncer.removeAnimation(forKey: "bounce")
  }
}

/// `guideBoxesRender {out, w, h, dark, boxes: [{x, y, w, h, label}]}`: the boxes
/// drawn over a plain ground into a PNG, nothing on screen. For looking at the
/// tag without a live System Settings (and without the screen).
func handleGuideBoxesRender(_ params: [String: Any]) -> [String: Any] {
  let W = CGFloat((params["w"] as? NSNumber)?.doubleValue ?? 900)
  let H = CGFloat((params["h"] as? NSNumber)?.doubleValue ?? 400)
  let dark = (params["dark"] as? Bool) ?? false
  guard let out = params["out"] as? String else { return ["ok": false, "error": "out needed"] }
  let scale: CGFloat = 2
  let root = CALayer()
  root.frame = CGRect(x: 0, y: 0, width: W, height: H)
  root.backgroundColor = (dark ? NSColor(white: 0.16, alpha: 1) : NSColor(white: 0.93, alpha: 1)).cgColor
  for b in (params["boxes"] as? [[String: Any]]) ?? [] {
    let n = { (k: String) in CGFloat((b[k] as? NSNumber)?.doubleValue ?? 0) }
    // Given top-left, like Accessibility frames.
    let top = CGRect(x: n("x"), y: n("y"), width: n("w"), height: n("h"))
    let target = CALayer()
    target.frame = CGRect(x: top.minX, y: H - top.maxY, width: top.width, height: top.height)
    target.backgroundColor = (dark ? NSColor(white: 0.3, alpha: 1) : NSColor(white: 0.78, alpha: 1)).cgColor
    target.cornerRadius = 6
    root.addSublayer(target)
    let l = GuideBoxLayers(label: (b["label"] as? String) ?? "", dark: dark, scale: scale)
    l.add(to: root)
    l.layout(box: target.frame.insetBy(dx: -4, dy: -4), width: W)
    l.freezeAtReach()
  }
  let px = Int(W * scale)
  let py = Int(H * scale)
  guard let ctx = CGContext(
    data: nil, width: px, height: py, bitsPerComponent: 8, bytesPerRow: 0,
    space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
  else { return ["ok": false] }
  ctx.scaleBy(x: scale, y: scale)
  root.layoutIfNeeded()
  root.render(in: ctx)
  guard let img = ctx.makeImage(),
    let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: out) as CFURL, "public.png" as CFString, 1, nil)
  else { return ["ok": false] }
  CGImageDestinationAddImage(dest, img, nil)
  CGImageDestinationFinalize(dest)
  return ["ok": true, "out": out]
}
