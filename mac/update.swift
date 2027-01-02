// Self-update for the Mac app: reads a small feed from the latest GitHub release, and when the feed names a newer build,
// downloads the disk image, checks it, swaps the app in place and starts the new one. The engine is a separate
// process and keeps running; the new app finds it on its port and adopts it.
import Cocoa
import CryptoKit

enum Update {
  /// The feeds, in the order they are tried (the repository is built in as OFEngineRepo; the test address when none is).
  /// The first is the release tagged "app", which only the app's own release writes to. The second is the engine's latest
  /// release, which the first versions of this app read; the release workflow uploads to both.
  static func feedURLs(repo: String) -> [URL] {
    let r = repo.isEmpty ? "o/r" : repo
    return ["https://github.com/\(r)/releases/download/app/OutcomeFactory.json",
            "https://github.com/\(r)/releases/latest/download/OutcomeFactory.json"].map { URL(string: $0)! }
  }
  static var feedURLs: [URL] { feedURLs(repo: Runtime.engineRepo) }
  static let teamID = "3UX9CRSLCD"

  struct Feed: Equatable { var version: String; var build: String; var sha256: String; var dmgURL: URL }

  /// Reads the feed JSON: {"version", "build", "sha256"}. The disk image sits next to the feed.
  static func parseFeed(_ data: Data, base: URL) -> Feed? {
    guard let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
    func text(_ k: String) -> String? {
      if let s = j[k] as? String { return s.trimmingCharacters(in: .whitespaces) }
      if let n = j[k] as? NSNumber { return n.stringValue }
      return nil
    }
    guard let version = text("version"), let build = text("build"), let sha = text("sha256")?.lowercased(),
          !version.isEmpty, Int(build) != nil,
          sha.count == 64, sha.allSatisfy({ $0.isHexDigit }) else { return nil }
    return Feed(version: version, build: build, sha256: sha, dmgURL: base.deletingLastPathComponent().appendingPathComponent("OutcomeFactory.dmg"))
  }

  /// True only when both builds are whole numbers and the feed's build is greater.
  static func isNewer(_ feedBuild: String, than current: String) -> Bool {
    guard let a = Int(feedBuild), let b = Int(current) else { return false }
    return a > b
  }

  static var logFile: URL { Consent.logs().appendingPathComponent("app.log") }

  static func log(_ s: String, as kind: String = "update") {
    let line = "\(ISO8601DateFormatter().string(from: Date())) \(kind): \(s)\n"
    try? FileManager.default.createDirectory(at: logFile.deletingLastPathComponent(), withIntermediateDirectories: true)
    if let h = try? FileHandle(forWritingTo: logFile) { h.seekToEndOfFile(); h.write(Data(line.utf8)); try? h.close() }
    else { try? line.write(to: logFile, atomically: true, encoding: .utf8) }
  }

