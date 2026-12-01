import Foundation
import Virtualization

/// What this Mac can give a VM, as one JSON line. `entitled` is false when the
/// binary lacks the virtualization entitlement (a VM would fail to start).
func runCheck() -> Never {
  let config = VZVirtualMachineConfiguration()
  config.cpuCount = 1
  config.memorySize = VZVirtualMachineConfiguration.minimumAllowedMemorySize
  config.bootLoader = VZEFIBootLoader()
  var entitled = true
  do {
    try config.validate()
  } catch {
    // A missing entitlement shows up as a validation error naming it.
    let text = String(describing: error)
    if text.contains("entitlement") { entitled = false }
  }
  let out: [String: Any] = [
    "supported": VZVirtualMachine.isSupported,
    "entitled": entitled,
    "maxCPUs": VZVirtualMachineConfiguration.maximumAllowedCPUCount,
    "minMemoryMiB": VZVirtualMachineConfiguration.minimumAllowedMemorySize / (1024 * 1024),
    "maxMemoryMiB": VZVirtualMachineConfiguration.maximumAllowedMemorySize / (1024 * 1024),
    "hostCPUs": ProcessInfo.processInfo.activeProcessorCount,
    "hostMemoryMiB": ProcessInfo.processInfo.physicalMemory / (1024 * 1024),
    "rosetta": rosettaState(),
  ]
  let data = try! JSONSerialization.data(withJSONObject: out, options: [.sortedKeys])
  print(String(data: data, encoding: .utf8)!)
  exit(0)
}

func rosettaState() -> String {
  switch VZLinuxRosettaDirectoryShare.availability {
  case .installed: return "installed"
  case .notInstalled: return "notInstalled"
  case .notSupported: return "notSupported"
  @unknown default: return "unknown"
  }
}
