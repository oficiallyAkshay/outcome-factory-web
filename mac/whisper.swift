// Whisper on this Mac (Voice settings): the setup kept in UserDefaults, and the of-whisper helper (mac/whisper/, WhisperKit) run
// for the model download with its check, and for dictation (Dictation in dictate.swift). The pure parts are WhisperSetup and
// WhisperModel in core.swift. Each model sits in <Application Support>/Outcome Factory/whisper/<model>; only the checked one is
// kept. Every method runs on the main thread; the helper's output hops back to it.
import Foundation

final class Whisper {
  /// The helper beside the app's own binary; an app built without it shows no Voice settings.
  static let helper = Bundle.main.executableURL!.deletingLastPathComponent().appendingPathComponent("of-whisper")
  static var available: Bool { FileManager.default.isExecutableFile(atPath: helper.path) }
  static func home(_ m: WhisperModel) -> URL {
    URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library/Application Support/Outcome Factory/whisper/\(m.rawValue)")
  }

  private let d = UserDefaults.standard
  private let changed: () -> Void
  private var getting: Process?
  private(set) var setup: WhisperSetup

  init(changed: @escaping () -> Void) {
    self.changed = changed
    setup = WhisperSetup(on: d.object(forKey: "whisper.on") as? Bool ?? WhisperSetup.defaultOn, model: d.string(forKey: "whisper.model").flatMap(WhisperModel.init(rawValue:)),
                         folder: d.string(forKey: "whisper.folder"))
  }

  /// The model folder the mic uses, or nil for Apple's speech.
  var readyFolder: String? { setup.ready { FileManager.default.fileExists(atPath: $0) } ? setup.folder : nil }

  /// The switch. On only with a checked model (the page opens the setup without one); off goes back to Apple's speech.
  func set(_ on: Bool) {
    guard !on || setup.canTurnOn() else { return }
    setup.on = on
    save()
  }

  /// Download model `m` and check it; then it is the model and Whisper is on.
  func get(_ m: WhisperModel) {
    cancel()
    setup.job = .downloading(m, got: 0)
    changed()
    let p = Process(), out = Pipe()
    p.executableURL = Self.helper
    p.arguments = ["get", m.variant, Self.home(m).path]
    p.standardOutput = out
    p.standardError = FileHandle.nullDevice
    var rest = "" // a line split between two reads waits for its end; touched on the main thread only
    let feed: (Data) -> Void = { [weak self] data in
      DispatchQueue.main.async {
        rest += String(decoding: data, as: UTF8.self)
        while let nl = rest.firstIndex(of: "\n") {
          let line = String(rest[..<nl]); rest = String(rest[rest.index(after: nl)...])
          if let l = WhisperSetup.line(line) { self?.got(l, m, p) }
        }
      }
    }
    out.fileHandleForReading.readabilityHandler = { h in feed(h.availableData) }
    p.terminationHandler = { [weak self] q in
      out.fileHandleForReading.readabilityHandler = nil
      feed(out.fileHandleForReading.readDataToEndOfFile()) // the last lines, before the end is judged below
      DispatchQueue.main.async {
        guard let self, self.getting === q else { return }
        self.getting = nil
        switch self.setup.job { // ended before it said ready or why it failed
        case .downloading?, .checking?: self.setup.job = .failed(m, why: "The download stopped."); self.changed()
        default: break
        }
      }
    }
    do { try p.run(); getting = p } catch { setup.job = .failed(m, why: "Whisper is not in this app."); changed() }
  }

  private func got(_ l: WhisperSetup.Line, _ m: WhisperModel, _ p: Process) {
    guard getting === p else { return }
    setup.apply(l, for: m)
    if case .ready = l {
      for other in WhisperModel.allCases where other != m { try? FileManager.default.removeItem(at: Self.home(other)) }
      save()
    }
    changed()
  }

  /// Cancel a running download (the helper stops and its partial files go), or forget a failed one.
  func cancel() {
    guard let job = setup.job else { return }
    getting?.terminate()
    getting = nil
    let m: WhisperModel
    switch job { case .downloading(let x, _), .checking(let x), .failed(let x, _): m = x }
    if m != setup.model { try? FileManager.default.removeItem(at: Self.home(m)) }
    setup.job = nil
    changed()
  }

  private func save() {
    d.set(setup.on, forKey: "whisper.on")
    d.set(setup.model?.rawValue, forKey: "whisper.model")
    d.set(setup.folder, forKey: "whisper.folder")
  }
}
