// Outcome Factory for macOS: a native window around the engine's web front end, plus a menu bar status item.
// - The title bar is hidden; the traffic lights sit over the page's own bar, and the window drags from that bar.
// - Cmd-R reads the engine again, Shift-Cmd-R reloads the page, Cmd-1 to Cmd-5 switch views, Cmd-N starts a new outcome, Cmd-F filters, Cmd-, opens settings.
// - Cmd-plus, Cmd-minus and Cmd-0 make the window and the setup guide larger, smaller and normal (PageZoom in core.swift); the size is kept.
// - When the engine is not running, the app starts it with a command you can change in Settings (it stops only what it started).
// - The menu bar item (statusitem.swift) shows the engine state, the counts and the questions that wait for you; it reads
//   the engine every 5 seconds (monitor.swift), and the same read drives the notifications (notify.swift) and the metrics.
// - The first start opens the setup guide (onboarding.swift); Settings (settings.swift) opens it again.
// - Updates (update.swift): a signed, notarized build from the latest release replaces the app and relaunches it.
// Dark only. The window remembers its size and place.
import Cocoa
import WebKit

let bgColor = NSColor(srgbRed: 0.106, green: 0.106, blue: 0.11, alpha: 1) // --win in web/app.css
let barHeight: CGFloat = 48                                                   // the bar height in web/app.css

// ---- The web view: drags the window from the page bar, except over its controls -----------------------------

final class PageView: WKWebView {
  var controls: [CGRect] = []   // in page coordinates (top-left origin), sent by the page
  var dragHeight: CGFloat = barHeight

  override func mouseDown(with event: NSEvent) {
    let p = convert(event.locationInWindow, from: nil), z = pageZoom // the page's rects are in its own pixels: zoom scales them
    let top = CGPoint(x: p.x / z, y: (isFlipped ? p.y : bounds.height - p.y) / z)
    if top.y < dragHeight, !controls.contains(where: { $0.insetBy(dx: -2, dy: -2).contains(top) }) {
      if event.clickCount == 2 { window?.performZoom(nil) } else { window?.performDrag(with: event) }
      return
    }
    super.mouseDown(with: event)
  }
}

// ---- The engine: probe it, and start it when it is down --------------------------------------------------

final class Engine {
  private(set) var process: Process?
  /// Where engine.log ended when the app started the engine; nil for an engine the app adopted.
  private var logStart: UInt64?
  var leaveRunning = false // set when the app quits for an update: the engine keeps running and the new app adopts it
  var log: URL { Consent.logs().appendingPathComponent("engine.log") }
  /// The engine's log changed within `seconds`: a process that still writes is slow, not dead.
  func logMoved(within seconds: TimeInterval) -> Bool {
    guard let m = (try? FileManager.default.attributesOfItem(atPath: log.path))?[.modificationDate] as? Date else { return false }
    return Date().timeIntervalSince(m) < seconds
  }

  /// Where a running engine says it is (engine.json). Older engines write nothing.
  static var fileURL: URL { Consent.home().appendingPathComponent("engine.json") } // the engine's home: OF_HOME moves it

  /// Finds the engine that already runs, before the app starts one: the one engine.json names, else the saved port,
  /// else the port in the engine's own settings. On a hit, the saved port becomes that port (Settings shows the truth)
  /// and `done(true)` follows; `done(false)` means nothing answers anywhere the app knows of. It never stops an engine.
  func discover(_ done: @escaping (Bool) -> Void) {
    let file = (try? Data(contentsOf: Self.fileURL)).flatMap { EngineFile($0) }
    let alive = file.map { f -> Bool in kill(pid_t(f.pid), 0) == 0 || errno == EPERM } ?? false
    let config = EngineChoice.configPort(try? Data(contentsOf: URL(fileURLWithPath: Settings.configPath)))
    let saved = Settings.port
    let ports = EngineChoice.candidates(file: alive ? file : nil, saved: saved, config: config)
    var answering = Set<Int>()
    let group = DispatchGroup()
    for p in ports { group.enter(); probe(port: p) { if $0 { answering.insert(p) }; group.leave() } }
    group.notify(queue: .main) {
      let age = (try? FileManager.default.attributesOfItem(atPath: Self.fileURL.path))?[.modificationDate].flatMap { $0 as? Date }.map { Date().timeIntervalSince($0) }
      let choice = EngineChoice.choose(file: alive ? file : nil, pidAlive: alive, answering: answering, saved: saved, config: config,
                                       fresh: age.map { $0 < EngineChoice.freshLimit } ?? false)
      guard case .use(let p) = choice else { return done(false) }
      if p != Settings.port { Settings.d.set(p, forKey: "port") }
      done(true)
    }
  }

  func probe(_ done: @escaping (Bool) -> Void) { probe(port: Settings.port, done) }
  /// The route only the engine answers, never a read the front process answers: a hung engine behind a front process that still
  /// answers fails it, so it is restarted. An older engine answers it 404 or 405, and is judged by the read it always had.
  static let selfRoute = "api/engine/alive"
  static func judge(selfCode: Int?) -> Bool? { // nil: ask the older read
    switch selfCode { case 200?: return true; case 404?, 405?: return nil; default: return false }
  }
  func probe(port: Int, _ done: @escaping (Bool) -> Void) {
    func ask(_ path: String, _ next: @escaping (Int?) -> Void) {
      var req = URLRequest(url: URL(string: "http://127.0.0.1:\(port)/\(path)")!, timeoutInterval: 2)
      req.cachePolicy = .reloadIgnoringLocalCacheData
      req.engineAuth()
      URLSession.shared.dataTask(with: req) { _, res, _ in next((res as? HTTPURLResponse)?.statusCode) }.resume()
    }
    ask(Self.selfRoute) { selfCode in
      if let verdict = Self.judge(selfCode: selfCode) { return DispatchQueue.main.async { done(verdict) } }
      ask("api/lanes") { code in DispatchQueue.main.async { done(code == 200) } }
    }
  }

  var running: Bool { process?.isRunning == true }

  /// The engine process the app looks after: the one it started, else the one engine.json names while it runs and was
  /// started by an app (OF_SUPERVISED), so a pid that another process reused is never touched.
  var pid: pid_t? {
    if let p = process { return p.isRunning ? p.processIdentifier : nil }
    guard let f = (try? Data(contentsOf: Self.fileURL)).flatMap({ EngineFile($0) }), kill(pid_t(f.pid), 0) == 0,
          EngineStart.environment(pid: Int32(f.pid))?["OF_SUPERVISED"] == "1" else { return nil }
    return pid_t(f.pid)
  }

  private var starting = false
  private var startingSince: Date?
  private var startGen = 0 // a start that hung and was passed by a newer one must not undo the newer one
  private var stopping = false
  private var relaunch = false // the app ended an engine that did not answer: start it again once it is gone
  /// What the last start left behind, for the problem screen.
  private(set) var lastExit: Int32?
  private(set) var startedAt: Date?
  private(set) var crashes: [Date] = []
  private(set) var healing: String?
  private var restartTimer: DispatchWorkItem?
  private var shortRun = 0
  private var adoption = Health.Adoption()
  /// Fed each health read: an engine that answers ends the wait for an adopted one.
  func noteAnswer(up: Bool) { if up && adoption.since != nil { adoption.answered(); Update.log("the engine it took over answers", as: "engine") } }
  /// Called on the main queue whenever the state above changes.
  var onChange: () -> Void = {}

