import Foundation

/*
 * bobble-vm exec -c <command>
 *
 * Runs one command in the sandbox VM, as if this process were the shell: pi's
 * bash tool spawns `bobble-vm exec -c <command>` with the call's working folder
 * as its cwd, and reads stdout, stderr and the exit code as it would a local
 * shell's. stdin goes through, so a question the command asks can be answered.
 *
 * Where the VM is: BOBBLE_VM_CONTROL names the app's control socket. The client
 * asks it to `ensure` the VM is up (it starts one that idled out, and the call
 * waits), gets the agent's socket and token back, and keeps that line open while
 * the command runs, which is how the app knows the VM is in use. The agent's
 * socket is the helper's relay into the guest over vsock (Relay.swift).
 * (BOBBLE_VM_SOCKET / BOBBLE_VM_TOKEN skip the app, for tests.)
 *
 * The wire to the agent: one JSON header line, then frames of
 * [type u8][length u32 big-endian][payload]:
 *   to the agent    0x01 stdin  0x02 stdin closed  0x03 signal (decimal number)
 *                   0x04 a Bobble command's reply ([id u32][bytes])  0x05 its end ([id])
 *   from the agent  0x11 stdout 0x12 stderr        0x13 exit ("N" or "sig:N")
 *                   0x14 a Bobble command ([id u32][json line])  0x15 it went away ([id])
 *
 * BOBBLE'S OWN COMMANDS. With the tool interface on bash, every Bobble tool is a
 * command — a shim in a pi-toolcli-… folder first on PATH, talking to the harness
 * over PI_TOOLCLI_SOCK. Those shims are not in the guest, so the header lists them
 * (`cli`) and the agent puts shims of the same names on the command's PATH there.
 * When one runs, its request comes up this connection (0x14); this process adds
 * the token and asks the harness exactly as the Mac's own shim would, and sends
 * the replies back (0x04, then 0x05). The token never enters the guest.
 * The agent runs the command in its own process group and ends that group when
 * this connection drops, so a call killed here (even by SIGKILL) leaves nothing
 * running in the guest.
 */

private let writeLock = NSLock()

private func writeAll(_ fd: Int32, _ data: Data) -> Bool {
  var ok = true
  data.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
    guard var p = raw.baseAddress else { return }
    var left = raw.count
    while left > 0 {
      let n = Darwin.write(fd, p, left)
      if n < 0 {
        if errno == EINTR { continue }
        ok = false
        return
      }
      left -= n
      p += n
    }
  }
  return ok
}

private func readExact(_ fd: Int32, _ count: Int) -> Data? {
  var out = Data(count: count)
  var got = 0
  while got < count {
    let n = out.withUnsafeMutableBytes { raw -> Int in
      Darwin.read(fd, raw.baseAddress! + got, count - got)
    }
    if n < 0 && errno == EINTR { continue }
    if n <= 0 { return nil }
    got += n
  }
  return out
}

private func readLineFrom(_ fd: Int32, limit: Int = 1 << 20) -> String? {
  var bytes: [UInt8] = []
  var c: UInt8 = 0
  while bytes.count < limit {
    let n = Darwin.read(fd, &c, 1)
    if n < 0 && errno == EINTR { continue }
    if n <= 0 { return bytes.isEmpty ? nil : String(decoding: bytes, as: UTF8.self) }
    if c == 10 { return String(decoding: bytes, as: UTF8.self) }
    bytes.append(c)
  }
  return nil
}

private func frame(_ type: UInt8, _ payload: Data) -> Data {
  var d = Data([type])
  var len = UInt32(payload.count).bigEndian
  withUnsafeBytes(of: &len) { d.append(contentsOf: $0) }
  d.append(payload)
  return d
}

private func send(_ fd: Int32, _ type: UInt8, _ payload: Data = Data()) -> Bool {
  writeLock.lock()
  defer { writeLock.unlock() }
  return writeAll(fd, frame(type, payload))
}

