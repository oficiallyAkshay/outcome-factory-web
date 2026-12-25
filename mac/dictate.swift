// Dictation for the page's answer and new-goal boxes: speech to text on this Mac, never sent anywhere. With Whisper on in Voice
// settings and its model on the Mac (whisper.swift), the of-whisper helper turns the microphone's audio into text. Otherwise, on
// macOS 26 and later it uses SpeechAnalyzer with SpeechTranscriber when the model for the language is already on the Mac (on device by design). Otherwise it
// uses SFSpeechRecognizer with requiresOnDeviceRecognition = true (macOS 13 and later). Apple's speech downloads nothing. The choice and the
// text are DictationPlan in core.swift. Each update goes to the page as { state, text?, error? } through window.ofDictate:
// listening, text (the whole text heard so far), end; or denied (error mic or speech) and error (nospeech, unavailable, failed).
// Every method runs on the main thread; the audio tap and the recognizer's callbacks hop back to it.
// With record set, the same session is a voice note: the microphone's audio is also written to an m4a file (VoiceRecorder), each
// buffer's loudness goes to the page as { state: level, level }, the stop sends { state: stopped }, and the end sends the
// transcript with the file (VoiceNote.ending in core.swift). The file is read into the message and deleted.
import AVFoundation
import Speech

final class Dictation {
  private let emit: ([String: Any]) -> Void
  private let record: Bool
  private var recorder: VoiceRecorder?
  private var test: VoiceTestSource? // test mode (core.swift): a recorded file stands in for the microphone
  private let whisperFolder: () -> String?
  private var whisper: Process?
  private let audio = AVAudioEngine()
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private var task: SFSpeechRecognitionTask?
  private var finishAnalyzer: (() -> Void)?
  private var session = 0
  private var heard = ""
  private var running = false

  init(record: Bool = false, whisperFolder: @escaping () -> String? = { nil }, emit: @escaping ([String: Any]) -> Void) {
    self.record = record; self.whisperFolder = whisperFolder; self.emit = emit
  }

  /// on: start; off: stop and send what was heard (keep), or drop the session and its audio (keep false, a voice note's Cancel).
  func set(_ on: Bool, keep: Bool = true) {
    if on { return start() }
    if !keep { return cancel() }
    if record && running { emit(["state": "stopped"]) }
    let testNote = running && test != nil
    stop()
    if testNote { ended(session) }
  }

  private func send(_ m: [String: Any], _ id: Int) { if id == session { emit(m) } }

  private func start() {
    cancel()
    session += 1
    let id = session
    heard = ""
    if record, let t = VoiceTestSource.load() { // test mode: no microphone, no speech engine, no permission
      test = t; running = true
      send(["state": "listening"], id)
      return send(["state": "level", "level": t.levels[0]], id)
    }
    Task { @MainActor in
      guard await Self.micAllowed() else { return self.send(["state": "denied", "error": "mic"], id) }
      if id == self.session, !self.record, let folder = self.whisperFolder(), DictationPlan.engine(whisper: true, analyzerReady: false, recognizerOnDevice: false) == .whisper {
        return self.startWhisper(folder, id) // Whisper needs the microphone only
      }
      guard await Self.speechAllowed() else { return self.send(["state": "denied", "error": "speech"], id) }
      guard id == self.session else { return }
      var analyzerReady = false
      if #available(macOS 26, *) { analyzerReady = await self.startAnalyzer(id) }
      if analyzerReady || id != self.session { return }
      let rec = SFSpeechRecognizer(locale: Locale.current) ?? SFSpeechRecognizer()
      let onDevice = rec.map { $0.isAvailable && $0.supportsOnDeviceRecognition } ?? false
      guard let rec, DictationPlan.engine(analyzerReady: false, recognizerOnDevice: onDevice) == .recognizer else {
        return self.send(["state": "error", "error": "unavailable"], id)
      }
      self.startRecognizer(rec, id)
    }
  }

  /// The mic button again: the audio stops, the recognizer sends its last words, then the session ends.
  func stop() {
    guard running else { return }
    running = false
    audio.inputNode.removeTap(onBus: 0)
    audio.stop()
    request?.endAudio()
    request = nil
    try? (whisper?.standardInput as? Pipe)?.fileHandleForWriting.close() // the helper sends its last text, then ends
    finishAnalyzer?()
    finishAnalyzer = nil
  }

  /// A new start, or the page went away: drop the session with no last word.
  private func cancel() {
    stop()
    task?.cancel()
    task = nil
    recorder?.discard()
    recorder = nil
    test = nil
    whisper?.terminate()
    whisper = nil
    session += 1
  }

  private func ended(_ id: Int) {
    guard id == session else { return }
    stop()
    task = nil
    whisper = nil
    if let t = test {
      test = nil
      emit(VoiceNote.ending(heard: t.transcript, audio: t.audio, seconds: t.seconds, levels: t.levels))
    } else if record {
      let r = recorder
      recorder = nil
      emit(VoiceNote.ending(heard: heard, audio: r?.finish(), seconds: r?.seconds ?? 0, levels: r?.levels ?? []))
    } else {
      emit(DictationPlan.ending(heard: heard))
    }
    session += 1
  }