  /// Starts the engine in a login shell: the engine inside the app, or the command in Settings when the person wrote one.
  /// Fetches a missing engine or Node first, with no question. Answers on the main queue with an error text or nil.
  func start(_ done: @escaping (String?) -> Void) {
    if running { return done(nil) }
    if adoption.holds() { return done(nil) } // another engine runs and is busy: wait for it, start none
    if Health.startBlocked(starting: starting, since: startingSince, fetching: healing != nil) { return done(nil) }
    if starting { Update.log("an earlier start has hung for more than \(Int(Health.startLimit(fetching: healing != nil))) s; starting again", as: "engine") }
    starting = true; startingSince = Date(); startGen += 1
    let gen = startGen
    Update.log("starting the engine", as: "engine")
    Task {
      let needs = await Runtime.missing()
      if needs != nil { await MainActor.run { self.healing = needs == "engine" ? "Getting the engine…" : "Getting Node.js ready…"; self.onChange() } }
      let failed = needs == nil ? nil : await Runtime.heal()
      let cmd = await Runtime.serveCommand()
      await MainActor.run {
        guard gen == self.startGen else { return done(nil) }
        self.starting = false; self.startingSince = nil; self.healing = nil
        if let failed { Update.log("the engine did not start: \(failed)", as: "engine"); self.onChange(); return done(failed) }
        done(self.launch(cmd)); self.onChange()
      }
    }
  }

  private func launch(_ cmd: String) -> String? {
    if running { return nil }
    EngineLog.rotate(log) // over 10 MB: the older file takes it; a failure never stops the start
    logStart = EngineLog.size(log) // the problem screen reads only from here on
    let p = Process()
    p.executableURL = URL(fileURLWithPath: "/bin/zsh")
    p.arguments = ["-lc", "exec \(cmd)"] // GitHub Issues: with no GITHUB_TOKEN the engine reads the gh sign-in itself
    p.currentDirectoryURL = URL(fileURLWithPath: (Settings.engineFolder as NSString).expandingTildeInPath)
    let h = EngineLog.open(log) // appends; created only when missing
    if let h { p.standardOutput = h; p.standardError = h }
    p.environment = startEnv()
    p.terminationHandler = { [weak self] done in
      let signal = done.terminationReason == .uncaughtSignal
      DispatchQueue.main.async { self?.exited(done.terminationStatus, signal: signal, ended: done.processIdentifier) } }
    do { try p.run() } catch {
      Update.log("the engine did not start: \(error.localizedDescription)", as: "engine")
      return "Outcome Factory could not start: \(error.localizedDescription)" }
    Update.log("engine started, process \(p.processIdentifier)", as: "engine")
    try? h?.write(contentsOf: Data(EngineLog.startLine(at: Date(), version: Updater.current, pid: p.processIdentifier).utf8))
    process = p; lastExit = nil; startedAt = Date(); stopping = false
    return nil
  }

  /// The settings this app gives the engine at its start.
  func startEnv() -> [String: String] {
    var env = ProcessInfo.processInfo.environment; env["OF_SUPERVISED"] = "1"
    env["OF_UPDATE_AUTO"] = Settings.updates ? "1" : "0" // the engine's own switch follows the app's
    env.merge(Telemetry.engineEnv(key: Usage.key, host: Usage.host, appVersion: Updater.current)) { _, app in app } // its faults reach PostHog
    if !Runtime.hasCustomCommand { env["OF_ENGINE_HOME"] = Runtime.engineHome } // the engine updates itself under it
    return env
  }

  /// True while an adopted engine hands its jobs over and ends: nothing starts a new engine until it is gone.
  private(set) var handingOver = false
  private var startChecked = false

  /// An engine this app adopted (after its own update) keeps the settings the old app gave it. When they differ from
  /// startEnv (EngineStart.keys), the engine is asked to restart the way an engine update does: its jobs are handed over,
  /// not stopped. When the old process is gone, `then` runs, and the app starts the engine with its own settings.
  /// Once per app start. An engine that does not know the call (404) is kept as before.
  func restartIfStale(_ then: @escaping () -> Void) {
    guard !startChecked, process == nil, Settings.startEngine else { return }
    startChecked = true
    guard let f = (try? Data(contentsOf: Self.fileURL)).flatMap({ EngineFile($0) }),
          EngineStart.needsRestart(running: EngineStart.environment(pid: Int32(f.pid)), wanted: startEnv()) else { return }
    var req = URLRequest(url: URL(string: "http://127.0.0.1:\(f.port)/api/engine/restart")!, timeoutInterval: 5)
    req.httpMethod = "POST"
    req.engineAuth()
    URLSession.shared.dataTask(with: req) { _, res, _ in
      let code = (res as? HTTPURLResponse)?.statusCode ?? 0
      DispatchQueue.main.async {
        guard (200..<300).contains(code) else { return Update.log("adopted engine has other start settings; restart answered \(code), kept") }
        Update.log("adopted engine has other start settings; restarting it, jobs handed over")
        self.handingOver = true
        self.waitForEnd(pid: pid_t(f.pid), until: Date().addingTimeInterval(90), then)
      }
    }.resume()
  }

  /// Restarts an engine that runs but does not answer (Unanswered): first the engine's own restart call, which hands its
  /// jobs over; when that gets no answer, the engine process alone is ended, and its jobs keep running in their own groups.
  /// Then the engine starts again: a process the app started through its exit handler, an adopted one through `then`.
  func restartUnanswered(pid: pid_t, port: Int, _ then: @escaping () -> Void) {
    handingOver = true
    var req = URLRequest(url: URL(string: "http://127.0.0.1:\(port)/api/engine/restart")!, timeoutInterval: 3)
    req.httpMethod = "POST"
    req.engineAuth()
    URLSession.shared.dataTask(with: req) { _, res, _ in
      let code = (res as? HTTPURLResponse)?.statusCode ?? 0
      DispatchQueue.main.async {
        let owned = self.process?.processIdentifier == pid
        if !(200..<300).contains(code) {
          if owned { self.stopping = true; self.relaunch = true }
          _ = Unanswered.end(pid)
        }
        self.waitForEnd(pid: pid, until: Date().addingTimeInterval(70)) { [weak self] in
          if kill(pid, 0) == 0 { if owned { self?.stopping = true; self?.relaunch = true }; _ = Unanswered.end(pid) } // its own hand-over did not end it
          then()
        }
      }
    }.resume()
  }