private func connectUnix(path: String) -> Int32? {
  let fd = socket(AF_UNIX, SOCK_STREAM, 0)
  if fd < 0 { return nil }
  var addr = sockaddr_un()
  addr.sun_family = sa_family_t(AF_UNIX)
  let bytes = Array(path.utf8)
  let cap = MemoryLayout.size(ofValue: addr.sun_path)
  if bytes.count >= cap {
    close(fd)
    return nil
  }
  withUnsafeMutableBytes(of: &addr.sun_path) { raw in
    for (i, b) in bytes.enumerated() { raw[i] = b }
    raw[bytes.count] = 0
  }
  let size = socklen_t(MemoryLayout<sockaddr_un>.size)
  let r = withUnsafePointer(to: &addr) {
    $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(fd, $0, size) }
  }
  if r != 0 {
    close(fd)
    return nil
  }
  return fd
}

private func say(_ text: String) {
  FileHandle.standardError.write(Data("\(text)\n".utf8))
}

/// The folders this command may see in the guest: BOBBLE_VM_ROOTS (a JSON list
/// the harness sets per command), else just the folder it runs in. Their real
/// paths: the cwd a command runs in is real (/private/tmp, not /tmp), and the
/// guest matches the one against the other.
private func roots(cwd: String) -> [String] {
  let env = ProcessInfo.processInfo.environment
  if let raw = env["BOBBLE_VM_ROOTS"],
    let list = try? JSONSerialization.jsonObject(with: Data(raw.utf8)) as? [String]
  {
    let clean = list.filter { $0.hasPrefix("/") }.map(realPath)
    if !clean.isEmpty { return clean }
  }
  return [cwd]
}

/// The path with every symlink resolved, the way the kernel sees it — realpath(3).
/// Not URL.resolvingSymlinksInPath, which strips "/private" (/private/tmp → /tmp)
/// and so names a path that matches nothing the Mac shared (MEASURED 2026-11-30).
private func realPath(_ p: String) -> String {
  guard let r = realpath(p, nil) else { return p }
  defer { free(r) }
  return String(cString: r)
}

/// The agent's door: a unix socket the helper relays into the guest over vsock
/// (Relay.swift) — from the app, which starts the VM if it must, or from the
/// environment for a test. Returns the open control line too, held for the call.
private func endpoint(roots: [String]) -> (socket: String, token: String, control: Int32?) {
  let env = ProcessInfo.processInfo.environment
  if let sock = env["BOBBLE_VM_SOCKET"], let token = env["BOBBLE_VM_TOKEN"] {
    return (sock, token, nil)
  }
  guard let path = env["BOBBLE_VM_CONTROL"] else {
    say("The sandbox computer is not set up (no BOBBLE_VM_CONTROL).")
    exit(126)
  }
  guard let fd = connectUnix(path: path) else {
    say("The sandbox computer could not be reached: Bobble is not answering.")
    exit(126)
  }
  let ask: [String: Any] = ["op": "ensure", "roots": roots]
  guard let askData = try? JSONSerialization.data(withJSONObject: ask) else { exit(126) }
  _ = writeAll(fd, askData + Data([10]))
  while true {
    guard let line = readLineFrom(fd),
      let obj = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any]
    else {
      say("The sandbox computer could not be started: Bobble closed the line.")
      exit(126)
    }
    if obj["progress"] != nil { continue }
    if (obj["ok"] as? Bool) == true, let sock = obj["socket"] as? String,
      let token = obj["token"] as? String
    {
      return (sock, token, fd)
    }
    say((obj["message"] as? String) ?? "The sandbox computer could not be started.")
    exit(126)
  }
}

/// The marker every Bobble command shim carries (tool-cli-bridge.ts `buildShim`).
private let shimMarker = "a Bobble tool, reachable as a command."