  private func got(_ id: Int, _ text: String) {
    guard id == session, !text.isEmpty else { return }
    heard = text
    emit(["state": "text", "text": text])
  }

  // ---- Whisper: the of-whisper helper reads the microphone's audio and prints what it heard ----

  @MainActor private func startWhisper(_ folder: String, _ id: Int) {
    let node = audio.inputNode, natural = node.outputFormat(forBus: 0)
    guard let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16_000, channels: 1, interleaved: false),
          let converter = AVAudioConverter(from: natural, to: format) else { return send(["state": "error", "error": "failed"], id) }
    signal(SIGPIPE, SIG_IGN) // a helper that ended early fails the write below, never the app
    let p = Process(), input = Pipe(), out = Pipe()
    p.executableURL = Whisper.helper
    p.arguments = ["listen", folder]
    p.standardInput = input
    p.standardOutput = out
    p.standardError = FileHandle.nullDevice
    var rest = "", over = false // touched on the main thread only
    let feed: (Data) -> Void = { [weak self] data in
      DispatchQueue.main.async {
        rest += String(decoding: data, as: UTF8.self)
        while let nl = rest.firstIndex(of: "\n") {
          let line = String(rest[..<nl]); rest = String(rest[rest.index(after: nl)...])
          switch WhisperSetup.line(line) {
          case .text(let t)?: self?.got(id, t)
          case .end?, .failed?: if !over { over = true; self?.ended(id) }
          default: break
          }
        }
      }
    }
    out.fileHandleForReading.readabilityHandler = { h in feed(h.availableData) }
    p.terminationHandler = { [weak self] _ in
      out.fileHandleForReading.readabilityHandler = nil
      feed(out.fileHandleForReading.readDataToEndOfFile())
      DispatchQueue.main.async { if !over { over = true; self?.ended(id) } }
    }
    let writer = input.fileHandleForWriting
    node.installTap(onBus: 0, bufferSize: 4096, format: natural) { buffer, _ in
      guard let b = Self.converted(buffer, converter, format), let ch = b.floatChannelData else { return }
      try? writer.write(contentsOf: Data(bytes: ch[0], count: Int(b.frameLength) * MemoryLayout<Float>.size))
    }
    audio.prepare()
    do { try p.run(); try audio.start() } catch {
      node.removeTap(onBus: 0)
      p.terminate()
      return send(["state": "error", "error": "failed"], id)
    }
    whisper = p
    running = true
    send(["state": "listening"], id)
  }

  // ---- macOS 13 and later: SFSpeechRecognizer, on device only ----

  @MainActor private func startRecognizer(_ rec: SFSpeechRecognizer, _ id: Int) {
    let req = SFSpeechAudioBufferRecognitionRequest()
    req.shouldReportPartialResults = true
    req.requiresOnDeviceRecognition = true // the audio never leaves the Mac
    let node = audio.inputNode
    guard tap(node, node.outputFormat(forBus: 0), id, Self.feed(req)) else { return send(["state": "error", "error": "failed"], id) }
    audio.prepare()
    do { try audio.start() } catch {
      node.removeTap(onBus: 0)
      return send(["state": "error", "error": "failed"], id)
    }
    request = req
    running = true
    send(["state": "listening"], id)
    task = rec.recognitionTask(with: req, resultHandler: Self.results { [weak self] text, done in
      DispatchQueue.main.async {
        if let text { self?.got(id, text) }
        if done { self?.ended(id) }
      }
    })
  }

  /// The microphone's tap: the buffers go to the speech engine, and for a voice note also into its file, each one's level to the page.
  private func tap(_ node: AVAudioInputNode, _ format: AVAudioFormat, _ id: Int, _ base: @escaping AVAudioNodeTapBlock) -> Bool {
    var block = base
    if record {
      guard let r = VoiceRecorder(format: format) else { return false }
      recorder = r
      block = { [weak self] buffer, when in
        base(buffer, when)
        let level = r.write(buffer)
        DispatchQueue.main.async { self?.send(["state": "level", "level": level], id) }
      }
    }
    node.installTap(onBus: 0, bufferSize: 4096, format: format, block: block)
    return true
  }

  private static func feed(_ req: SFSpeechAudioBufferRecognitionRequest) -> AVAudioNodeTapBlock { { buffer, _ in req.append(buffer) } }
  private static func results(_ f: @escaping (String?, Bool) -> Void) -> (SFSpeechRecognitionResult?, Error?) -> Void {
    { result, error in f(result?.bestTranscription.formattedString, error != nil || result?.isFinal == true) }
  }

  // ---- macOS 26 and later: SpeechAnalyzer with SpeechTranscriber, its model already on the Mac ----

  /// False when it cannot run here (no model for the language on the Mac, no audio format): the recognizer takes over.
  @available(macOS 26, *)
  @MainActor private func startAnalyzer(_ id: Int) async -> Bool {
    guard SpeechTranscriber.isAvailable, let locale = await SpeechTranscriber.supportedLocale(equivalentTo: Locale.current) else { return false }
    let transcriber = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [.volatileResults], attributeOptions: [])
    guard await AssetInventory.status(forModules: [transcriber]) == .installed, // never a download
          let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber]) else { return false }
    let node = audio.inputNode, natural = node.outputFormat(forBus: 0)
    guard let converter = AVAudioConverter(from: natural, to: format) else { return false }
    let analyzer = SpeechAnalyzer(modules: [transcriber])
    let (input, feed) = AsyncStream<AnalyzerInput>.makeStream()
    guard tap(node, natural, id, Self.feed(feed, converter, format)) else { feed.finish(); return false }
    audio.prepare()
    do { try audio.start(); try await analyzer.start(inputSequence: input) } catch {
      node.removeTap(onBus: 0)
      audio.stop()
      feed.finish()
      recorder?.discard()
      recorder = nil
      return false
    }
    guard id == session else { feed.finish(); await analyzer.cancelAndFinishNow(); return true }
    running = true
    send(["state": "listening"], id)
    let words = Task { @MainActor [weak self] in
      var text = DictationPlan.Heard()
      do { for try await r in transcriber.results { self?.got(id, text.add(String(r.text.characters), final: r.isFinal)) } } catch {}
    }
    finishAnalyzer = { [weak self] in
      feed.finish()
      Task { @MainActor in
        try? await analyzer.finalizeAndFinishThroughEndOfInput()
        _ = await words.result
        self?.ended(id)
      }
    }
    return true
  }

  @available(macOS 26, *)
  private static func feed(_ feed: AsyncStream<AnalyzerInput>.Continuation, _ converter: AVAudioConverter, _ format: AVAudioFormat) -> AVAudioNodeTapBlock {
    { buffer, _ in if let out = converted(buffer, converter, format) { feed.yield(AnalyzerInput(buffer: out)) } }
  }

  /// The microphone's buffer in the format the analyzer takes.
  private static func converted(_ buffer: AVAudioPCMBuffer, _ converter: AVAudioConverter, _ format: AVAudioFormat) -> AVAudioPCMBuffer? {
    if buffer.format == format { return buffer }
    let frames = AVAudioFrameCount(Double(buffer.frameLength) * format.sampleRate / buffer.format.sampleRate) + 1
    guard let out = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames) else { return nil }
    var given = false
    var error: NSError?
    converter.convert(to: out, error: &error) { _, status in
      if given { status.pointee = .noDataNow; return nil }
      given = true
      status.pointee = .haveData
      return buffer
    }
    return error == nil && out.frameLength > 0 ? out : nil
  }

  // ---- Permissions: each asked the first time the mic is used ----

  private static func micAllowed() async -> Bool {
    switch AVCaptureDevice.authorizationStatus(for: .audio) {
    case .authorized: return true
    case .notDetermined: return await AVCaptureDevice.requestAccess(for: .audio)
    default: return false
    }
  }

  private static func speechAllowed() async -> Bool {
    switch SFSpeechRecognizer.authorizationStatus() {
    case .authorized: return true
    case .notDetermined: return await withCheckedContinuation { c in SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0 == .authorized) } }
    default: return false
    }
  }
}

