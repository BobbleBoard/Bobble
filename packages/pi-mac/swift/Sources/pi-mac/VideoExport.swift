import AVFoundation
import CoreMedia
import Foundation

// `pi-mac --video-export <json | path-to-json>` — ONE CUT OF A VIDEO, AS A FILE.
//
// The Video workspace's editor trims and joins shots for playback in the window
// with no encoder at all (ranges play in order, nothing is cut). Saving that cut
// as one file needs an encoder, and every Mac already has one: AVFoundation. So
// this mode takes the ordered shots — a file and a range each — lays them end to
// end on one AVMutableComposition and exports it as H.264 MP4 through
// AVAssetExportSession. Nothing is downloaded and nothing is bundled; ffmpeg is
// not involved.
//
//   { "segments": [{ "path": "/…/take-1.mp4", "start": 0.4, "end": 3.2 }, …],
//     "out": "/…/video-edits/cut.mp4",
//     "sound": true }
//
// → one line, then exit:
//   { ok: true, result: { path, duration, width, height, audio } }   exit 0
//   { ok: false, error: "<a sentence>" }                              exit 1
//
// Re-encoded (HighestQuality), not passthrough: a passthrough cut can only start
// on a keyframe, so a trim would silently move. Every shot must be the same
// size — a composition with no video composition draws every shot at the first
// one's size, which would stretch a 9:16 shot into a 16:9 frame. The window
// refuses that join before it gets here; this refuses it again.
//
// Dispatched before AppKit exists (main.swift), like the Vision modes: it reads
// and writes files and needs no app identity and no permission.

private struct CutSegment: Decodable {
  let path: String
  let start: Double
  let end: Double
}

private struct CutRequest: Decodable {
  let segments: [CutSegment]
  let out: String
  let sound: Bool?
}

private struct CutFailure: Error {
  let message: String
}

/// Run async AVFoundation work from this synchronous one-shot command. A
/// detached task, so it never waits on the main thread this blocks.
private func blocking<T>(_ work: @escaping @Sendable () async throws -> T) throws -> T {
  let done = DispatchSemaphore(value: 0)
  nonisolated(unsafe) var outcome: Result<T, Error> = .failure(CutFailure(message: "did not run"))
  Task.detached {
    do {
      outcome = .success(try await work())
    } catch {
      outcome = .failure(error)
    }
    done.signal()
  }
  done.wait()
  return try outcome.get()
}

private func seconds(_ t: CMTime) -> Double {
  t.isNumeric ? CMTimeGetSeconds(t) : 0
}

private func cutVideo(_ req: CutRequest) async throws -> [String: Any] {
  guard !req.segments.isEmpty else { throw CutFailure(message: "There is nothing to export.") }
  let composition = AVMutableComposition()
  guard
    let videoTrack = composition.addMutableTrack(
      withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)
  else { throw CutFailure(message: "Couldn't start the video.") }
  let wantSound = req.sound ?? true
  let audioTrack =
    wantSound
    ? composition.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)
    : nil
  var cursor = CMTime.zero
  var size: CGSize?
  var transform: CGAffineTransform?
  var hadAudio = false

  for (i, seg) in req.segments.enumerated() {
    let url = URL(fileURLWithPath: seg.path)
    guard FileManager.default.fileExists(atPath: seg.path) else {
      throw CutFailure(message: "Shot \(i + 1)'s clip is no longer on this Mac.")
    }
    let asset = AVURLAsset(url: url)
    let duration = try await asset.load(.duration)
    guard let source = try await asset.loadTracks(withMediaType: .video).first else {
      throw CutFailure(message: "Shot \(i + 1) has no picture to export.")
    }
    let natural = try await source.load(.naturalSize)
    let shotTransform = try await source.load(.preferredTransform)
    let shown = natural.applying(shotTransform)
    let shownSize = CGSize(width: abs(shown.width), height: abs(shown.height))
    if let first = size {
      if abs(first.width - shownSize.width) > 1 || abs(first.height - shownSize.height) > 1 {
        throw CutFailure(
          message: "The shots are different sizes, so they can't be joined into one file yet.")
      }
    } else {
      size = shownSize
      transform = shotTransform
    }
    let total = seconds(duration)
    let start = max(0, min(seg.start, total))
    let end = max(start, min(seg.end, total))
    guard end - start > 0.01 else { continue }
    let range = CMTimeRange(
      start: CMTime(seconds: start, preferredTimescale: 600),
      end: CMTime(seconds: end, preferredTimescale: 600))
    try videoTrack.insertTimeRange(range, of: source, at: cursor)
    if let audioTrack, let sound = try await asset.loadTracks(withMediaType: .audio).first {
      let soundRange = try await sound.load(.timeRange)
      let overlap = range.intersection(soundRange)
      if overlap.duration.seconds > 0.01 {
        let offset = CMTimeSubtract(overlap.start, range.start)
        try audioTrack.insertTimeRange(overlap, of: sound, at: CMTimeAdd(cursor, offset))
        hadAudio = true
      }
    }
    cursor = CMTimeAdd(cursor, range.duration)
  }
  guard cursor.seconds > 0.01 else { throw CutFailure(message: "There is nothing to export.") }
  if let audioTrack, !hadAudio { composition.removeTrack(audioTrack) }
  if let transform { videoTrack.preferredTransform = transform }

  guard
    let session = AVAssetExportSession(
      asset: composition, presetName: AVAssetExportPresetHighestQuality)
  else { throw CutFailure(message: "This Mac couldn't prepare the export.") }
  let out = URL(fileURLWithPath: req.out)
  try? FileManager.default.createDirectory(
    at: out.deletingLastPathComponent(), withIntermediateDirectories: true)
  try? FileManager.default.removeItem(at: out)
  do {
    try await session.export(to: out, as: .mp4)
  } catch {
    try? FileManager.default.removeItem(at: out)
    writeStderr("video-export: \(error)\n")
    throw CutFailure(message: "This Mac couldn't finish encoding the video. Try again.")
  }
  return [
    "path": out.path,
    "duration": cursor.seconds,
    "width": Int((size?.width ?? 0).rounded()),
    "height": Int((size?.height ?? 0).rounded()),
    "audio": hadAudio,
  ]
}

func runVideoExportCommand(_ argv: [String]) -> Never {
  guard let arg = argv.first, argv.count == 1 else {
    writeStderr("usage: pi-mac --video-export <json | path-to-json>\n")
    exit(2)
  }
  let data: Data?
  if arg.hasPrefix("{") {
    data = arg.data(using: .utf8)
  } else {
    data = FileManager.default.contents(atPath: arg)
  }
  guard let body = data, let req = try? JSONDecoder().decode(CutRequest.self, from: body) else {
    emitError(id: nil, message: "The export request could not be read.")
    exit(1)
  }
  do {
    let result = try blocking { try await cutVideo(req) }
    emitResult(id: nil, result: result)
    exit(0)
  } catch let failure as CutFailure {
    emitError(id: nil, message: failure.message)
    exit(1)
  } catch {
    writeStderr("video-export: \(error)\n")
    emitError(id: nil, message: "This Mac couldn't save the video. Try again.")
    exit(1)
  }
}
