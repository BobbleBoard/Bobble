import Foundation
import Virtualization

/*
 * bobble-vm run --dir <vm> [--cpus N] [--memory MiB] [--share bobbleN=path]… [--rosetta]
 *                [--agent-socket path]
 *
 * Boots the Linux in <vm>/disk.raw with UEFI, a NAT network, SHARE_SLOTS virtio-fs
 * devices (tags bobble0…) each holding one shared folder or an empty placeholder, a memory balloon, an entropy source
 * and the serial console written to <vm>/console.log. A cloud-init seed at
 * <vm>/seed.iso is attached read-only when present (first boot sets the guest up).
 * The machine identity, its EFI variables and its network address are kept in
 * <vm> so the guest sees the same machine every boot (and keeps its DHCP lease).
 *
 * Events, one JSON line each on stdout:
 *   {"event":"state","state":"starting|running|paused|stopped|error","message"?}
 *   {"event":"vmpid","pid":N}     the process macOS runs the guest in (for pausing)
 *   {"event":"ip","ip":"…"}       the guest's address, from the DHCP server's leases
 *   {"event":"ok","op":"…"}       a control op done
 * Control, one JSON line each on stdin:
 *   {"op":"share","tag":"bobbleN","path":"/path"}  give a slot a folder, live
 *   {"op":"memory","mib":N}                         balloon to N MiB
 *   {"op":"pause"} {"op":"resume"} {"op":"stop"} {"op":"kill"}
 * stdin closing is a stop: the VM never outlives the app that started it.
 */

func emit(_ obj: [String: Any]) {
  if let data = try? JSONSerialization.data(withJSONObject: obj, options: [.sortedKeys]),
    let line = String(data: data, encoding: .utf8)
  {
    print(line)
  }
}

final class VMRunner: NSObject, VZVirtualMachineDelegate {
  let dir: URL
  let vm: VZVirtualMachine
  let mac: String
  var stopping = false
  var ipReported: String?
  /// When the VM was started: a lease found by name must be newer than this.
  let startedAt = Date()
  var leaseTimer: DispatchSourceTimer?

  let agentSocket: String
  var relay: AgentRelay?

  init(dir: URL, vm: VZVirtualMachine, mac: String, agentSocket: String) {
    self.dir = dir
    self.vm = vm
    self.mac = mac
    self.agentSocket = agentSocket
  }

  func guestDidStop(_ virtualMachine: VZVirtualMachine) {
    relay?.stop()
    emit(["event": "state", "state": "stopped"])
    exit(0)
  }

  func virtualMachine(_ virtualMachine: VZVirtualMachine, didStopWithError error: Error) {
    emit(["event": "state", "state": "error", "message": String(describing: error)])
    exit(1)
  }

  func start() {
    let before = vmProcesses()
    emit(["event": "state", "state": "starting"])
    vm.start { result in
      switch result {
      case .success:
        emit(["event": "state", "state": "running"])
        if let device = self.vm.socketDevices.first as? VZVirtioSocketDevice {
          let relay = AgentRelay(path: self.agentSocket, device: device)
          if relay.start() {
            self.relay = relay
            emit(["event": "agent-socket", "path": self.agentSocket])
          } else {
            emit(["event": "state", "state": "error", "message": "could not open the agent socket at \(self.agentSocket)"])
          }
        }
        self.reportVMProcess(before: before, tries: 20)
        self.watchLease()
      case .failure(let error):
        emit(["event": "state", "state": "error", "message": String(describing: error)])
        exit(1)
      }
    }
  }