  /// A check that runs with no window; the engine is not touched.
  static func selfTest() -> Int32 {
    var failed = 0
    func check(_ name: String, _ ok: Bool) { if !ok { failed += 1; print("FAIL \(name)") } }
    check("greater", isNewer("3", than: "2"))
    check("numeric not text", isNewer("10", than: "9"))
    check("equal", !isNewer("2", than: "2"))
    check("older", !isNewer("1", than: "2"))
    check("not a number", !isNewer("x", than: "2") && !isNewer("3", than: "y"))
    let sha = String(repeating: "ab", count: 32)
    let good = Data(#"{"version":"0.3.0","build":"3","sha256":"\#(sha.uppercased())"}"#.utf8)
    let f = parseFeed(good, base: URL(string: "https://github.com/o/r/releases/latest/download/OutcomeFactory.json")!)
    check("parse", f?.version == "0.3.0" && f?.build == "3" && f?.sha256 == sha)
    check("dmg url", f?.dmgURL.absoluteString == "https://github.com/o/r/releases/latest/download/OutcomeFactory.dmg")
    let urls = feedURLs(repo: "o/r")
    check("feed urls", urls.map(\.absoluteString) == ["https://github.com/o/r/releases/download/app/OutcomeFactory.json", "https://github.com/o/r/releases/latest/download/OutcomeFactory.json"])
    check("dmg url beside the app feed", parseFeed(good, base: urls[0])?.dmgURL.absoluteString == "https://github.com/o/r/releases/download/app/OutcomeFactory.dmg")
    check("dmg url beside the fallback feed", parseFeed(good, base: urls[1])?.dmgURL.absoluteString == "https://github.com/o/r/releases/latest/download/OutcomeFactory.dmg")
    check("no repo uses the test address", feedURLs(repo: "")[0].absoluteString.contains("/o/r/"))
    let base = urls[0]
    check("build as number", parseFeed(Data(#"{"version":"1","build":4,"sha256":"\#(sha)"}"#.utf8), base: base)?.build == "4")
    check("short sha", parseFeed(Data(#"{"version":"1","build":"4","sha256":"abc"}"#.utf8), base: base) == nil)
    check("missing build", parseFeed(Data(#"{"version":"1","sha256":"\#(sha)"}"#.utf8), base: base) == nil)
    check("not json", parseFeed(Data("nope".utf8), base: base) == nil)
    print(failed == 0 ? "self-test passed" : "self-test failed: \(failed)")
    return failed == 0 ? 0 : 1
  }
}

/// The engine's own update calls (GET and POST /api/update, PUT /api/update/auto). An engine that answers 404 is too old
/// to have them; every call then gives nil and the app goes on without it. All of them wait for the answer: call them off the main thread.
enum EngineUpdate {
  private static func call(_ method: String, _ path: String, body: [String: Any]? = nil, timeout: TimeInterval) -> (code: Int, data: Data)? {
    guard let url = URL(string: path, relativeTo: Settings.base) else { return nil }
    var req = URLRequest(url: url, timeoutInterval: timeout)
    req.httpMethod = method; req.cachePolicy = .reloadIgnoringLocalCacheData
    if let body { req.setValue("application/json", forHTTPHeaderField: "content-type"); req.httpBody = try? JSONSerialization.data(withJSONObject: body) }
    req.engineAuth()
    let sem = DispatchSemaphore(value: 0)
    var out: (Int, Data)?
    URLSession.shared.dataTask(with: req) { d, r, _ in
      if let r = r as? HTTPURLResponse { out = (r.statusCode, d ?? Data()) }
      sem.signal()
    }.resume()
    sem.wait()
    return out
  }

  /// The engine's version and whether a newer one is out. Nil when the engine is down or too old.
  static func status() -> EngineStatus? {
    guard let r = call("GET", "api/update", timeout: 10), r.code == 200 else { return nil }
    return EngineStatus(r.data)
  }

  /// Runs the update now, even when the engine's own switch is off. Nil when the engine is down or too old.
  /// On "installed" the engine restarts itself on the new version (under the app it exits 75 and the app starts it again).
  /// Returns why it failed, nil when it did not: an engine that does not answer 200 is a failure (Install now only asks an
  /// engine whose status the app just read).
  static func run() -> String? {
    let r = call("POST", "api/update", body: [:], timeout: 300)
    return EngineRun.failure(code: r?.code, data: r?.data ?? Data())
  }

  /// Sets the engine's own switch for this run, in the background. Silent when the engine is down or too old.
  static func setAuto(_ on: Bool) {
    DispatchQueue.global(qos: .utility).async { _ = call("PUT", "api/update/auto", body: ["auto": on], timeout: 10) }
  }
}

final class Updater {
  private var busy = false
  private var timer: Timer?
  /// Called just before the app quits for a relaunch, so the engine is left running.
  var willRelaunch: () -> Void = {}
  /// Called when a newer front end was put in place.
  var pageChanged: () -> Void = {}
  /// Shows the update window in the front end (window.ofUpdate), on the main thread.
  var show: (UpdateShow) -> Void = { _ in }
  /// Brings the window forward, for an update the person asked about.
  var front: () -> Void = {}

  var currentBuild: String { Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "0" }

  /// Called with a note about an update (one is ready, or one was installed).
  var post: (Note) -> Void = { _ in }
  /// The route of the "update is ready" note: a click on it opens the update window.
  static let installRoute = "update:install"
  /// How often the app looks for a newer front end and app.
  static let every: TimeInterval = 5 * 60
  /// What the last look found, for Install now.
  private var found: UpdateFound?
  /// The restart that waits after an update is installed (RestartCountdown), its version, and its one-second tick.
  private var countdown: RestartCountdown?
  private var countdownVersion: String?
  private var tick: Timer?

  /// The Outcome Factory version that runs now: the newest of the app, the engine and the front end.
  static var running: String? { Version.newest([current, Runtime.engineVersion, PageStore.have?.version]) }
  /// The version an update shows: what it brings, never lower than what runs (a front end can come before its engine release).
  static func shown(_ found: UpdateFound) -> String? { Version.newest([found.version, running]) }

  /// First check after 30 seconds, then every 5 minutes, as often as the engine looks for its own releases. With updates on
  /// it installs on its own (the engine updates itself); with updates off it only looks, and shows once what is ready.
  func schedule() {
    DispatchQueue.main.asyncAfter(deadline: .now() + 30) { [weak self] in self?.autoCheck() }
    timer = Timer.scheduledTimer(withTimeInterval: Updater.every, repeats: true) { [weak self] _ in self?.autoCheck() }
  }

  private func autoCheck() { run(Settings.updates ? .auto : .look) }

  /// The menu item, Check now, and a click on the "update is ready" note: looks, then shows what is ready or that this is the latest.
  func checkNow() { front(); run(.ask) }
  /// Install now in the update window: downloads with progress, installs, then says it is done.
  func installNow() { front(); run(.install) }

  private enum Mode { case auto, look, ask, install }

  private func run(_ mode: Mode) {
    if busy { return } // the window already shows the update that runs
    if countdown != nil { tickCountdown(); return } // installed: only the restart is left
    busy = true
    DispatchQueue.global(qos: .utility).async { [weak self] in
      guard let self else { return }
      switch mode {
      case .look:
        let found = self.look()
        DispatchQueue.main.async { self.busy = false; self.tell(found) }
      case .ask:
        let found = self.look()
        DispatchQueue.main.async {
          self.busy = false; self.found = found
          self.show(UpdateShow(phase: found.isEmpty ? .current : .available, version: Updater.shown(found), from: Updater.running))
        }
      case .auto:
        // Quiet: the front end first (it needs no app update), then the app. The engine updates itself.
        if PageStore.update(fetch: { self.fetch($0) }) { DispatchQueue.main.async { self.pageChanged() } }
        let problem = PageStore.refused ?? self.releaseProblem()
        PageStore.refused = nil
        let outcome = self.checkAndInstall()
        DispatchQueue.main.async {
          self.busy = false
          if let problem { self.autoFailed(problem) }
          switch outcome {
          case .current: break
          case .failed(let why): self.autoFailed(why)
          case .relaunching: self.startCountdown(Version.newest([self.installedVersion, Updater.running]))
          }
        }
      case .install:
        self.install()
      }
    }
  }

  /// An automatic update failed. It is retried every 5 minutes, so the fault report and the notice come once for each cause.
  private func autoFailed(_ why: String) {
    Update.log("failed: \(why)")
    guard UpdateText.shouldReportFailure(why, last: lastFailure) else { return }
    lastFailure = why
    AppFaults.shared.report("update", .swift(#fileID, #line, #function, type: "Updater"), ["reason": UpdateText.failureReason(why).rawValue])
    show(UpdateShow(phase: .failed, version: Updater.running, from: Updater.running, error: why))
    guard Settings.notify(.update) else { return }
    post(Note(kind: .update, id: "update-failed", title: "Update failed", body: why, route: Updater.installRoute))
  }
  private var lastFailure: String?

  /// Install now: each download shows its share of the whole, then the engine installs, then the app restarts or it is done.
  private func install() {
    let f = found ?? look()
    let from = Updater.running, v = Updater.shown(f)
    func say(_ s: UpdateShow) { DispatchQueue.main.async { self.show(s) } }
    func end(_ s: UpdateShow) { DispatchQueue.main.async { self.busy = false; self.found = nil; self.show(s) } }
    guard !f.isEmpty else { return end(UpdateShow(phase: .current, version: from, from: from)) }
    let steps = (f.pageBuild == nil ? 0 : 1) + (f.appBuild == nil ? 0 : 1)
    var step = 0, last = -1.0
    let progress: (Double) -> Void = { p in
      let all = UpdateShow.overall(step: step, of: steps, fraction: p)
      guard all - last >= 0.01 || all >= 1 else { return } // one redraw per hundredth
      last = all; say(UpdateShow(phase: .downloading, version: v, from: from, progress: all))
    }
    say(UpdateShow(phase: steps > 0 ? .downloading : .installing, version: v, from: from, progress: steps > 0 ? 0 : nil))
    if f.pageBuild != nil {
      if PageStore.update(fetch: { self.fetch($0) }, archive: { self.fetch($0, timeout: 120, progress: progress) }, retryFailed: true) { DispatchQueue.main.async { self.pageChanged() } }
      step += 1
    }
    if f.engine != nil {
      say(UpdateShow(phase: .installing, version: v, from: from))
      if let why = EngineUpdate.run() { return end(UpdateShow(phase: .failed, version: v, from: from, error: why)) }
    }
    if f.appBuild != nil {
      switch checkAndInstall(progress: progress, retryFailed: true) {
      case .current: break
      case .failed(let why): Update.log("failed: \(why)"); return end(UpdateShow(phase: .failed, version: v, from: from, error: why))
      case .relaunching:
        return DispatchQueue.main.async { self.busy = false; self.found = nil; self.startCountdown(v) }
      }
    }
    end(UpdateShow(phase: .done, version: v ?? Updater.running, from: from))
  }

  /// What is newer than what runs, with nothing installed: the app, the front end and the engine.
  private func look() -> UpdateFound {
    var found = UpdateFound()
    if !Runtime.engineRepo.isEmpty, let feed = readFeed(), Update.isNewer(feed.build, than: currentBuild) { found.appVersion = feed.version; found.appBuild = feed.build }
    if let page = PageStore.available(fetch: { self.fetch($0) }) { found.pageBuild = page.build; found.pageVersion = page.version }
    if let s = EngineUpdate.status(), s.available, let latest = s.latest { found.engine = latest }
    return found
  }

  /// Says "Update available" once for each distinct set of versions, as a notification and in the update window.
  private func tell(_ found: UpdateFound) {
    guard UpdateText.shouldNotify(found, last: Settings.d.string(forKey: "update.notified")) else { return }
    Settings.d.set(found.key, forKey: "update.notified")
    Update.log("ready: \(found.key)")
    self.found = found
    show(UpdateShow(phase: .available, version: Updater.shown(found), from: Updater.running))
    guard Settings.notify(.update) else { return }
    post(Note(kind: .update, id: "update:\(found.key)", title: "Update available", body: found.body, route: Updater.installRoute))
  }

  /// On launch: says "updated" when this build is newer than the last one that ran. The first launch ever only remembers it.
  /// After a restart for an update, the kept What's new version goes back to the version that ran before it, so the page shows
  /// the new features once (no update window over them).
  func announceLaunch() {
    let seen = UpdateText.appUpdated(build: currentBuild, version: Updater.current, stored: Settings.d.string(forKey: "update.lastAppBuild"))
    if let b = seen.store { Settings.d.set(b, forKey: "update.lastAppBuild") }
    if let before = Settings.d.string(forKey: "update.whatsNewFrom") {
      Settings.d.removeObject(forKey: "update.whatsNewFrom")
      if let keep = UpdateText.seenAfterRestart(seen: Settings.d.string(forKey: "seenNotes"), ranBefore: before) { Settings.d.set(keep, forKey: "seenNotes") }
    }
    if let t = seen.note { say(t, id: "app-updated:\(currentBuild)") }
  }

  /// Called with the engine version each read sees: says "updated" when it is newer than the last one seen.
  func engineSeen(_ version: String) {
    let seen = UpdateText.engineChanged(seen: version, stored: Settings.d.string(forKey: "update.lastEngine"))
    if let v = seen.store { Settings.d.set(v, forKey: "update.lastEngine") }
    if let t = seen.note { say(t, id: "engine-updated:\(version)") }
  }

  private func say(_ title: String, id: String) {
    guard Settings.notify(.update) else { return }
    // A little later, so the notification permission request at launch has been answered.
    DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in self?.post(Note(kind: .update, id: id, title: title, body: "Running work keeps going.", route: nil)) }
  }

  /// The first feed that answers and reads: the release tagged "app", else the engine's latest release.
  /// A failed app or page release on main, as the engine repository's `app` release says (scripts/publish-alert.sh): its text, or nil.
  private func releaseProblem() -> String? {
    guard !Runtime.engineRepo.isEmpty else { return nil }
    for what in ["app", "page"] {
      if let url = URL(string: "https://github.com/\(Runtime.engineRepo)/releases/download/app/release-problem-\(what).json"), let d = fetch(url), let t = UpdateText.releaseProblem(d) { return t }
    }
    return nil
  }

  private func readFeed() -> Update.Feed? {
    for url in Update.feedURLs { if let d = fetch(url), let f = Update.parseFeed(d, base: url) { return f } }
    return nil
  }

  private enum Outcome { case current, failed(String), relaunching }
  private var installedPath: URL?
  private var installedVersion: String?

  /// A build whose install failed is remembered and skipped until a newer build is out; Install now tries it again.
  private func checkAndInstall(progress: ((Double) -> Void)? = nil, retryFailed: Bool = false) -> Outcome {
    guard !Runtime.engineRepo.isEmpty else { return .failed("This build does not say where updates come from.") }
    guard let feed = readFeed() else { return .failed("The update feed is not readable.") }
    guard Update.isNewer(feed.build, than: currentBuild) else { return .current }
    if !retryFailed, UpdateText.skipsFailedBuild(feed.build, failed: Settings.d.string(forKey: "update.failedBuild")) { return .current }
    Update.log("found \(feed.version) (build \(feed.build)); this app is build \(currentBuild)")
    let outcome = fetchAndSwap(feed, progress: progress)
    if case .failed = outcome { Settings.d.set(feed.build, forKey: "update.failedBuild") } else { Settings.d.removeObject(forKey: "update.failedBuild") }
    return outcome
  }

  private func fetchAndSwap(_ feed: Update.Feed, progress: ((Double) -> Void)?) -> Outcome {
    let bundle = Bundle.main.bundleURL
    guard bundle.pathExtension == "app" else { return .failed("This copy does not run from an app bundle.") }
    guard FileManager.default.isWritableFile(atPath: bundle.deletingLastPathComponent().path) else { return .failed("The folder that holds the app is not writable.") }

    let fm = FileManager.default
    let tmp = fm.temporaryDirectory.appendingPathComponent("outcome-factory-update-\(UUID().uuidString)")
    let mnt = tmp.appendingPathComponent("mnt")
    var mounted = false
    defer {
      if mounted { _ = shell("/usr/bin/hdiutil", ["detach", mnt.path, "-force"]) }
      try? fm.removeItem(at: tmp)
    }
    do { try fm.createDirectory(at: mnt, withIntermediateDirectories: true) } catch { return .failed("No temporary folder.") }

    let dmg = tmp.appendingPathComponent("OutcomeFactory.dmg")
    var got = download(feed.dmgURL, to: dmg, progress: progress)
    for _ in 1..<3 where !got.ok && UpdateText.retriesDownload(status: got.status) {
      Thread.sleep(forTimeInterval: 5)
      try? fm.removeItem(at: dmg)
      got = download(feed.dmgURL, to: dmg, progress: progress)
    }
    guard got.ok else { return .failed(UpdateText.downloadFailure(status: got.status, error: got.error)) }
    guard let data = try? Data(contentsOf: dmg, options: .mappedIfSafe) else { return .failed("The download is not readable.") }
    let digest = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    guard digest == feed.sha256 else { return .failed("The download does not match its checksum.") }

    let attach = shell("/usr/bin/hdiutil", ["attach", dmg.path, "-readonly", "-nobrowse", "-noautoopen", "-mountpoint", mnt.path])
    guard attach.status == 0 else { return .failed("Could not open the disk image.") }
    mounted = true
    let src = mnt.appendingPathComponent("Outcome Factory.app")
    let fresh = tmp.appendingPathComponent("new/Outcome Factory.app")
    guard shell("/usr/bin/ditto", [src.path, fresh.path]).status == 0 else { return .failed("Could not copy the new app.") }

    guard shell("/usr/bin/codesign", ["--verify", "--deep", "--strict", fresh.path]).status == 0 else { return .failed("The new app's signature is not valid.") }
    let info = shell("/usr/bin/codesign", ["-dv", "--verbose=4", fresh.path])
    guard info.output.split(separator: "\n").contains("TeamIdentifier=\(Update.teamID)") else { return .failed("The new app is signed by someone else.") }
    guard shell("/usr/sbin/spctl", ["-a", "-t", "exec", fresh.path]).status == 0 else { return .failed("macOS does not accept the new app.") }

    // Swap: the old bundle goes to the Trash (or a temp folder), the new one takes its place.
    var old: URL?
    do {
      var out: NSURL?
      do { try fm.trashItem(at: bundle, resultingItemURL: &out); old = out as URL? }
      catch { let aside = tmp.appendingPathComponent("old/Outcome Factory.app"); try fm.createDirectory(at: aside.deletingLastPathComponent(), withIntermediateDirectories: true); try fm.moveItem(at: bundle, to: aside); old = aside }
      try fm.moveItem(at: fresh, to: bundle)
    } catch {
      if let old, !fm.fileExists(atPath: bundle.path) { try? fm.moveItem(at: old, to: bundle) }
      return .failed("Could not replace the app: \(error.localizedDescription)")
    }
    installedPath = bundle; installedVersion = feed.version
    Update.log("installed \(feed.version); starting it")
    return .relaunching
  }

  /// The new app is in place: the window counts down 10 minutes, then the app restarts on it. With Always update
  /// automatically on, it restarts at once, with no prompt.
  private func startCountdown(_ version: String?) {
    countdown = RestartCountdown(start: Date())
    countdownVersion = version
    if Settings.autoRestart { Update.log("restart now: always update automatically"); return restartNow() }
    Update.log("restart in \(RestartCountdown.seconds) seconds")
    tick?.invalidate()
    tick = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.tickCountdown() }
    tickCountdown()
  }

  private func tickCountdown() {
    guard let c = countdown else { return }
    if c.due(Date()) { return restartNow() }
    show(UpdateShow(phase: .restarting, version: countdownVersion, from: nil, seconds: c.remaining(Date()), laters: c.latersLeft))
  }

  /// Later in the update window: the countdown starts again at 10 minutes, at most 3 times.
  func later() {
    guard var c = countdown else { return }
    if c.later(Date()) { countdown = c; Update.log("restart later (\(c.latersLeft) left)") }
    tickCountdown()
  }

  /// Always update automatically in the update window: restart now, and every later update restarts with no prompt.
  func always() {
    Settings.d.set(true, forKey: "update.autoRestart")
    if !Settings.updates { Settings.setUpdates(true) } // later updates install on their own too
    restartNow()
  }

  /// Restart now in the update window, or the countdown ended.
  func restartNow() {
    guard countdown != nil else { return }
    countdown = nil
    tick?.invalidate(); tick = nil
    relaunch()
  }

  private func relaunch() {
    guard let path = installedPath else { return }
    Settings.d.set(Updater.current, forKey: "update.whatsNewFrom") // the new app shows What's new since this version once
    willRelaunch()
    let p = Process()
    p.executableURL = URL(fileURLWithPath: "/usr/bin/open")
    p.arguments = ["-n", path.path]
    do { try p.run() } catch { Update.log("could not start the new app: \(error.localizedDescription)"); return }
    p.waitForEnd()
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { NSApp.terminate(nil) }
  }

  /// Reads a file. With `progress`, it is called with the share read so far (0 to 1) while it reads.
  private func fetch(_ url: URL, timeout: TimeInterval = 20, progress: ((Double) -> Void)? = nil) -> Data? {
    var req = URLRequest(url: url, timeoutInterval: timeout)
    req.cachePolicy = .reloadIgnoringLocalCacheData
    let sem = DispatchSemaphore(value: 0)
    var out: Data?
    let task = URLSession.shared.dataTask(with: req) { d, r, _ in
      if (r as? HTTPURLResponse)?.statusCode == 200 { out = d }
      sem.signal()
    }
    let watch = progress.map { p in task.progress.observe(\.fractionCompleted) { pr, _ in p(pr.fractionCompleted) } }
    task.resume()
    sem.wait()
    watch?.invalidate()
    return out
  }

  private func download(_ url: URL, to dest: URL, progress: ((Double) -> Void)? = nil) -> (ok: Bool, status: Int?, error: String?) {
    let sem = DispatchSemaphore(value: 0)
    var ok = false, status: Int?, error: String?
    var req = URLRequest(url: url, timeoutInterval: 120)
    req.cachePolicy = .reloadIgnoringLocalCacheData
    let task = URLSession.shared.downloadTask(with: req) { tmp, r, e in
      status = (r as? HTTPURLResponse)?.statusCode
      error = e?.localizedDescription
      if let tmp, status == 200 { ok = (try? FileManager.default.moveItem(at: tmp, to: dest)) != nil }
      sem.signal()
    }
    let watch = progress.map { p in task.progress.observe(\.fractionCompleted) { pr, _ in p(pr.fractionCompleted) } }
    task.resume()
    sem.wait()
    watch?.invalidate()
    return (ok, status, error)
  }

  private func shell(_ exe: String, _ args: [String]) -> (status: Int32, output: String) {
    let p = Process()
    p.executableURL = URL(fileURLWithPath: exe)
    p.arguments = args
    let pipe = Pipe()
    p.standardOutput = pipe; p.standardError = pipe
    do { try p.run() } catch { return (-1, "") }
    let data = pipe.fileHandleForReading.readDataToEndOfFile()
    p.waitForEnd()
    return (p.terminationStatus, String(decoding: data, as: UTF8.self))
  }
}

extension Updater {
  /// The app's version as people see it, e.g. 0.3.0.
  static var current: String { Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0" }
}