/// Bobble's commands on this PATH, each with the gate words of a group whose name
/// is also a Unix command (`file`): [["name": …, "words": [...]?]]. Empty when the
/// tool interface is not bash, or the harness's socket is not in this environment.
private func cliSpecs() -> [[String: Any]] {
  let env = ProcessInfo.processInfo.environment
  guard env["PI_TOOLCLI_SOCK"] != nil, env["PI_TOOLCLI_TOKEN"] != nil else { return [] }
  var out: [[String: Any]] = []
  var seen = Set<String>()
  for dir in (env["PATH"] ?? "").split(separator: ":").map(String.init)
  where (dir as NSString).lastPathComponent.hasPrefix("pi-toolcli-") {
    let names = (try? FileManager.default.contentsOfDirectory(atPath: dir)) ?? []
    for name in names.sorted() where !seen.contains(name) {
      let path = (dir as NSString).appendingPathComponent(name)
      guard let data = FileManager.default.contents(atPath: path), data.count < 16_384,
        let text = String(data: data, encoding: .utf8), text.contains(shimMarker)
      else { continue }
      seen.insert(name)
      var spec: [String: Any] = ["name": name]
      let lines = text.components(separatedBy: "\n")
      if let i = lines.firstIndex(where: { $0.trimmingCharacters(in: .whitespaces) == "case \"$1\" in" }),
        i + 1 < lines.count
      {
        var pattern = lines[i + 1].trimmingCharacters(in: .whitespaces)
        if pattern.hasSuffix(") ;;") { pattern = String(pattern.dropLast(4)) }
        spec["words"] = pattern.split(separator: "|", omittingEmptySubsequences: false).map {
          $0 == "\"\"" ? "" : String($0)
        }
      }
      out.append(spec)
    }
  }
  return out
}

/// The harness connections open for Bobble commands, by the guest's id.
private let toolLock = NSLock()
private var toolSockets: [UInt32: Int32] = [:]

private func idOf(_ payload: Data) -> UInt32? {
  guard payload.count >= 4 else { return nil }
  return payload.prefix(4).withUnsafeBytes { UInt32(bigEndian: $0.loadUnaligned(as: UInt32.self)) }
}

private func withId(_ id: UInt32, _ body: Data) -> Data {
  var be = id.bigEndian
  var d = Data()
  withUnsafeBytes(of: &be) { d.append(contentsOf: $0) }
  d.append(body)
  return d
}

/// One Bobble command from the guest: ask the harness as the Mac's own shim
/// would (token added here), and send every byte of the answer back.
private func relayTool(agent fd: Int32, id: UInt32, request: Data, ownCwd: String) {
  let env = ProcessInfo.processInfo.environment
  let fail = { (text: String) in
    let line = (try? JSONSerialization.data(withJSONObject: ["text": text, "isError": true])) ?? Data()
    _ = send(fd, 0x04, withId(id, line + Data([10])))
    _ = send(fd, 0x05, withId(id, Data()))
  }
  guard let sock = env["PI_TOOLCLI_SOCK"], let token = env["PI_TOOLCLI_TOKEN"],
    let req = try? JSONSerialization.jsonObject(with: request) as? [String: Any],
    let argv = req["argv"] as? [String]
  else { return fail("tool bridge: not available for this command") }
  var cwd = ownCwd
  var isDir: ObjCBool = false
  if let c = req["cwd"] as? String, c.hasPrefix("/"),
    FileManager.default.fileExists(atPath: c, isDirectory: &isDir), isDir.boolValue
  {
    cwd = c
  }
  guard let line = try? JSONSerialization.data(withJSONObject: ["token": token, "argv": argv, "cwd": cwd])
  else { return fail("tool bridge: bad request") }
  guard let tool = connectUnix(path: sock) else { return fail("tool bridge: Bobble is not answering") }
  toolLock.lock()
  toolSockets[id] = tool
  toolLock.unlock()
  _ = writeAll(tool, line + Data([10]))
  var buf = [UInt8](repeating: 0, count: 65536)
  while true {
    let n = Darwin.read(tool, &buf, buf.count)
    if n < 0 && errno == EINTR { continue }
    if n <= 0 { break }
    if !send(fd, 0x04, withId(id, Data(buf[0..<n]))) { break }
  }
  toolLock.lock()
  toolSockets.removeValue(forKey: id)
  toolLock.unlock()
  close(tool)
  _ = send(fd, 0x05, withId(id, Data()))
}