  /// The XPC process the framework runs the guest in: new since start, and
  /// (when the system will say) this process's to answer for.
  func reportVMProcess(before: Set<Int32>, tries: Int) {
    let now = vmProcesses().subtracting(before)
    let me = getpid()
    let mine = now.filter { responsiblePid($0).map { $0 == me } ?? true }
    if let pid = mine.first ?? now.first {
      emit(["event": "vmpid", "pid": Int(pid)])
      return
    }
    if tries > 0 {
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
        self.reportVMProcess(before: before, tries: tries - 1)
      }
    }
  }

  func watchLease() {
    let timer = DispatchSource.makeTimerSource(queue: .main)
    timer.schedule(deadline: .now() + 0.5, repeating: 0.5)
    timer.setEventHandler { [weak self] in
      guard let self = self else { return }
      if let ip = leaseIP(forMAC: self.mac, orName: "bobble-sandbox", since: self.startedAt),
        ip != self.ipReported
      {
        self.ipReported = ip
        emit(["event": "ip", "ip": ip])
      }
    }
    timer.resume()
    leaseTimer = timer
  }

  func handle(_ line: String) {
    guard let data = line.data(using: .utf8),
      let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
      let op = obj["op"] as? String
    else { return }
    switch op {
    case "share":
      // One slot gets a folder: its own device, so nothing already in use moves
      // (replacing a shared device's contents left the guest's open files stale —
      // "virtio-fs: response too short", MEASURED 2026-11-30).
      if let tag = obj["tag"] as? String, let path = obj["path"] as? String,
        let device = vm.directorySharingDevices
          .compactMap({ $0 as? VZVirtioFileSystemDevice })
          .first(where: { $0.tag == tag })
      {
        device.share = singleShare(path) ?? placeholderShare(dir)
        emit(["event": "ok", "op": "share", "tag": tag])
      }
    case "memory":
      if let mib = obj["mib"] as? Int,
        let balloon = vm.memoryBalloonDevices.first as? VZVirtioTraditionalMemoryBalloonDevice
      {
        balloon.targetVirtualMachineMemorySize = UInt64(mib) * 1024 * 1024
        emit(["event": "ok", "op": "memory"])
      }
    case "pause":
      vm.pause { result in
        if case .success = result { emit(["event": "state", "state": "paused"]) }
      }
    case "resume":
      vm.resume { result in
        if case .success = result { emit(["event": "state", "state": "running"]) }
      }
    case "stop":
      stop(graceSeconds: 20)
    case "kill":
      stop(graceSeconds: 0)
    default:
      break
    }
  }

  /// Ask the guest to shut down (the power button); stop it outright after the grace.
  func stop(graceSeconds: Double) {
    if stopping { return }
    stopping = true
    emit(["event": "state", "state": "stopping"])
    if graceSeconds > 0, vm.canRequestStop {
      try? vm.requestStop()
      DispatchQueue.main.asyncAfter(deadline: .now() + graceSeconds) { self.forceStop() }
    } else {
      forceStop()
    }
  }

  func forceStop() {
    relay?.stop()
    if vm.state == .stopped {
      emit(["event": "state", "state": "stopped"])
      exit(0)
    }
    vm.stop { _ in
      emit(["event": "state", "state": "stopped"])
      exit(0)
    }
  }
}

/// How many folders a running VM can be given: slot 0 is the chats' own sandbox
/// folder, the rest are handed out as commands need them (packages/vm shares.ts).
let SHARE_SLOTS = 12

func singleShare(_ path: String) -> VZDirectoryShare? {
  var isDir: ObjCBool = false
  guard FileManager.default.fileExists(atPath: path, isDirectory: &isDir), isDir.boolValue else {
    return nil
  }
  return VZSingleDirectoryShare(
    directory: VZSharedDirectory(url: URL(fileURLWithPath: path), readOnly: false))
}

/// An empty, read-only folder for a slot not given out yet.
func placeholderShare(_ dir: URL) -> VZDirectoryShare {
  let empty = dir.appendingPathComponent("empty-share")
  try? FileManager.default.createDirectory(at: empty, withIntermediateDirectories: true)
  return VZSingleDirectoryShare(directory: VZSharedDirectory(url: empty, readOnly: true))
}

/// Pids of the framework's guest processes on this Mac right now.
func vmProcesses() -> Set<Int32> {
  let p = Process()
  p.executableURL = URL(fileURLWithPath: "/bin/ps")
  p.arguments = ["-axo", "pid=,comm="]
  let pipe = Pipe()
  p.standardOutput = pipe
  p.standardError = FileHandle.nullDevice
  do { try p.run() } catch { return [] }
  let data = pipe.fileHandleForReading.readDataToEndOfFile()
  p.waitUntilExit()
  var out: Set<Int32> = []
  for line in String(decoding: data, as: UTF8.self).split(separator: "\n") {
    let parts = line.trimmingCharacters(in: .whitespaces).split(separator: " ", maxSplits: 1)
    guard parts.count == 2, let pid = Int32(parts[0]) else { continue }
    if parts[1].hasSuffix("com.apple.Virtualization.VirtualMachine") { out.insert(pid) }
  }
  return out
}

