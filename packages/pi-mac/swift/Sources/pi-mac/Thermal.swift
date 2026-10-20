import Foundation
import IOKit

/*
 * `pi-mac --thermal`: the fans and the OS thermal state, as one JSON line.
 *
 * Low power steers the chat model by its fans (packages/inference
 * thermal-pace.ts). Reading the SMC's fan keys needs no privilege; writing
 * them would, and nothing here writes. MEASURED on an M5 Pro MacBook Pro: two
 * fans, `F0Ac`/`F1Ac` read 0 at rest and 2,316-2,320 rpm the moment they come
 * on (`F0Mn` 2,317), while ProcessInfo's thermal state stayed "nominal" — so
 * the fans are the earlier signal of the two. A Mac with no fans prints an
 * empty list and the state alone.
 */

private struct SMCKeyData {
  struct Vers { var major: UInt8 = 0; var minor: UInt8 = 0; var build: UInt8 = 0; var reserved: UInt8 = 0; var release: UInt16 = 0 }
  struct PLimitData { var version: UInt16 = 0; var length: UInt16 = 0; var cpuPLimit: UInt32 = 0; var gpuPLimit: UInt32 = 0; var memPLimit: UInt32 = 0 }
  struct KeyInfo { var dataSize: IOByteCount32 = 0; var dataType: UInt32 = 0; var dataAttributes: UInt8 = 0 }
  var key: UInt32 = 0
  var vers = Vers()
  var pLimitData = PLimitData()
  var keyInfo = KeyInfo()
  var padding: UInt16 = 0
  var result: UInt8 = 0
  var status: UInt8 = 0
  var data8: UInt8 = 0
  var data32: UInt32 = 0
  var bytes: (UInt8, UInt8, UInt8, UInt8, UInt8, UInt8, UInt8, UInt8, UInt8, UInt8, UInt8, UInt8, UInt8, UInt8, UInt8, UInt8,
              UInt8, UInt8, UInt8, UInt8, UInt8, UInt8, UInt8, UInt8, UInt8, UInt8, UInt8, UInt8, UInt8, UInt8, UInt8, UInt8) =
    (0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)
}

private func fourCC(_ s: String) -> UInt32 { s.utf8.reduce(0) { ($0 << 8) | UInt32($1) } }

private final class SMC {
  private var conn: io_connect_t = 0
  init?() {
    let service = IOServiceGetMatchingService(kIOMainPortDefault, IOServiceMatching("AppleSMC"))
    guard service != 0 else { return nil }
    defer { IOObjectRelease(service) }
    guard IOServiceOpen(service, mach_task_self_, 0, &conn) == kIOReturnSuccess else { return nil }
  }
  deinit { IOServiceClose(conn) }

  private func call(_ input: inout SMCKeyData) -> SMCKeyData? {
    var output = SMCKeyData()
    var size = MemoryLayout<SMCKeyData>.stride
    let r = IOConnectCallStructMethod(conn, 2, &input, MemoryLayout<SMCKeyData>.stride, &output, &size)
    return r == kIOReturnSuccess ? output : nil
  }

  /** A `flt ` or `ui8 ` key as a number, or nil. */
  func number(_ key: String) -> Double? {
    var info = SMCKeyData()
    info.key = fourCC(key)
    info.data8 = 9  // read key info
    guard let meta = call(&info) else { return nil }
    var read = SMCKeyData()
    read.key = fourCC(key)
    read.keyInfo.dataSize = meta.keyInfo.dataSize
    read.data8 = 5  // read bytes
    guard let out = call(&read) else { return nil }
    let bytes = withUnsafeBytes(of: out.bytes) { Array($0.prefix(Int(meta.keyInfo.dataSize))) }
    switch meta.keyInfo.dataType {
    case fourCC("flt ") where bytes.count == 4:
      return Double(bytes.withUnsafeBytes { $0.load(as: Float.self) })
    case fourCC("ui8 ") where bytes.count == 1:
      return Double(bytes[0])
    default:
      return nil
    }
  }
}

func runThermalCommand() {
  var fans: [Double] = []
  var fanMin: Double?
  if let smc = SMC() {
    let count = Int(smc.number("FNum") ?? 0)
    for i in 0..<min(count, 4) {
      if let rpm = smc.number("F\(i)Ac") { fans.append(rpm.rounded()) }
    }
    fanMin = smc.number("F0Mn")
  }
  let state = ProcessInfo.processInfo.thermalState.rawValue
  let minPart = fanMin.map { ",\"fanMin\":\(Int($0))" } ?? ""
  let line = "{\"fans\":[\(fans.map { String(Int($0)) }.joined(separator: ","))]\(minPart),\"thermalState\":\(state)}\n"
  FileHandle.standardOutput.write(line.data(using: .utf8)!)
}