  /// Waits for the old engine process to end (its stop is bounded at 60 seconds), then runs `then`.
  private func waitForEnd(pid: pid_t, until: Date, _ then: @escaping () -> Void) {
    if kill(pid, 0) == 0 && Date() < until {
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in self?.waitForEnd(pid: pid, until: until, then) }
      return
    }
    handingOver = false
    then()
  }

  /// The engine process the app started ended. Each end is one line in the app log with its code and what the app does about it
  /// (Health.endDecision): a normal stop or exit 75 starts it again at once, any other end after a growing wait, up to five in five minutes.
  private func exited(_ code: Int32, signal: Bool = false, ended: Int32? = nil) {
    let lived = startedAt.map { Date().timeIntervalSince($0) }
    shortRun = Health.nextShortRun(previous: shortRun, lived: lived)
    // Another engine holds the lock: engine.json names a live process that is not the one that just ended.
    let other = (try? Data(contentsOf: Self.fileURL)).flatMap { EngineFile($0) }.map { $0.pid != Int(ended ?? 0) && (kill(pid_t($0.pid), 0) == 0 || errno == EPERM) } ?? false
    let d = Health.endDecision(code: code, signal: signal, stopping: stopping, leaveRunning: leaveRunning, crashes: crashes, shortRun: shortRun, otherRuns: other)
    Update.log(d.line, as: "engine")
    let wasStopping = stopping; stopping = false
    if wasStopping || leaveRunning {
      if relaunch && !leaveRunning { relaunch = false; start { _ in } }
      return
    }
    if d.action == .adopt { lastExit = nil; adoption.begin(); onChange(); return }
    if d.crash {
      lastExit = code; crashes.append(Date())
      if case .start = d.action { AppFaults.shared.report("engine_crash", .swift(#fileID, #line, #function, type: "Engine"), ["exit_code": max(0, code)]) }
    } else { lastExit = nil }
    if case .start(let after) = d.action {
      if after == 0 { start { _ in } }
      else {
        let w = DispatchWorkItem { [weak self] in self?.start { _ in } }
        restartTimer = w
        DispatchQueue.main.asyncAfter(deadline: .now() + after, execute: w)
      }
    }
    onChange()
  }

  /// Stops and starts it again, and forgets earlier crashes.
  func restart(_ done: @escaping (String?) -> Void) {
    restartTimer?.cancel(); crashes = []; lastExit = nil; shortRun = 0; adoption.answered()
    if running { stopping = true; process?.terminate(); process?.waitForEnd() }
    start(done)
  }

  /// The end of the log, read without loading all of it.
  func logText(_ bytes: Int = 16_000) -> String { EngineLog.read(log, from: logStart, bytes: bytes) }

  /// On the health check: rotates a log over 10 MB. The current start then reads from the top of the emptied file.
  func rotateLog() { if EngineLog.rotate(log) { logStart = 0 } }

  func stop() { if running && !leaveRunning { stopping = true; process?.terminate() } }
}

// ---- The app -----------------------------------------------------------------------------------------------

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandler, NSWindowDelegate {
  var window: NSWindow!
  var web: PageView!
  let engine = Engine()
  var status: StatusItem!
  let settings = SettingsWindow()
  let monitor = Monitor()
  var unanswered = Unanswered()
  let notifier = Notifier()
  let updater = Updater()
  let onboarding = Onboarding()
  let page = AppPage()
  var pendingRoute: String?
  var retry: DispatchWorkItem?
  var pageUp = false
  var pageLoadedAt = Date()
  var startError: String?
  var pageWaiting = false               // a newer page is in place; show it when the window is not in use
  var pageWatch: DispatchWorkItem?
  var pendingUpdate: UpdateShow?        // the update window to show once the front end is up
  lazy var whisper = Whisper { [weak self] in self?.sendWhisper() } // Voice settings: Whisper, off until set up
  lazy var dictation = Dictation(whisperFolder: { [weak self] in self?.whisper.readyFolder }) { [weak self] m in self?.sendDictate(m) } // the mic of the answer and new-goal boxes
  lazy var voice = Dictation(record: true) { [weak self] m in self?.sendVoice(m) } // their voice notes: m4a with its transcript

  @objc func checkForUpdates() { updater.checkNow() }

  func applicationDidFinishLaunching(_ note: Notification) {
    Settings.register()
    Usage.syncConsent() // the consent file the engine reads: usage sharing on or off, and the one install id
    Usage.track("app_opened")
    AppFaults.start() // the last launch's crash, if any, then the watchdog
    NSApp.appearance = NSAppearance(named: .darkAqua)

    let config = WKWebViewConfiguration()
    config.userContentController.add(self, name: "of")
    AppFaults.watch(config.userContentController, handler: self) // the page's uncaught errors and alerts
    // The page asks the app to save a file (a question's report): a web view downloads nothing by itself.
    config.userContentController.addUserScript(WKUserScript(source: "window.ofSaves = true", injectionTime: .atDocumentStart, forMainFrameOnly: true))
    // The light read (closed tickets as short rows) is on only while the guard holds a passed trial record (scripts/window-guard.mjs).
    if Settings.shortClosed { config.userContentController.addUserScript(WKUserScript(source: "window.ofLight = true", injectionTime: .atDocumentStart, forMainFrameOnly: true)) }
    // The + menu of the answer and goal boxes can grab a screen region (Grab in core.swift).
    config.userContentController.addUserScript(WKUserScript(source: "window.ofGrabs = true", injectionTime: .atDocumentStart, forMainFrameOnly: true))
    // The page shows the mic in the answer and new-goal boxes: the app turns speech into text on this Mac (dictate.swift).
    config.userContentController.addUserScript(WKUserScript(source: "window.ofDictates = true", injectionTime: .atDocumentStart, forMainFrameOnly: true))
    // The page shows the wave tool there too: the app records a voice note and writes its transcript (dictate.swift, record).
    config.userContentController.addUserScript(WKUserScript(source: "window.ofVoiceNotes = true", injectionTime: .atDocumentStart, forMainFrameOnly: true))
    config.setURLSchemeHandler(page, forURLScheme: AppPage.scheme)
    web = PageView(frame: .zero, configuration: config)
    web.navigationDelegate = self
    web.setValue(false, forKey: "drawsBackground") // no white flash before the page paints
    web.allowsMagnification = true
    web.pageZoom = Settings.pageZoom

    window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1360, height: 860),
                      styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
    window.title = "Outcome Factory"
    window.titleVisibility = .hidden
    window.titlebarAppearsTransparent = true
    window.backgroundColor = bgColor
    window.minSize = NSSize(width: 420, height: 360)
    window.contentView = web
    window.delegate = self
    window.isReleasedWhenClosed = false
    window.setFrameAutosaveName("OutcomeFactoryMain")
    if !window.setFrameUsingName("OutcomeFactoryMain") { window.center() }
    window.makeKeyAndOrderFront(nil)
    placeTrafficLights()

    buildMenu()
    status = StatusItem(app: self)
    settings.onSave = { [weak self] in self?.settingsChanged() }
    settings.onOnboarding = { [weak self] in self?.onboarding.open() }
    settings.onReplay = { [weak self] in self?.onboarding.open(replay: true) }
    settings.updater = updater; settings.notifier = notifier
    onboarding.app = self
    engine.onChange = { [weak self] in if self?.pageUp == false { self?.showDown() } }
    notifier.onOpen = { [weak self] route in
      if route == Updater.installRoute { self?.showWindow(); self?.updater.checkNow(); return }
      Usage.track("notification_opened", ["page": route?.split(separator: "/").dropFirst().first.map(String.init) ?? "window"]); if let route { self?.openRoute(route) } else { self?.showWindow() } }
    notifier.start()
    monitor.onRead = { [weak self] r in
      self?.status.show(r.board)
      if let self, Health.shouldRevive(up: r.snapshot.up, downFor: self.monitor.downFor, running: self.engine.running, lastExit: self.engine.lastExit,
                                       startError: self.startError, startEngine: Settings.startEngine) { self.connect() }
      self?.engine.noteAnswer(up: r.snapshot.up)
      self?.checkUnanswered(up: r.snapshot.up)
      self?.reviveGone(r.snapshot)
      for n in r.notes { self?.notifier.post(n) }
      if r.sharing { Usage.sendIfDue(r.snapshot) }
    }
    connect()
    Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in self?.monitor.read() }
    Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in self?.engine.rotateLog() }
    Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in self?.recycleIfIdle() }
    monitor.read()
    monitor.watch()
    if Onboarding.dryRun && ProcessInfo.processInfo.arguments.contains("--replay") { settings.onReplay?() } // debug: Settings › Replay the introduction
    else if !Settings.onboarded || ProcessInfo.processInfo.arguments.contains("--onboarding") { onboarding.open() }
    if CleanData.active { CleanData.report(shown: onboarding.window?.isVisible ?? false) }
    updater.willRelaunch = { [weak self] in self?.engine.leaveRunning = true }
    updater.pageChanged = { [weak self] in
      guard let self else { return }
      self.pageWaiting = true
      if !self.window.isKeyWindow { self.reloadPage() } // not under the person's hands: typed text would be lost
    }
    updater.post = { [weak self] n in self?.notifier.post(n) }
    updater.show = { [weak self] u in self?.showUpdate(u) }
    updater.front = { [weak self] in self?.showWindow() }
    monitor.onEngineVersion = { [weak self] v in self?.updater.engineSeen(v) }
    updater.announceLaunch()
    // A preview copy (its own bundle id and settings) can be told never to look for updates: `defaults write <id> updates.never -bool true`.
    if !Settings.d.bool(forKey: "updates.never") { updater.schedule() }
    NSApp.activate(ignoringOtherApps: true)
  }

  // The traffic lights, centred in the page bar (the default title bar is 28 points; the page bar is 48).
  func placeTrafficLights() {
    guard let close = window.standardWindowButton(.closeButton), let bar = close.superview, let container = bar.superview else { return }
    if window.styleMask.contains(.fullScreen) { return }
    let h = ((web?.dragHeight ?? 0) > 0 ? web.dragHeight : barHeight) * (web?.pageZoom ?? 1) // the bar height the page reports, at the window's zoom, so the buttons sit on the name's centre line
    container.frame = NSRect(x: 0, y: window.frame.height - h, width: window.frame.width, height: h)
    bar.frame = container.bounds
    for (i, kind) in [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton].enumerated() {
      guard let b = window.standardWindowButton(kind) else { continue }
      b.setFrameOrigin(NSPoint(x: 20 + CGFloat(i) * 20, y: (h - b.frame.height) / 2))
    }
  }
  func windowDidResize(_ n: Notification) { placeTrafficLights() }
  func windowDidExitFullScreen(_ n: Notification) { placeTrafficLights() }
  func windowDidBecomeKey(_ n: Notification) { placeTrafficLights() }
  /// The hidden window sleeps (Settings.windowSleeps, off at first): minimized, fully covered or on another Space, the page stops reading
  /// and drawing; seen again, it reads once. A window only partly covered stays visible to macOS, so it never sleeps. The menu bar and
  /// the notices read on their own (Monitor).
  func windowDidChangeOcclusionState(_ n: Notification) { sendHidden() }
  func sendHidden() {
    let hidden = Settings.windowSleeps && !window.occlusionState.contains(.visible)
    js("window.of?.hidden(\(hidden))")
  }

  private var revival = Health.Revival()
  private var revivalHold: String?
  /// No engine runs at all (nothing answers, no process): start one, with the reason in the app log. Growing gap while starts fail.
  func reviveGone(_ s: Snapshot) {
    let file = (try? Data(contentsOf: Engine.fileURL)).flatMap { EngineFile($0) }
    let filePid = file.map { kill(pid_t($0.pid), 0) == 0 || errno == EPERM } ?? false
    let busy = engine.handingOver || engine.leaveRunning || Health.engineStopping(home: Consent.home())
    let alive = engine.running || filePid, stopped = !Settings.startEngine || s.paused
    let go = revival.read(up: s.up, processAlive: alive, ownerStopped: stopped, busy: busy)
    let hold = Health.Revival.hold(up: s.up, processAlive: alive, ownerStopped: stopped, busy: busy && revival.busySince.map { Date().timeIntervalSince($0) <= Health.Revival.busyLimit } ?? busy)
    if hold != revivalHold { revivalHold = hold; if let hold { Update.log("not starting an engine: \(hold)", as: "engine") } } // once per change
    guard go else { return }
    Update.log("no engine process and nothing answers; starting one (try \(revival.attempts))", as: "engine")
    engine.start { self.startError = $0 }
  }

  /// An engine whose process runs but does not answer: normal priority after 60 seconds, a restart 15 seconds later (Unanswered).
  func checkUnanswered(up: Bool) {
    let pid = Settings.startEngine && !up ? engine.pid : nil
    let busy = engine.handingOver || engine.leaveRunning || Health.engineStopping(home: Consent.home())
    switch unanswered.read(up: up, alive: pid != nil, startedAt: engine.startedAt, handingOver: busy, moving: engine.logMoved(within: Unanswered.quiet)) {
    case .wait: break
    case .normalPriority:
      Unanswered.normalPriority(pid!)
      Update.log("engine \(pid!) runs but has not answered for 60 s; put back to normal priority", as: "engine")
    case .restart:
      Update.log("engine \(pid!) still does not answer 15 s after its priority was put back; restarting it, running jobs keep running", as: "engine")
      engine.restartUnanswered(pid: pid!, port: Settings.port) { [weak self] in self?.connect() }
    }
    status.stuck = unanswered.menuLine
  }

  // ---- Loading ----

  func connect() {
    retry?.cancel()
    engine.discover { [weak self] up in
      guard let self else { return }
      if up {
        self.engine.noteAnswer(up: true)
        self.startError = nil; self.reportOpen = false; self.downHTML = ""; if !self.pageUp { self.web.load(URLRequest(url: AppPage.home, cachePolicy: .reloadIgnoringLocalCacheData)) }
        self.engine.restartIfStale { [weak self] in self?.connect() } // an adopted engine with the old app's start settings
        return
      }
      // Start it when it is not running, unless it is waiting to restart after a crash, gave up after too many, or an adopted engine still hands its jobs over.
      let file = (try? Data(contentsOf: Engine.fileURL)).flatMap { EngineFile($0) }
      let filePid = file.map { kill(pid_t($0.pid), 0) == 0 || errno == EPERM } ?? false
      if Health.shouldStartOnConnect(processAlive: self.engine.running || filePid, handingOver: self.engine.handingOver, lastExit: self.engine.lastExit, startError: self.startError, startEngine: Settings.startEngine) { self.engine.start { self.startError = $0 } }
      self.showDown()
      let w = DispatchWorkItem { [weak self] in self?.connect() }
      self.retry = w
      DispatchQueue.main.asyncAfter(deadline: .now() + 2, execute: w)
    }
  }

  /// Loads the newer page, on the route the person was on.
  func reloadPage() {
    pageWaiting = false
    guard pageUp else { return } // the next load picks it up
    pendingRoute = web.url?.fragment.map { "#" + $0 }
    pageUp = false
    web.load(URLRequest(url: AppPage.home))
  }
  /// A page open for hours holds memory only a new page frees. Every minute the app asks PageMemory.due: a page older than an hour that the
  /// person is not using, or a page whose web process holds 150 MB or more once the person has left it alone for five minutes, keeps its
  /// drafts and loads again on the same route. Nothing is reloaded while a recording, upload or send is under way (the page says no to keep).
  func webFootprint() -> UInt64? {
    guard let pid = (web.value(forKey: "_webProcessIdentifier") as? NSNumber)?.int32Value, pid > 0 else { return nil }
    var info = rusage_info_v4()
    let ok = withUnsafeMutablePointer(to: &info) { $0.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) { proc_pid_rusage(pid, RUSAGE_INFO_V4, $0) } }
    return ok == 0 ? info.ri_phys_footprint : nil
  }
  func recycleIfIdle() {
    guard pageUp else { return }
    let idle = CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: CGEventType(rawValue: ~0)!)
    guard PageMemory.due(age: Date().timeIntervalSince(pageLoadedAt), footprint: webFootprint(), keyWindow: window.isKeyWindow, idle: idle) else { return }
    web.evaluateJavaScript("window.of?.keep()") { [weak self] ok, _ in
      guard let self, ok as? Bool == true, self.pageUp else { return }
      self.reloadPage()
    }
  }
  func windowDidResignKey(_ n: Notification) { if pageWaiting { reloadPage() } }

  /// A downloaded page reports its bar once it has drawn. One that says nothing for 15 seconds is broken:
  /// it is not shown again, and the page inside the app takes its place.
  func watchPage() {
    pageWatch?.cancel(); pageWatch = nil
    guard let v = page.downloaded else { return }
    let w = DispatchWorkItem { [weak self] in
      Update.log("page \(v) did not come up; using the one in the app")
      PageStore.failed = v
      self?.pageUp = false
      self?.web.load(URLRequest(url: AppPage.home))
    }
    pageWatch = w
    DispatchQueue.main.asyncAfter(deadline: .now() + 15, execute: w)
  }
  func webView(_ w: WKWebView, didCommit n: WKNavigation!) { if w.url?.scheme == AppPage.scheme { watchPage() } else { pageWatch?.cancel() } }

  func webView(_ w: WKWebView, didFinish n: WKNavigation!) {
    pageUp = w.url?.scheme == AppPage.scheme
    if pageUp { pageLoadedAt = Date() }
    if pageUp, let r = pendingRoute { pendingRoute = nil; js("location.hash = \(Self.jsString(r))") }
    if pageUp, let u = pendingUpdate { showUpdate(u) }
    if pageUp { testGrab(); testVoice(); testChatProbe() }
    if pageUp && !window.occlusionState.contains(.visible) { sendHidden() } // a page loaded while the window is hidden starts asleep
  }
  static func jsString(_ s: String) -> String { String(decoding: (try? JSONSerialization.data(withJSONObject: s, options: .fragmentsAllowed)) ?? Data("\"\"".utf8), as: UTF8.self) }

  /// Shows the window on a page route (#/needs/OF-12); when the page is not loaded yet, it goes there once it is.
  /// The count of urgent fixes on the Dock icon (nil clears it); the menu bar item shows the same count.
  func setDockBadge(_ label: String?) { NSApp.dockTile.badgeLabel = label }

  func openRoute(_ route: String) {
    showWindow()
    if pageUp { js("location.hash = \(Self.jsString(route))") } else { pendingRoute = route }
  }

  func settingsChanged() { pageUp = false; connect(); monitor.read() }
  func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { pageUp = false; connect() }
  func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) { pageUp = false; connect() }
  func webViewWebContentProcessDidTerminate(_ w: WKWebView) { pageUp = false; connect() }

  // Links that leave the engine open in the browser.
  func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    if let u = a.request.url, a.navigationType == .linkActivated, u.scheme != AppPage.scheme { if u.scheme == "https" || u.scheme == "http" { NSWorkspace.shared.open(u) }; decisionHandler(.cancel); return }
    decisionHandler(.allow)
  }

  /// The About window says the app is an alpha (a research preview).
  @objc func showAbout() {
    let v = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""
    let credits = NSAttributedString(string: "Say what should be true. An agent does the work.\nAlpha. Some parts are not finished.", attributes: [.font: NSFont.systemFont(ofSize: 11), .foregroundColor: NSColor.secondaryLabelColor])
    NSApp.activate(ignoringOtherApps: true)
    NSApp.orderFrontStandardAboutPanel(options: [.applicationVersion: "\(v) Alpha", .version: "", .credits: credits])
  }

  /// Saves a text file the page holds into Downloads and shows it in Finder. No panel: a sheet over this window left the
  /// whole screen grey with nothing to press.
  // A sign-in link: https only, opened by the Chrome app itself (the owner's normal profile), so the default browser does not matter.
  func openInChrome(_ s: String) {
    guard let u = URL(string: s), u.scheme == "https" else { return }
    if let app = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.google.Chrome") {
      NSWorkspace.shared.open([u], withApplicationAt: app, configuration: NSWorkspace.OpenConfiguration())
    } else { NSWorkspace.shared.open(u) }
  }
  func saveFile(_ name: String, _ text: String) {
    do {
      let dir = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask)[0]
      let to = dir.appendingPathComponent(SaveName.free(name) { FileManager.default.fileExists(atPath: dir.appendingPathComponent($0).path) })
      try Data(text.utf8).write(to: to, options: .withoutOverwriting)
      NSWorkspace.shared.activateFileViewerSelecting([to])
    } catch { AppFaults.shared.report("shown", .swift(#fileID, #line, #function, type: "AppDelegate")); Notice.show(NSAlert(error: error)) }
  }

  /// The system's crosshair grab of a screen region; the PNG goes back to the page's box (Grab in core.swift), and Esc sends nothing.
  func grabRegion(_ key: String) {
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("of-grab-\(UUID().uuidString).png")
    let p = Process(); p.executableURL = URL(fileURLWithPath: Grab.tool); p.arguments = Grab.args(to: file.path)
    p.terminationHandler = { [weak self] _ in
      let png = try? Data(contentsOf: file); try? FileManager.default.removeItem(at: file)
      DispatchQueue.main.async { self?.web.evaluateJavaScript("window.of?.grabbed(\(Grab.payload(key: key, png: png, at: Date())))"); NSApp.activate(ignoringOtherApps: true) }
    }
    do { try p.run() } catch { AppFaults.shared.report("shown", .swift(#fileID, #line, #function, type: "AppDelegate")); Notice.show(NSAlert(error: error)) }
  }

  /// Test mode (off unless OF_TEST_GRAB is set, see Grab.testRegion): once, a fixed region of the page goes the real grab's way.
  var testGrabDone = false
  func testGrab() {
    guard !testGrabDone, let t = Grab.testRegion(ProcessInfo.processInfo.environment[Grab.testVariable]) else { return }
    testGrabDone = true
    let cfg = WKSnapshotConfiguration(); cfg.rect = CGRect(x: t.x, y: t.y, width: t.w, height: t.h)
    // After a pause, so the page has drawn and the ticket's engine is reachable.
    DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in
      self?.web.takeSnapshot(with: cfg) { image, _ in
        var png: Data?
        if let tiff = image?.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff) { png = rep.representation(using: .png, properties: [:]) }
        // A hidden app with no window gives no snapshot: the region is drawn from the view's own cache, else a plain one, so a file always goes.
        if png?.isEmpty != false, let self {
          let r = NSRect(x: t.x, y: t.y, width: t.w, height: t.h)
          let rep = self.web.bitmapImageRepForCachingDisplay(in: r) ?? NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(t.w), pixelsHigh: Int(t.h), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)
          if let rep { self.web.cacheDisplay(in: r, to: rep); png = rep.representation(using: .png, properties: [:]) }
        }
        self?.web.evaluateJavaScript("window.of?.testGrab(\(Grab.testPayload(ticket: t.ticket, png: png, at: Date())))")
      }
    }
  }

  /// Voice-note test mode (off unless OF_VOICE_TEST_AUDIO and OF_VOICE_TEST_TICKET are set, see VoiceTestSource): once, with no click and no
  /// microphone, the sound file goes to the page as a finished voice note and the page sends it to the ticket.
  var testVoiceDone = false
  func testVoice() {
    let env = ProcessInfo.processInfo.environment
    guard !testVoiceDone, let ticket = VoiceTestSource.autoTicket(env), let src = VoiceTestSource.load(env) else { return }
    testVoiceDone = true
    DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in // after a pause, so the page has drawn and the engine is reachable
      self?.web.evaluateJavaScript("window.of?.testVoice(\(VoiceTestSource.payload(ticket: ticket, src)))")
    }
  }

  /// Chat case mode (off unless OF_CHAT_PROBE is set, see ChatProbe): once, the script runs in the page and its text goes to the out file; then the app ends.
  var testChatProbeDone = false
  func testChatProbe() {
    guard !testChatProbeDone, let p = ChatProbe.load() else { return }
    testChatProbeDone = true
    DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in // after a pause, so the page has drawn and the engine is reachable
      self?.web.callAsyncJavaScript(p.script, arguments: [:], in: nil, in: .page) { result in
        var text = ChatProbe.failure("the script returned no text")
        switch result {
        case .success(let v): if let s = v as? String, !s.isEmpty { text = s }
        case .failure(let e): text = ChatProbe.failure(e.localizedDescription)
        }
        try? text.write(toFile: p.out, atomically: true, encoding: .utf8)
        NSApp.terminate(nil)
      }
    }
  }

  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
    if m.name == "fault" { return AppFaults.fromPage(m.body, root: PageStore.dir()?.url, prefix: "web") }
    guard let body = m.body as? [String: Any] else { return }
    if body["type"] as? String == "guide" { onboarding.open(); return }
    if body["type"] as? String == "app:get" { sendAppSettings(); return }
    if body["type"] as? String == "app:set", let key = body["key"] as? String { appSet(key, body["value"]); return }
    if body["type"] as? String == "app:op", let op = body["op"] as? String { appOp(op); return }
    if body["type"] as? String == "dictate", let on = body["on"] as? Bool { voice.set(false, keep: false); dictation.set(on); return }
    if body["type"] as? String == "voice", let on = body["on"] as? Bool { if on { dictation.set(false) }; voice.set(on, keep: body["keep"] as? Bool ?? true); return }
    if body["type"] as? String == "save", let name = body["name"] as? String, let text = body["text"] as? String { saveFile(name, text); return }
    if body["type"] as? String == "chrome", let s = body["url"] as? String { openInChrome(s); return }
    if body["type"] as? String == "grab", let key = body["key"] as? String { grabRegion(key); return }
    if body["type"] as? String == "down", let op = body["op"] as? String { downAction(op); return }
    guard body["type"] as? String == "bar" else { return }
    pageWatch?.cancel(); pageWatch = nil
    web.dragHeight = CGFloat((body["height"] as? NSNumber)?.doubleValue ?? Double(barHeight))
    placeTrafficLights()
    web.controls = (body["rects"] as? [[NSNumber]] ?? []).compactMap { r in
      r.count == 4 ? CGRect(x: r[0].doubleValue, y: r[1].doubleValue, width: r[2].doubleValue, height: r[3].doubleValue) : nil
    }
  }

  // ---- When the engine is not answering: say why, fix what can be fixed, and let the person act ----

  var reportOpen = false
  private var downHTML = ""

  var problem: Problem? {
    Health.diagnose(exitCode: engine.lastExit, log: engine.logText(), waited: engine.startedAt.map { Date().timeIntervalSince($0) } ?? 0,
                    running: engine.running, startError: startError, port: Settings.port)
  }

  var reportText: String {
    let os = ProcessInfo.processInfo.operatingSystemVersion
    return Health.report(app: Updater.current, engine: Runtime.engineVersion ?? (Runtime.hasCustomCommand ? "custom command" : "none"),
                         os: "\(os.majorVersion).\(os.minorVersion).\(os.patchVersion)", problem: problem, log: engine.logText(), home: NSHomeDirectory())
  }

  static let actionLabels = ["retry": "Try again", "restart": "Restart Outcome Factory", "repair": "Use the built-in engine",
                             "installNode": "Get Node.js", "usePort": "Use another port"]

  /// The engine is down: one quiet page that says why, what the app is doing about it, and what the person can do.
  func showDown() {
    pageUp = false
    web.controls = []; web.dragHeight = barHeight
    let esc = { (s: String) in s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: "\"", with: "&quot;") }
    let btn = { (op: String, label: String, pri: Bool) in "<button class=\"b\(pri ? " pri" : "")\" data-op=\"\(op)\">\(esc(label))</button>" }
    let tools = btn("openLog", "Open log", false) + btn("copy", "Copy details", false) + btn("report", "Report a problem", false) + btn("settings", "Settings", false)
    var body: String
    var starting = false
    if reportOpen {
      body = """
        <h1>Report a problem</h1><div>Your home folder, keys and email addresses are taken out. Nothing is sent until you submit it on GitHub.</div><pre>\(esc(reportText))</pre>
        <div class=row>\(btn("openIssue", "Open a GitHub issue", true))\(btn("copy", "Copy report", false))\(btn("back", "Back", false))</div>
        """
    } else if let p = problem {
      AppFaults.shared.report("shown", .swift(#fileID, #line, #function, type: "AppDelegate"), ["problem": p.kind])
      let auto = p.kind == "crash" && Health.shouldRestart(crashes: engine.crashes) ? " It starts again on its own." : ""
      body = """
        <h1>\(esc(p.title))</h1><div>\(esc(p.detail + auto))</div>
        \(p.lines.isEmpty ? "" : "<pre>\(esc(p.lines.suffix(8).joined(separator: "\n")))</pre>")
        <div class=row>\(p.actions.enumerated().map { btn($1, Self.actionLabels[$1] ?? $1, $0 == 0) }.joined())</div><div class="row small">\(tools)</div>
        """
    } else if !Settings.startEngine {
      body = "<h1>Outcome Factory is paused</h1><div>Turn on “Keep Outcome Factory running” in Settings.</div><div class=row>\(btn("settings", "Open Settings", true))</div>"
    } else {
      body = "<h1>Starting Outcome Factory</h1>\(engine.healing.map { "<div>\(esc($0))</div>" } ?? "")<div class=p><i></i></div><div class=\"row small\">\(tools)</div>"; starting = true
    }
    let html = """
      <!doctype html><meta charset=utf-8><style>
      html{background:#0F1011;color:#A4A9B2;font:13px -apple-system,system-ui;height:100%;-webkit-user-select:none}
      body{margin:0;min-height:100%;display:grid;place-items:center}
      .c{max-width:560px;display:grid;gap:12px;justify-items:center;text-align:center;padding:32px 24px}
      svg.ofmark{width:64px;height:64px;color:#F2EFE9} .ofmark .blk{fill:currentColor} .ofmark .key{fill:#E0A458;animation:t 1.6s ease-in-out infinite} @keyframes t{50%{opacity:.3}} h1{font-size:22px;font-weight:600;color:#F7F8F8;margin:8px 0 0;letter-spacing:-.01em} .ofmark.still .key{animation:none}
      pre{text-align:left;justify-self:stretch;max-height:220px;overflow:auto;margin:0;font:12px ui-monospace,Menlo;color:#C8C8C8;background:#141516;border:1px solid #23252A;border-radius:6px;padding:8px 12px;white-space:pre-wrap;-webkit-user-select:text}
      .row{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}.row.small{margin-top:8px}
      .b{font:13px -apple-system,system-ui;color:#F7F8F8;background:#191A1B;border:1px solid #34343A;border-radius:6px;padding:6px 12px;cursor:default}
      .small .b{font-size:12px;padding:4px 10px;color:#BDBDBD}
      .b.pri{background:#E0A458;border-color:#E0A458;color:#202124;font-weight:500}
      .b:focus-visible{outline:2px solid #E0A458;outline-offset:2px}
      .p{width:120px;height:2px;background:#44474C;overflow:hidden;border-radius:1px;margin-top:8px}
      .p i{display:block;width:40%;height:100%;background:#E0A458;animation:m 1.2s ease-in-out infinite}
      @keyframes m{from{transform:translateX(-100%)}to{transform:translateX(250%)}}
      @media (prefers-reduced-motion:reduce){.p i,.ofmark .key{animation:none}}
      </style><div class=c role=main>\(Mark.svg(cls: starting ? "" : "still"))\(body)</div>
      <script>document.addEventListener('click',e=>{const b=e.target.closest('[data-op]');if(b)webkit.messageHandlers.of.postMessage({type:'down',op:b.dataset.op})})</script>
      """
    if html != downHTML { downHTML = html; web.loadHTMLString(html, baseURL: nil) }
  }

  /// A button on the problem screen.
  func downAction(_ op: String) {
    switch op {
    case "retry": startError = nil; engine.restart { [weak self] in self?.startError = $0; self?.connect() }
    case "restart": startError = nil; engine.restart { [weak self] in self?.startError = $0; self?.connect() }
    case "repair":
      Settings.d.set("", forKey: "engineCommand") // back to the engine inside the app; start() fetches it when missing
      startError = nil; engine.restart { [weak self] in self?.startError = $0; self?.connect() }
    case "installNode":
      startError = nil; showDown()
      Task { @MainActor in
        if let e = await Runtime.installNode(progress: { _ in }) { startError = "Outcome Factory could not get Node.js ready: \(e)"; showDown(); return }
        engine.restart { [weak self] in self?.startError = $0; self?.connect() }
      }
    case "usePort":
      // Only when no engine answers anywhere the app knows of: then a foreign program holds the port.
      engine.discover { [weak self] up in
        guard let self else { return }
        if up { self.startError = nil; self.connect(); return }
        if let p = Self.freePort(after: Settings.port) { Self.setConfigPort(p); Settings.d.set(p, forKey: "port") }
        self.startError = nil; self.engine.restart { [weak self] in self?.startError = $0; self?.connect() }
      }
    case "openLog": NSWorkspace.shared.open(engine.log)
    case "copy":
      NSPasteboard.general.clearContents(); NSPasteboard.general.setString(reportText, forType: .string)
    case "report": reportOpen = true; showDown()
    case "back": reportOpen = false; showDown()
    case "openIssue":
      let title = "App: " + (problem?.title ?? "a problem")
      if let u = Health.issueURL(repo: Runtime.engineRepo, title: title, body: reportText) { NSWorkspace.shared.open(u) }
      Usage.track("problem_reported", ["kind": problem?.kind ?? "none"])
    case "settings": openSettings()
    default: break
    }
  }

  /// The first port after `p` that nothing listens on.
  static func freePort(after p: Int) -> Int? {
    for port in (p + 1)...(p + 50) where port <= 65535 {
      let s = socket(AF_INET, SOCK_STREAM, 0); guard s >= 0 else { continue }
      defer { Darwin.close(s) }
      var addr = sockaddr_in(); addr.sin_family = sa_family_t(AF_INET); addr.sin_port = in_port_t(UInt16(port).bigEndian)
      addr.sin_addr.s_addr = inet_addr("127.0.0.1")
      let ok = withUnsafePointer(to: &addr) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.bind(s, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) } } == 0
      if ok { return port }
    }
    return nil
  }

  /// Writes the port into the engine's settings file, keeping everything else in it.
  static func setConfigPort(_ p: Int) {
    let u = URL(fileURLWithPath: (Settings.engineFolder as NSString).expandingTildeInPath).appendingPathComponent("outcome-factory.json")
    guard let d = try? Data(contentsOf: u), var j = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] else { return }
    j["port"] = p
    if let out = try? JSONSerialization.data(withJSONObject: j, options: [.prettyPrinted, .sortedKeys]) { try? out.write(to: u) }
  }
  // ---- Commands ----

  func js(_ code: String) { if pageUp { web.evaluateJavaScript(code) } }
  /// What dictation heard, and how it ended, for the field the mic types into.
  func sendDictate(_ m: [String: Any]) {
    guard let d = try? JSONSerialization.data(withJSONObject: m) else { return }
    js("window.ofDictate && window.ofDictate(\(String(decoding: d, as: UTF8.self)))")
  }
  /// A voice note: its levels while it records, the stop, then its transcript and m4a, for the box that records it.
  func sendVoice(_ m: [String: Any]) {
    guard let d = try? JSONSerialization.data(withJSONObject: m) else { return }
    js("window.ofVoice && window.ofVoice(\(String(decoding: d, as: UTF8.self)))")
  }
  /// Voice settings while Whisper is set up: the download's progress, its check, and how it ended.
  func sendWhisper() {
    guard let d = try? JSONSerialization.data(withJSONObject: whisper.setup.json) else { return }
    js("window.ofWhisper && window.ofWhisper(\(String(decoding: d, as: UTF8.self)))")
  }
  /// The update window lives in the front end (window.ofUpdate). While the front end is not up, the newest state waits for it.
  func showUpdate(_ u: UpdateShow) {
    guard pageUp, let d = try? JSONSerialization.data(withJSONObject: u.json) else { pendingUpdate = u; return }
    pendingUpdate = nil
    js("window.ofUpdate && window.ofUpdate(\(String(decoding: d, as: UTF8.self)))")
  }
  @objc func refresh() { pageUp ? js("window.of?.refresh()") : connect(); monitor.read() }
  /// Reads the page files again: the web view's caches are cleared first, so new CSS and JS show without a quit.
  @objc func hardReload() {
    pageUp = false
    WKWebsiteDataStore.default().removeData(ofTypes: [WKWebsiteDataTypeMemoryCache, WKWebsiteDataTypeDiskCache], modifiedSince: .distantPast) { [weak self] in self?.connect() }
  }
  @objc func viewHome() { showWindow(); js("window.of?.view('home')") }
  @objc func viewNeeds() { showWindow(); js("window.of?.view('needs')") }
  @objc func viewGraph() { showWindow(); js("window.of?.view('graph')") }
  @objc func viewLearning() { showWindow(); js("window.of?.view('learning')") }
  @objc func viewSetup() { showWindow(); js("window.of?.view('setup')") }
  @objc func newOutcome() { openRoute("#/new") }
  @objc func filter() { js("window.of?.filter()") }
  @objc func takeTour() { showWindow(); js("window.of?.tour()") }
  @objc func keyboardHelp() { js("window.of?.help()") }
  // Settings live on the page (#/setup), with this Mac's own settings in them. The window stays for when the page is down.
  @objc func openSettings() { if pageUp { showWindow(); js("location.hash = '#/setup'") } else { settings.open() } }

  // ---- The page's "This Mac" settings: sent as JSON to window.ofApp, changed one key at a time ----
  func sendAppSettings() {
    notifier.allowed { [weak self] ok in Task { @MainActor in
      guard let self else { return }
      let perms = await Permissions().states()
      let app: [String: Any] = [
        "perms": perms,
        "startEngine": Settings.startEngine, "updates": Settings.updates, "autoRestart": Settings.autoRestart, "metrics": Settings.metrics,
        "version": Updater.running ?? Updater.current, // the one Outcome Factory version: the newest of the app, the engine and the front end
        "allowlist": Telemetry.pageList(Telemetry.bundledFiles) ?? NSNull(), // the words and fields of what is shared
        "lastSent": LastSent.read().map { String(decoding: $0, as: UTF8.self) } ?? NSNull(), // the last batch, byte for byte as posted
        "notes": NoteKind.allCases.map { ["key": $0.rawValue, "label": $0.label, "on": Settings.notify($0)] },
        "notesAllowed": ok, "port": Settings.port, "engineCommand": Settings.engineCommand, "engineFolder": Settings.engineFolder,
        "seenNotes": Settings.d.string(forKey: "seenNotes") ?? "", // the engine version the page last showed What's new for
        "whisper": Whisper.available ? self.whisper.setup.json : NSNull(), // Voice settings; null in an app built without Whisper
      ]
      guard let d = try? JSONSerialization.data(withJSONObject: app) else { return }
      self.js("window.ofApp && window.ofApp(\(String(decoding: d, as: UTF8.self)))")
    } }
  }
  func appSet(_ key: String, _ value: Any?) {
    let bools = ["startEngine": "startEngine", "updates": "updates.enabled", "autoRestart": "update.autoRestart", "light": "window.shortClosed"] as [String: String]
    if key.hasPrefix("notify."), let on = value as? Bool { Settings.d.set(on, forKey: key) }
    else if key == "updates", let on = value as? Bool { Settings.setUpdates(on) }
    else if key == "metrics", let on = value as? Bool { Usage.setMetrics(on) }
    else if key == "whisper", let on = value as? Bool { whisper.set(on) }
    else if let stored = bools[key], let on = value as? Bool { Settings.d.set(on, forKey: stored) }
    else if key == "port", let p = (value as? NSNumber)?.intValue, (1...65535).contains(p) {
      if p != Settings.port { AppDelegate.setConfigPort(p) }
      Settings.d.set(p, forKey: "port")
    } else if ["engineCommand", "engineFolder", "seenNotes"].contains(key), let v = value as? String { Settings.d.set(v, forKey: key) }
    else { return }
    if ["startEngine", "port", "engineCommand", "engineFolder"].contains(key) { settingsChanged() }
    sendAppSettings()
  }
  func appOp(_ op: String) {
    switch op {
    case "guide": onboarding.open()
    case "checkUpdates": updater.checkNow()
    case "installUpdate": updater.installNow()
    case "laterUpdate": updater.later()
    case "restartUpdate": updater.restartNow()
    case "alwaysUpdate": updater.always()
    case "allowNotes": notifier.ask { [weak self] _ in self?.sendAppSettings() }
    case "micSettings": NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone")!)
    case "speechSettings": NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_SpeechRecognition")!)
    case "whisperCancel": whisper.cancel()
    default:
      // A permission button: permissionAsk:<id> asks with the macOS prompt, permissionFix:<id> opens where it is fixed.
      let parts = op.split(separator: ":").map(String.init)
      // Voice settings' Download: whisperGet:<model> downloads that model and checks it (whisper.swift).
      if parts.count == 2, parts[0] == "whisperGet", let m = WhisperModel(rawValue: parts[1]) { return whisper.get(m) }
      guard parts.count == 2, let id = PermissionId(rawValue: parts[1]) else { return }
      Task { @MainActor in
        let perms = Permissions()
        if parts[0] == "permissionAsk" { _ = await perms.ask(id) } else if parts[0] == "permissionFix" { perms.fix(id) }
        sendAppSettings()
      }
    }
  }
  @objc func openGuide() { onboarding.open() }
  // Cmd-plus, Cmd-minus and Cmd-0: the main window and the setup guide larger, smaller and normal. The page redraws its bar on the resize this makes.
  @objc func zoomIn() { setZoom(PageZoom.step(web.pageZoom, by: 1)) }
  @objc func zoomOut() { setZoom(PageZoom.step(web.pageZoom, by: -1)) }
  @objc func zoomReset() { setZoom(1) }
  func setZoom(_ z: Double) { web.pageZoom = z; onboarding.web?.pageZoom = z; Settings.d.set(z, forKey: PageZoom.key); placeTrafficLights() }
  @objc func showWindow() { window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true) }
  @objc func openLog() { NSWorkspace.shared.open(engine.log) }
  @objc func openInBrowser() { NSWorkspace.shared.open(Settings.base) }

  func buildMenu() {
    let main = NSMenu()
    func sub(_ title: String, _ items: [NSMenuItem]) { let i = NSMenuItem(); i.submenu = NSMenu(title: title); items.forEach { i.submenu!.addItem($0) }; main.addItem(i) }
    func item(_ t: String, _ s: Selector, _ k: String, _ m: NSEvent.ModifierFlags = .command, target: AnyObject? = nil) -> NSMenuItem {
      let i = NSMenuItem(title: t, action: s, keyEquivalent: k); i.keyEquivalentModifierMask = m; i.target = target ?? self; return i
    }
    sub("Outcome Factory", [
      item("About Outcome Factory", #selector(showAbout), ""), item("Check for Updates…", #selector(checkForUpdates), ""),
      .separator(), item("Settings…", #selector(openSettings), ","), item("Setup Guide…", #selector(openGuide), ""), .separator(),
      item("Hide Outcome Factory", #selector(NSApplication.hide(_:)), "h", target: NSApp),
      item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option], target: NSApp),
      .separator(), item("Quit Outcome Factory", #selector(NSApplication.terminate(_:)), "q", target: NSApp),
    ])
    let edit = [("Undo", Selector(("undo:")), "z", NSEvent.ModifierFlags.command), ("Redo", Selector(("redo:")), "z", [.command, .shift]),
                ("Cut", #selector(NSText.cut(_:)), "x", .command), ("Copy", #selector(NSText.copy(_:)), "c", .command),
                ("Paste", #selector(NSText.paste(_:)), "v", .command), ("Select All", #selector(NSText.selectAll(_:)), "a", .command)]
      .map { t, s, k, m -> NSMenuItem in let i = NSMenuItem(title: t, action: s, keyEquivalent: k); i.keyEquivalentModifierMask = m; return i }
    let zoomInEquals = item("Zoom In", #selector(zoomIn), "=") // Cmd-= too, as in a browser: no Shift needed
    zoomInEquals.isHidden = true; zoomInEquals.allowsKeyEquivalentWhenHidden = true
    sub("File", [item("New Outcome", #selector(newOutcome), "n")])
    sub("Edit", edit)
    sub("View", [
      item("Home", #selector(viewHome), "1"), item("Graph", #selector(viewGraph), "2"),
      item("Learning", #selector(viewLearning), "3"), .separator(),
      item("Filter", #selector(filter), "f"), item("Keyboard Shortcuts", #selector(keyboardHelp), "/"), .separator(),
      item("Actual Size", #selector(zoomReset), "0"), item("Zoom In", #selector(zoomIn), "+"), zoomInEquals, item("Zoom Out", #selector(zoomOut), "-"), .separator(),
      item("Refresh", #selector(refresh), "r"), item("Reload Window", #selector(hardReload), "r", [.command, .shift]), .separator(),
      item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control], target: nil),
    ])
    sub("Advanced", [item("Open in Browser", #selector(openInBrowser), "b", [.command, .shift]), item("Show Log", #selector(openLog), "l", [.command, .shift])])
    let win = NSMenuItem(); win.submenu = NSMenu(title: "Window")
    win.submenu!.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
    win.submenu!.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
    win.submenu!.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    main.addItem(win)
    sub("Help", [item("Take the Tour", #selector(takeTour), "")])
    NSApp.mainMenu = main
    NSApp.windowsMenu = win.submenu
    NSApp.helpMenu = main.items.last?.submenu
  }

  // Closing the window keeps the app in the menu bar; the Dock icon or the menu brings the window back.
  func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { false }
  func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool { if !hasVisibleWindows { showWindow() }; return true }
  func applicationWillTerminate(_ n: Notification) {
    if Health.leavesEngineOnQuit(startEngine: Settings.startEngine) { engine.leaveRunning = true } // the next app takes it over
    engine.stop(); whisper.cancel()
  }
}

CleanData.enter() // --clean-data: the home is moved before anything reads it
if CommandLine.arguments.contains("--self-test") { exit(Update.selfTest()) }
if CommandLine.arguments.contains("--print-faults") { exit(AppFaults.printLastCrash()) }
AppFaults.install() // the crash handler, before anything else runs
let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