/// The process responsible for `pid`, when the system will say (a private call
/// looked up at run time; nil when it is not there).
func responsiblePid(_ pid: Int32) -> Int32? {
  typealias Fn = @convention(c) (Int32) -> Int32
  guard let handle = dlopen(nil, RTLD_NOW),
    let sym = dlsym(handle, "responsibility_get_pid_responsible_for_pid")
  else { return nil }
  let fn = unsafeBitCast(sym, to: Fn.self)
  let r = fn(pid)
  return r > 0 ? r : nil
}

/// The DHCP server's address for the guest, from /var/db/dhcpd_leases. By its
/// MAC (the file drops leading zeros from each octet, so both sides are
/// normalised); failing that, by its host name on a lease that began after the
/// VM started — a guest that sends a DUID as its client id is listed under that,
/// not its MAC. Leases run a day, so "began" is the expiry less a day.
func leaseIP(forMAC mac: String, orName name: String, since: Date) -> String? {
  guard let text = try? String(contentsOfFile: "/var/db/dhcpd_leases", encoding: .utf8) else {
    return nil
  }
  let want = normaliseMAC(mac)
  var ip: String?
  var hw: String?
  var leaseName: String?
  var expiry: Double?
  var byMAC: String?
  var byName: String?
  for raw in text.split(separator: "\n") {
    let line = raw.trimmingCharacters(in: .whitespaces)
    if line == "{" {
      ip = nil
      hw = nil
      leaseName = nil
      expiry = nil
    } else if line.hasPrefix("ip_address=") {
      ip = String(line.dropFirst("ip_address=".count))
    } else if line.hasPrefix("hw_address=") {
      let value = line.dropFirst("hw_address=".count)
      hw = value.split(separator: ",", maxSplits: 1).last.map(String.init)
    } else if line.hasPrefix("name=") {
      leaseName = String(line.dropFirst("name=".count))
    } else if line.hasPrefix("lease=0x") {
      expiry = Double(UInt64(line.dropFirst("lease=0x".count), radix: 16) ?? 0)
    } else if line == "}" {
      if byMAC == nil, let h = hw, normaliseMAC(h) == want, let i = ip { byMAC = i }
      if byName == nil, leaseName == name, let i = ip, let e = expiry,
        e - 86400 >= since.timeIntervalSince1970 - 5
      {
        byName = i
      }
    }
  }
  return byMAC ?? byName
}

func normaliseMAC(_ mac: String) -> String {
  mac.lowercased().split(separator: ":").map { part -> String in
    let trimmed = part.drop { $0 == "0" }
    return trimmed.isEmpty ? "0" : String(trimmed)
  }.joined(separator: ":")
}

func readOrCreate(_ url: URL, make: () -> Data) -> Data {
  if let data = try? Data(contentsOf: url) { return data }
  let data = make()
  try? data.write(to: url)
  return data
}

