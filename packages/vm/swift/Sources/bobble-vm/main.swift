import Foundation

// bobble-vm — see Package.swift. One binary, three jobs; the first argument picks.

setvbuf(stdout, nil, _IOLBF, 0)

let argv = Array(CommandLine.arguments.dropFirst())

func fail(_ message: String, code: Int32 = 2) -> Never {
  FileHandle.standardError.write(Data("bobble-vm: \(message)\n".utf8))
  exit(code)
}

switch argv.first {
case "check":
  runCheck()
case "run":
  runVM(Array(argv.dropFirst()))
case "exec":
  runExec(Array(argv.dropFirst()))
default:
  fail("usage: bobble-vm check | run --dir <vm> [options] | exec -c <command>")
}