func runExec(_ args: [String]) -> Never {
  guard args.count >= 2, args[0] == "-c" else { fail("usage: bobble-vm exec -c <command>") }
  let command = args[1]
  let cwd = FileManager.default.currentDirectoryPath
  let mayUse = roots(cwd: cwd)
  let target = endpoint(roots: mayUse)

  var fd: Int32 = -1
  // The agent can be a moment behind the VM coming up: a few tries.
  for attempt in 0..<40 {
    if let s = connectUnix(path: target.socket) {
      fd = s
      break
    }
    if attempt == 39 {
      say("The sandbox computer did not answer (\(target.socket)).")
      exit(126)
    }
    usleep(250_000)
  }

  var header: [String: Any] = [
    "token": target.token, "op": "exec", "cwd": cwd, "cmd": command, "roots": mayUse,
  ]
  let cli = cliSpecs()
  if !cli.isEmpty { header["cli"] = cli }
  guard let headerData = try? JSONSerialization.data(withJSONObject: header) else { exit(126) }
  _ = writeAll(fd, headerData + Data([10]))

  // Signals go to the command; a second one leaves at once.
  var signalled = 0
  for sig in [SIGTERM, SIGINT, SIGHUP] {
    signal(sig, SIG_IGN)
    let source = DispatchSource.makeSignalSource(signal: sig, queue: .global())
    source.setEventHandler {
      signalled += 1
      if signalled > 1 { exit(128 + sig) }
      _ = send(fd, 0x03, Data(String(sig).utf8))
    }
    source.resume()
    _ = Unmanaged.passRetained(source as AnyObject)
  }

  // stdin → the command.
  Thread.detachNewThread {
    var buf = [UInt8](repeating: 0, count: 65536)
    while true {
      let n = Darwin.read(0, &buf, buf.count)
      if n < 0 && errno == EINTR { continue }
      if n <= 0 {
        _ = send(fd, 0x02)
        return
      }
      if !send(fd, 0x01, Data(buf[0..<n])) { return }
    }
  }

  // The command's output and its end.
  while true {
    guard let head = readExact(fd, 5) else {
      say("The sandbox computer closed the connection before the command finished.")
      exit(255)
    }
    let type = head[head.startIndex]
    let len = head.subdata(in: 1..<5).withUnsafeBytes { UInt32(bigEndian: $0.loadUnaligned(as: UInt32.self)) }
    let payload = len == 0 ? Data() : (readExact(fd, Int(len)) ?? Data())
    switch type {
    case 0x11: _ = writeAll(1, payload)
    case 0x12: _ = writeAll(2, payload)
    case 0x14:
      if let id = idOf(payload) {
        let request = payload.subdata(in: payload.startIndex + 4..<payload.endIndex)
        Thread.detachNewThread { relayTool(agent: fd, id: id, request: request, ownCwd: cwd) }
      }
    case 0x15:
      // The guest's command went away before its answer: end the harness's call.
      if let id = idOf(payload) {
        toolLock.lock()
        let tool = toolSockets[id]
        toolLock.unlock()
        if let tool { shutdown(tool, SHUT_RDWR) }
      }
    case 0x13:
      let text = String(decoding: payload, as: UTF8.self)
      if text.hasPrefix("sig:"), let n = Int32(text.dropFirst(4)) { exit(128 + n) }
      exit(Int32(text) ?? 1)
    default: break
    }
  }
}
