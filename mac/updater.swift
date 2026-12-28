// Automatic updates and usage metrics. Both are off until the person turns them on (onboarding offers them as
// Recommended; Settings turns them off). The decisions live in core.swift (Updates, Metrics); this file does the I/O.
import Cocoa

// ---- Usage metrics: anonymous events to PostHog, only when turned on and the build carries a PostHog key ----------------------------

enum Usage {
  /// The one install id, from the consent file the engine reads too. An install from before that file keeps the id it
  /// had in the app's settings.
  static var installId: String { Consent.read()?.installId ?? syncConsent().installId }

  /// Writes the consent file from the Settings switch: usage sharing on or off, and the install id. Called at start
  /// and on every change of the switch, so the engine reads the same answer.
  @discardableResult
  static func syncConsent() -> Consent {
    Consent.write(usage: Settings.metrics) { Settings.d.string(forKey: "installId") ?? UUID().uuidString.lowercased() }
  }

  /// The person turned usage sharing on or off (the setup guide or Settings).
  static func setMetrics(_ on: Bool) {
    Settings.d.set(on, forKey: "metrics.enabled")
    syncConsent()
  }

  static var osVersion: String { let v = ProcessInfo.processInfo.operatingSystemVersion; return "\(v.majorVersion).\(v.minorVersion).\(v.patchVersion)" }
  static var key: String { Bundle.main.object(forInfoDictionaryKey: "OFPostHogKey") as? String ?? "" }
  static var host: String { Bundle.main.object(forInfoDictionaryKey: "OFPostHogHost") as? String ?? Telemetry.defaultHost }
  static var target: URL? { Telemetry.target(consent: Consent.read(), key: key, host: host) }
  static var sendsNowhere: Bool { key.isEmpty }

  // Events from before the person chose (the setup guide) wait here; they go only if metrics are turned on.
  private static var held: [[String: Any]] = []

  static func make(_ name: String, _ props: [String: Any] = [:]) -> [String: Any]? {
    Telemetry.event(name, props, installId: installId, appVersion: Updater.current, osVersion: osVersion)
  }

  /// Sends one event when metrics are on. Before the person has chosen, it is held instead.
  static func track(_ name: String, _ props: [String: Any] = [:]) {
    guard let e = make(name, props) else { return }
    if !Settings.d.bool(forKey: "metrics.chosen") { held.append(e); return }
    send([e])
  }

  /// Sends one built event now (a fault report), when metrics are on; never held for later.
  static func sendNow(_ e: [String: Any]) { send([e]) }

  /// Sends the one fault report the person tapped Send for, with usage sharing off: this event only, and the
  /// consent file stays as it is.
  static func sendAsked(_ e: [String: Any]) {
    guard let url = Telemetry.target(consent: Consent(usage: true, installId: installId), key: key, host: host) else { return }
    var req = URLRequest(url: url, timeoutInterval: 10)
    req.httpMethod = "POST"; req.setValue("application/json", forHTTPHeaderField: "content-type")
    req.httpBody = Telemetry.body([e], key: key)
    URLSession.shared.dataTask(with: req) { _, _, _ in }.resume()
  }

  /// The person chose in the setup guide: send what was held if they said yes, else drop it.
  static func chose(_ on: Bool) {
    Settings.d.set(true, forKey: "metrics.chosen")
    if on { send(held) }
    held = []
  }

  /// Whole days since this install first ran: the cohort key for retention and time-to-outcome.
  static var installAgeDays: Int {
    let first = (Settings.d.object(forKey: "metrics.firstSeen") as? Date) ?? { let d = Date(); Settings.d.set(d, forKey: "metrics.firstSeen"); return d }()
    return max(0, Int(Date().timeIntervalSince(first) / 86_400))
  }

  /// Outcome events between two reads; each first-time milestone goes out once per install.
  static func milestones(old: Snapshot?, new s: Snapshot) {
    guard s.up, target != nil else { return }
    var done = Set(Settings.d.stringArray(forKey: "metrics.milestones") ?? [])
    let events = Metrics.milestones(old: old, new: s, already: done, installAgeDays: installAgeDays)
    for m in events where m.name.hasPrefix("first_") { done.insert(m.name) }
    Settings.d.set(Array(done), forKey: "metrics.milestones")
    // Runs off the main thread (each read); the events go from the main thread, where `held` lives.
    if !events.isEmpty { DispatchQueue.main.async { for m in events { track(m.name, m.props) } } }
  }

  static func daily(_ s: Snapshot) -> [String: Any]? {
    var p = Metrics.payload(s, installId: installId, appVersion: Updater.current, osVersion: osVersion, installAgeDays: installAgeDays,
                            setup: Metrics.setup(FileManager.default.contents(atPath: Settings.configPath), memoryBytes: ProcessInfo.processInfo.physicalMemory))
    for k in ["install_id", "app_version", "os_version"] { p[k] = nil }
    return make("daily_usage", Telemetry.allowlist?.trim("daily_usage", p) ?? p)
  }

  private static var sending = false
  private static var lastTried: Date?

  /// The summary counts as sent only when PostHog accepts it; a failed send leaves the last-sent time as it was.
  /// The usage report is due and sharing is on: the one case in which a read takes the day's runs. Main thread (reads `lastTried`).
  static var reportDue: Bool {
    Metrics.due(lastSent: Settings.d.object(forKey: "metrics.lastSent") as? Date, lastTried: lastTried) && target != nil
  }

  static func sendIfDue(_ s: Snapshot) {
    let last = Settings.d.object(forKey: "metrics.lastSent") as? Date
    guard !sending, s.up, s.runsRead, Metrics.due(lastSent: last, lastTried: lastTried), target != nil, let e = daily(s) else { return } // due first: target reads the consent file
    let at = Date(); sending = true; lastTried = at
    send([e]) { status in
      DispatchQueue.main.async {
        if let t = Metrics.sentAt(last, status: status, at: at) { Settings.d.set(t, forKey: "metrics.lastSent") }
        sending = false
      }
    }
  }

  /// Posts the events; `done` gets the HTTP status, or nil when no reply came. A batch PostHog accepts is saved, byte for
  /// byte as posted, for the metrics screens.
  private static func send(_ events: [[String: Any]], done: ((Int?) -> Void)? = nil) {
    guard !events.isEmpty, let url = target else { done?(nil); return }
    let body = Telemetry.body(events, key: key)
    var req = URLRequest(url: url, timeoutInterval: 10)
    req.httpMethod = "POST"; req.setValue("application/json", forHTTPHeaderField: "content-type")
    req.httpBody = body
    URLSession.shared.dataTask(with: req) { _, resp, err in
      let status = err == nil ? (resp as? HTTPURLResponse)?.statusCode : nil
      if (200..<300).contains(status ?? 0) { LastSent.save(body) }
      done?(status)
    }.resume()
  }
}
