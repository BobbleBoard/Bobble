// swift-tools-version:6.0
import PackageDescription

// bobble-vm — the sandbox computer. A headless Swift CLI that runs a Linux
// virtual machine through Apple's Virtualization framework, and the client
// end of the guest agent that commands run through.
//
//   bobble-vm check                 can this Mac run one (JSON)
//   bobble-vm run --dir <vm> …      boot it; NDJSON control on stdin, events on stdout
//   bobble-vm exec -c <command>     run a command in it (what pi's bash spawns)
//
// Built with SwiftPM because the box has CommandLineTools only (as pi-mac,
// pi-afm). The process that creates a VZVirtualMachine must be signed with
// `com.apple.security.virtualization` (scripts/build-signed.sh). The language
// mode is v5 for the same reason pi-mac's is: plain top-level code and
// FileHandle writes without Swift 6 strict-concurrency diagnostics.
let package = Package(
  name: "bobble-vm",
  platforms: [
    .macOS("14.0")
  ],
  targets: [
    .executableTarget(
      name: "bobble-vm",
      path: "Sources/bobble-vm",
      swiftSettings: [.swiftLanguageMode(.v5)],
      linkerSettings: [
        .linkedFramework("Virtualization")
      ]
    )
  ]
)