func runVM(_ args: [String]) -> Never {
  var dirPath: String?
  var cpus = 2
  var memoryMiB = 2048
  var shares: [String: String] = [:]
  var rosetta = false
  var agentSocket: String?
  var i = 0
  while i < args.count {
    let a = args[i]
    let next = i + 1 < args.count ? args[i + 1] : nil
    switch a {
    case "--dir": dirPath = next; i += 1
    case "--cpus": cpus = Int(next ?? "") ?? cpus; i += 1
    case "--memory": memoryMiB = Int(next ?? "") ?? memoryMiB; i += 1
    case "--share":
      if let s = next, let eq = s.firstIndex(of: "=") {
        shares[String(s[..<eq])] = String(s[s.index(after: eq)...])
      }
      i += 1
    case "--rosetta": rosetta = true
    case "--agent-socket": agentSocket = next; i += 1
    default: fail("unknown option \(a)")
    }
    i += 1
  }
  guard let dirPath = dirPath else { fail("run needs --dir") }
  let dir = URL(fileURLWithPath: dirPath)
  let disk = dir.appendingPathComponent("disk.raw")
  guard FileManager.default.fileExists(atPath: disk.path) else { fail("no disk at \(disk.path)") }

  let config = VZVirtualMachineConfiguration()
  config.cpuCount = max(
    VZVirtualMachineConfiguration.minimumAllowedCPUCount,
    min(cpus, VZVirtualMachineConfiguration.maximumAllowedCPUCount))
  config.memorySize = max(
    VZVirtualMachineConfiguration.minimumAllowedMemorySize,
    min(UInt64(memoryMiB) * 1024 * 1024, VZVirtualMachineConfiguration.maximumAllowedMemorySize))

  let platform = VZGenericPlatformConfiguration()
  let idData = readOrCreate(dir.appendingPathComponent("machine-id")) {
    VZGenericMachineIdentifier().dataRepresentation
  }
  if let id = VZGenericMachineIdentifier(dataRepresentation: idData) {
    platform.machineIdentifier = id
  }
  config.platform = platform

  let varsURL = dir.appendingPathComponent("efi.vars")
  let store: VZEFIVariableStore
  if FileManager.default.fileExists(atPath: varsURL.path) {
    store = VZEFIVariableStore(url: varsURL)
  } else {
    do {
      store = try VZEFIVariableStore(creatingVariableStoreAt: varsURL)
    } catch {
      fail("EFI variable store: \(error)")
    }
  }
  let boot = VZEFIBootLoader()
  boot.variableStore = store
  config.bootLoader = boot

  var storage: [VZStorageDeviceConfiguration] = []
  do {
    let attach = try VZDiskImageStorageDeviceAttachment(
      url: disk, readOnly: false, cachingMode: .automatic, synchronizationMode: .full)
    storage.append(VZVirtioBlockDeviceConfiguration(attachment: attach))
    let seed = dir.appendingPathComponent("seed.iso")
    if FileManager.default.fileExists(atPath: seed.path) {
      let seedAttach = try VZDiskImageStorageDeviceAttachment(url: seed, readOnly: true)
      storage.append(VZVirtioBlockDeviceConfiguration(attachment: seedAttach))
    }
  } catch {
    fail("disk: \(error)")
  }
  config.storageDevices = storage

  let macData = readOrCreate(dir.appendingPathComponent("mac")) {
    Data(VZMACAddress.randomLocallyAdministered().string.utf8)
  }
  let macString = String(decoding: macData, as: UTF8.self).trimmingCharacters(
    in: .whitespacesAndNewlines)
  let net = VZVirtioNetworkDeviceConfiguration()
  net.attachment = VZNATNetworkDeviceAttachment()
  if let mac = VZMACAddress(string: macString) { net.macAddress = mac }
  config.networkDevices = [net]

  config.entropyDevices = [VZVirtioEntropyDeviceConfiguration()]
  config.memoryBalloonDevices = [VZVirtioTraditionalMemoryBalloonDeviceConfiguration()]
  // The way in to the guest agent (Relay.swift): vsock, not the network.
  config.socketDevices = [VZVirtioSocketDeviceConfiguration()]

  var fsDevices: [VZDirectorySharingDeviceConfiguration] = []
  for i in 0..<SHARE_SLOTS {
    let tag = "bobble\(i)"
    let fs = VZVirtioFileSystemDeviceConfiguration(tag: tag)
    fs.share = shares[tag].flatMap(singleShare) ?? placeholderShare(dir)
    fsDevices.append(fs)
  }
  if rosetta, VZLinuxRosettaDirectoryShare.availability == .installed,
    let share = try? VZLinuxRosettaDirectoryShare()
  {
    let r = VZVirtioFileSystemDeviceConfiguration(tag: "rosetta")
    r.share = share
    fsDevices.append(r)
  }
  config.directorySharingDevices = fsDevices

  let console = VZVirtioConsoleDeviceSerialPortConfiguration()
  if let attach = try? VZFileSerialPortAttachment(
    url: dir.appendingPathComponent("console.log"), append: false)
  {
    console.attachment = attach
  }
  config.serialPorts = [console]

  do {
    try config.validate()
  } catch {
    emit(["event": "state", "state": "error", "message": String(describing: error)])
    exit(1)
  }

  let vm = VZVirtualMachine(configuration: config, queue: .main)
  let runner = VMRunner(
    dir: dir, vm: vm, mac: macString,
    agentSocket: agentSocket ?? dir.appendingPathComponent("agent.sock").path)
  vm.delegate = runner

  // Control lines from stdin, handled on the VM's queue; EOF is a stop.
  Thread.detachNewThread {
    while let line = readLine() {
      DispatchQueue.main.async { runner.handle(line) }
    }
    DispatchQueue.main.async { runner.stop(graceSeconds: 20) }
  }

  DispatchQueue.main.async { runner.start() }
  withExtendedLifetime(runner) { dispatchMain() }
}
