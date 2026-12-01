import Foundation
import Virtualization

/*
 * THE AGENT'S DOOR ON THE MAC: a unix socket, relayed into the guest over vsock.
 *
 * The guest's IP address is not a way in that can be trusted. MEASURED
 * (2026-11-30, this Mac): a Tailscale exit node routes 192.168.64.0/24 — the very
 * subnet macOS gives its VMs — into its tunnel, so every TCP connection to the
 * guest timed out while ping still answered. A virtio socket does not touch the
 * network at all: each connection to the unix socket here becomes one to the
 * guest agent's vsock port, bytes copied both ways until either side ends.
 */

let AGENT_VSOCK_PORT: UInt32 = 7777

final class AgentRelay {
  let path: String
  let device: VZVirtioSocketDevice
  var listenFd: Int32 = -1
  /// Live guest connections, held so their descriptors stay open while relayed.
  var live: [ObjectIdentifier: VZVirtioSocketConnection] = [:]

  init(path: String, device: VZVirtioSocketDevice) {
    self.path = path
    self.device = device
  }

  func start() -> Bool {
    unlink(path)
    let fd = socket(AF_UNIX, SOCK_STREAM, 0)
    if fd < 0 { return false }
    var addr = sockaddr_un()
    addr.sun_family = sa_family_t(AF_UNIX)
    let bytes = Array(path.utf8)
    guard bytes.count < MemoryLayout.size(ofValue: addr.sun_path) else {
      close(fd)
      return false
    }
    withUnsafeMutableBytes(of: &addr.sun_path) { raw in
      for (i, b) in bytes.enumerated() { raw[i] = b }
      raw[bytes.count] = 0
    }
    let size = socklen_t(MemoryLayout<sockaddr_un>.size)
    let bound = withUnsafePointer(to: &addr) {
      $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, size) }
    }
    if bound != 0 || listen(fd, 64) != 0 {
      close(fd)
      return false
    }
    chmod(path, 0o600)
    listenFd = fd
    Thread.detachNewThread { [weak self] in self?.acceptLoop() }
    return true
  }

  func acceptLoop() {
    while true {
      let client = accept(listenFd, nil, nil)
      if client < 0 {
        if errno == EINTR { continue }
        return
      }
      DispatchQueue.main.async { self.connectGuest(client) }
    }
  }

  /// One relayed connection: the guest side opened on the VM's queue (main).
  func connectGuest(_ client: Int32) {
    device.connect(toPort: AGENT_VSOCK_PORT) { result in
      switch result {
      case .success(let conn):
        let key = ObjectIdentifier(conn)
        self.live[key] = conn
        let guest = conn.fileDescriptor
        let group = DispatchGroup()
        for (from, to) in [(client, guest), (guest, client)] {
          group.enter()
          Thread.detachNewThread {
            pump(from: from, to: to)
            // Either side ending ends both: the agent reads a dropped line as
            // "the call was stopped" and ends the command's process group.
            shutdown(client, SHUT_RDWR)
            shutdown(guest, SHUT_RDWR)
            group.leave()
          }
        }
        group.notify(queue: .main) {
          close(client)
          conn.close()
          self.live[key] = nil
        }
      case .failure:
        close(client)
      }
    }
  }

  func stop() {
    if listenFd >= 0 { close(listenFd) }
    unlink(path)
  }
}

private func pump(from: Int32, to: Int32) {
  var buf = [UInt8](repeating: 0, count: 65536)
  while true {
    let n = read(from, &buf, buf.count)
    if n < 0 && errno == EINTR { continue }
    if n <= 0 { return }
    var off = 0
    while off < n {
      let w = buf.withUnsafeBytes { write(to, $0.baseAddress! + off, n - off) }
      if w < 0 {
        if errno == EINTR { continue }
        return
      }
      off += w
    }
  }
}