/// A voice note's audio: the microphone's buffers written as AAC into an m4a file in the temporary folder, with each buffer's level.
/// write runs on the audio thread; finish and discard run on the main thread once the tap is gone.
final class VoiceRecorder {
  private let url = FileManager.default.temporaryDirectory.appendingPathComponent("of-voice-\(UUID().uuidString).m4a")
  private var file: AVAudioFile?
  private let rate: Double
  private var frames: AVAudioFramePosition = 0
  private(set) var levels: [Double] = []

  init?(format: AVAudioFormat) {
    rate = format.sampleRate
    let settings: [String: Any] = [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: format.sampleRate, AVNumberOfChannelsKey: min(2, Int(format.channelCount)), AVEncoderBitRateKey: 64_000]
    guard let f = try? AVAudioFile(forWriting: url, settings: settings, commonFormat: format.commonFormat, interleaved: format.isInterleaved) else { return nil }
    file = f
  }
  var seconds: Double { rate > 0 ? Double(frames) / rate : 0 }

  /// Writes one buffer; returns its level, 0 to 1.
  func write(_ buffer: AVAudioPCMBuffer) -> Double {
    try? file?.write(from: buffer)
    frames += AVAudioFramePosition(buffer.frameLength)
    let level = VoiceNote.level(rms: Self.rms(buffer))
    levels.append(level)
    return level
  }
  /// Closes the file and returns its bytes; the file is deleted.
  func finish() -> Data? {
    file = nil // the file is written out when it is released
    defer { discard() }
    return try? Data(contentsOf: url)
  }
  func discard() { file = nil; try? FileManager.default.removeItem(at: url) }

  private static func rms(_ b: AVAudioPCMBuffer) -> Float {
    guard let ch = b.floatChannelData, b.frameLength > 0 else { return 0 }
    let n = Int(b.frameLength)
    var sum: Float = 0
    for i in 0..<n { sum += ch[0][i] * ch[0][i] }
    return (sum / Float(n)).squareRoot()
  }
}
