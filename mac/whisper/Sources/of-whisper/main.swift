// of-whisper: Whisper on this Mac for the app (mac/whisper.swift runs it). Each line it prints is one JSON object.
//   of-whisper get <variant> <folder>   download the model variant into folder, then check it by loading it and transcribing
//                                       a second of silence: {"got": bytes} about twice a second, {"phase": "checking"},
//                                       then {"ready": "<model folder>"}, or {"error": "<why>"} and exit 1. Stopped: the app ends it.
//   of-whisper listen <model folder> [language]
//                                       transcribe the microphone audio the app writes to stdin (16 kHz mono 32-bit float):
//                                       {"text": "<all heard so far>"} as it grows; at the end of stdin the last text, {"end": true}.
// The model comes from Argmax's Core ML builds of OpenAI Whisper on Hugging Face (argmaxinc/whisperkit-coreml). No audio leaves
// the Mac: the only network use is the model download.
import Foundation
import WhisperKit

func say(_ m: [String: Any]) {
  guard let d = try? JSONSerialization.data(withJSONObject: m) else { return }
  FileHandle.standardOutput.write(d + Data("\n".utf8))
}
func fail(_ why: String) -> Never { say(["error": why]); exit(1) }

/// The bytes under a folder, partial files included: the download's progress.
func bytes(under url: URL) -> Int64 {
  guard let e = FileManager.default.enumerator(at: url, includingPropertiesForKeys: [.fileSizeKey, .isRegularFileKey]) else { return 0 }
  var n: Int64 = 0
  for case let f as URL in e {
    let v = try? f.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey])
    if v?.isRegularFile == true { n += Int64(v?.fileSize ?? 0) }
  }
  return n
}

func load(_ folder: String) async throws -> WhisperKit {
  try await WhisperKit(WhisperKitConfig(modelFolder: folder, verbose: false, logLevel: .none, load: true, download: false))
}

func get(_ variant: String, _ folder: String) async {
  let base = URL(fileURLWithPath: folder)
  try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
  let watch = Task { while !Task.isCancelled { say(["got": bytes(under: base)]); try? await Task.sleep(nanoseconds: 500_000_000) } }
  do {
    let model = try await WhisperKit.download(variant: variant, downloadBase: base)
    watch.cancel()
    say(["got": bytes(under: base), "phase": "checking"])
    let kit = try await load(model.path)
    _ = try await kit.transcribe(audioArray: [Float](repeating: 0, count: 16_000))
    say(["ready": model.path])
  } catch {
    watch.cancel()
    fail(error.localizedDescription)
  }
}

/// The microphone audio the app writes, as it arrives; done at the end of stdin.
final class Heard: @unchecked Sendable {
  private let lock = NSLock()
  private var samples: [Float] = []
  private var finished = false
  func add(_ d: Data) {
    let floats = d.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
    lock.lock(); samples += floats; lock.unlock()
  }
  func end() { lock.lock(); finished = true; lock.unlock() }
  var now: (audio: [Float], done: Bool) { lock.lock(); defer { lock.unlock() }; return (samples, finished) }
}

func listen(_ folder: String, _ language: String?) async {
  let heard = Heard()
  Thread.detachNewThread {
    var rest = Data() // a float split between two reads waits for its other bytes
    while true {
      let d = FileHandle.standardInput.availableData
      if d.isEmpty { break }
      rest += d
      let whole = rest.count - rest.count % 4
      heard.add(rest.prefix(whole))
      rest = Data(rest.dropFirst(whole))
    }
    heard.end()
  }
  let kit: WhisperKit
  do { kit = try await load(folder) } catch { fail(error.localizedDescription) }
  let options = DecodingOptions(language: language, usePrefillPrompt: language != nil, detectLanguage: language == nil, skipSpecialTokens: true, withoutTimestamps: true, chunkingStrategy: .vad)
  func text(_ audio: [Float]) async -> String {
    let results = (try? await kit.transcribe(audioArray: audio, decodeOptions: options)) ?? []
    return results.map(\.text).joined(separator: " ").trimmingCharacters(in: .whitespacesAndNewlines)
  }
  var told = "", upTo = 0
  while true {
    let (audio, done) = heard.now
    if done {
      let t = audio.count >= 1_600 ? await text(audio) : told
      if t != told, !t.isEmpty { say(["text": t]) }
      say(["end": true])
      exit(0)
    }
    if audio.count - upTo >= 11_200 { // about 0.7 s of new audio since the last pass
      upTo = audio.count
      let t = await text(audio)
      if t != told, !t.isEmpty { told = t; say(["text": t]) }
    } else {
      try? await Task.sleep(nanoseconds: 150_000_000)
    }
  }
}

let args = CommandLine.arguments
switch args.dropFirst().first {
case "get" where args.count == 4: await get(args[2], args[3])
case "listen" where args.count >= 3: await listen(args[2], args.count > 3 ? args[3] : nil)
default: fail("usage: of-whisper get <variant> <folder> | listen <model folder> [language]")
}
