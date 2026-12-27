// Reads the engine every 5 seconds into a Snapshot, for the menu bar, the notifications and the metrics.
// Also pauses and resumes the engine: through POST /api/config when the engine offers it, else by setting
// `paused` in its config file, which the engine reads again on its next tick.
import Foundation

final class Monitor {
  private(set) var last: Snapshot?
  private(set) var downFor = 0
  private(set) var wasUpOnce = false
  var onRead: ((Read) -> Void)?
  /// Called with the engine's version (from /api/version) after each read that had one.
  var onEngineVersion: ((String) -> Void)?
  private var seenVersion: String?
  private var versionKnown = false, questionsRouteMissing = false, heldCut = false

  private func get(_ path: String) async -> (Any?, Int) {
    var req = URLRequest(url: URL(string: path, relativeTo: Settings.base)!, timeoutInterval: 3)
    req.cachePolicy = .reloadIgnoringLocalCacheData
    req.engineAuth()
    let began = Date()
    guard let (data, res) = try? await URLSession.shared.data(for: req) else { MenuTimes.shared.add(path, began, ok: false); return (nil, 0) }
    let code = (res as? HTTPURLResponse)?.statusCode ?? 0
    MenuTimes.shared.add(path, began, ok: code < 500) // an answer in time that says no is the engine answering
    return (code == 200 ? try? JSONSerialization.jsonObject(with: data) : nil, code)
  }

  /// The `error` text of an engine's error answer, cut to 200 characters; nil when it holds none.
  private func errorReason(_ path: String) async -> String? {
    var req = URLRequest(url: URL(string: path, relativeTo: Settings.base)!, timeoutInterval: 3)
    req.cachePolicy = .reloadIgnoringLocalCacheData
    req.engineAuth()
    guard let (data, _) = try? await URLSession.shared.data(for: req),
          let e = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String else { return nil }
    let t = e.trimmingCharacters(in: .whitespacesAndNewlines)
    return t.isEmpty ? nil : String(t.prefix(200))
  }

  // The held ticket rows, and the stream that keeps them (a `ticket` message applies; anything that may have lost one is a gap).
  let held = HeldRows()
  private var streaming = false

  /// Opens the engine's event stream and keeps it open: each `ticket` message is applied to the held rows, and a `board` or `reset`
  /// event, a stream that drops or opens again is a gap, so the next read takes the tickets in full. Call once, at start.
  func watch() {
    Task.detached(priority: .utility) {
      var wait = 2.0
      while true {
        var req = URLRequest(url: URL(string: "api/stream", relativeTo: Settings.base)!, timeoutInterval: 86_400)
        req.cachePolicy = .reloadIgnoringLocalCacheData
        req.engineAuth()
        self.held.gap() // a stream that opens again may have missed rows
        if let (bytes, res) = try? await URLSession.shared.bytes(for: req), (res as? HTTPURLResponse)?.statusCode == 200 {
          self.streaming = true; wait = 2
          var p = SSEParser()
          do {
            for try await line in bytes.lines {
              guard let e = p.feed(line) else { continue }
              if e.event == "ticket" { if let row = (try? JSONSerialization.jsonObject(with: Data(e.data.utf8))) as? [String: Any] { self.held.apply(row) } }
              else if e.event == "board" || e.event == "reset" { self.held.gap() }
            }
          } catch { /* the stream dropped */ }
        }
        self.streaming = false; self.held.gap()
        try? await Task.sleep(nanoseconds: UInt64(wait * 1e9)); wait = min(wait * 2, 30)
      }
    }
  }

  // Main thread only: the read in flight, and a read asked for while it ran (a settings change, a pause).
  private var reading = false, again = false

  /// One read. Everything but the handover runs off the main thread: the fetch, the notes, the milestones (they read the
  /// consent file) and the menu's board. On the main thread the refresh froze the window for 5 seconds and more.
  func read() {
    guard !reading else { again = true; return }
    reading = true
    let old = last, down = downFor, wasUp = wasUpOnce
    Task.detached(priority: .utility) {
      let s = await self.snapshot()
      let downFor = s.up ? 0 : down + 1, wasUpOnce = wasUp || s.up
      Usage.milestones(old: old, new: s)
      let notes = Notes.diff(old: old, new: s, downFor: downFor, wasUpOnce: wasUpOnce) { Settings.notify($0) }
      let board = Board(s), sharing = Usage.target != nil
      await MainActor.run {
        self.downFor = downFor; self.wasUpOnce = wasUpOnce
        // While the engine is down, keep the last good read as the baseline, so nothing old is said again on its return.
        self.last = s.up || old == nil ? s : Snapshot(up: false, paused: old!.paused, tickets: old!.tickets, questions: old!.questions)
        self.onRead?(Read(snapshot: s, notes: notes, board: board, sharing: sharing))
        if let v = self.seenVersion { self.onEngineVersion?(v) }
        self.reading = false
        MenuTimes.shared.sendIfDue()
        if self.again { self.again = false; self.read() }
      }
    }
  }

  /// What one read hands the main thread, all of it worked out already.
  struct Read { var snapshot: Snapshot, notes: [Note], board: Board, sharing: Bool }

  /// The held board when there is one, else every page of the ticket list.
  private func readTickets(held: [[String: Any]]?, short: String) async -> (rows: [[String: Any]], cut: Bool) {
    if let held { return (held, heldCut) }
    return await Paging.allCut(size: 1000) { await self.get("api/tickets?limit=1000&offset=\($0)\(short)").0 as? [[String: Any]] }
  }

  func snapshot() async -> Snapshot {
    async let stats = get("api/stats")
    // With the switch on, a closed ticket comes as a short row (no body, no job): the board and the notices need neither.
    let short = Settings.shortClosed ? "&closed=short" : ""
    // A whole held board is the ticket list: the full read after each change stops (the stream keeps it, see watch()).
    let held = HeldRows.canHold(api: Runtime.engineApi) ? self.held.whole : nil
    let began = self.held.begin()
    async let tickets: (rows: [[String: Any]], cut: Bool) = readTickets(held: held, short: short)
    // Runs come newest first, so older pages are read only while they can still fall in the last 24 hours.
    let since = (Date().timeIntervalSince1970 - 86_400) * 1000
    async let runs = Paging.all(size: 200, wantsMore: { (Parse.num($0["started"]) ?? 0) >= since }) { await self.get("api/runs?limit=200&offset=\($0)").0 as? [[String: Any]] }
    async let config = get("api/config")
    let (st, stCode) = await stats
    // The engine's own API version, for the page gate (the package on disk can differ from the engine that runs).
    // Read on a change only: the first read, and the first after the engine did not answer (a restart or an upgrade).
    if stCode == 200, !versionKnown {
      if case let (v?, 200) = await get("api/version") {
        let j = v as? [String: Any]
        if let api = j?["api"] as? String { Runtime.engineApi = api }
        let was = seenVersion
        seenVersion = (j?["version"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        if was != seenVersion { questionsRouteMissing = false }
        versionKnown = true
      }
    }
    guard stCode == 200, let st = st as? [String: Any] else {
      versionKnown = false
      var down = Snapshot(up: false, paused: Self.pausedInFile())
      if stCode >= 400 { down.errorCode = stCode; down.errorReason = await errorReason("api/stats") } // an answer with an error is not silence
      return down
    }
    var s = Snapshot(up: true)
    let (rows, cut) = await tickets
    if held == nil { self.held.full(rows, began: began, hold: streaming); heldCut = cut }
    s.ticketsCut = cut
    s.tickets = Parse.tickets(rows)
    s.runs = Parse.runs(await runs)
    let slots = st["slots"] as? [String: Any]
    s.slotsUsed = Int(Parse.num(slots?["used"]) ?? 0); s.slotsTotal = Int(Parse.num(slots?["total"]) ?? 0)
    s.avgClaimToDoneMs = Parse.num(((st["claim_to_done"] as? [String: Any])?["last5"] as? [String: Any])?["avg_ms"])
    s.totals = st["totals"] as? NSDictionary
    s.alarms = Parse.alarms(st["alarms"])
    s.retryable = Parse.retryable(st["alarms"])
    let (cfg, cfgCode) = await config
    s.paused = cfgCode == 200 ? ((cfg as? [String: Any])?["paused"] as? Bool ?? false) : Self.pausedInFile()
    // The questions: one read of the questions route, when a ticket waits (older engines: the entries of each, at most 30 reads).
    let q = await OpenQuestions.read(waiting: s.tickets, routeMissing: questionsRouteMissing) { await self.get($0) }
    s.questions = q.questions; questionsRouteMissing = q.routeMissing
    return s
  }

  static func pausedInFile() -> Bool { (try? String(contentsOfFile: Settings.configPath, encoding: .utf8)).map(ConfigFile.paused) ?? false }

  /// Try again on a refused call. Returns the engine's error text, or nil when it took the call.
  func retryAlarm(_ key: String) async -> String? {
    var req = URLRequest(url: URL(string: Route.retry(key), relativeTo: Settings.base)!, timeoutInterval: 10)
    req.httpMethod = "POST"; req.setValue("application/json", forHTTPHeaderField: "content-type")
    req.httpBody = Data("{}".utf8)
    req.engineAuth()
    guard let (data, res) = try? await URLSession.shared.data(for: req) else { return "Outcome Factory did not answer." }
    let code = (res as? HTTPURLResponse)?.statusCode ?? 0
    if (200..<300).contains(code) { return nil }
    let e = ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])?["error"] as? String
    let t = e?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    return t.isEmpty ? "Outcome Factory answered with error \(code)." : String(t.prefix(200))
  }

  /// Pause or resume. Returns an error text, or nil when done.
  func setPaused(_ value: Bool) async -> String? {
    var req = URLRequest(url: Settings.base.appendingPathComponent("api/config"), timeoutInterval: 3)
    req.httpMethod = "POST"; req.setValue("application/json", forHTTPHeaderField: "content-type")
    req.httpBody = try? JSONSerialization.data(withJSONObject: ["paused": value])
    req.engineAuth()
    if let (_, res) = try? await URLSession.shared.data(for: req), (res as? HTTPURLResponse)?.statusCode == 200 { return nil }
    let path = Settings.configPath
    guard let text = try? String(contentsOfFile: path, encoding: .utf8) else { return "Outcome Factory has no settings yet. Open the Setup Guide to set it up." }
    guard let next = ConfigFile.setPaused(text, value) else { return "\(path) does not hold a JSON object." }
    do { try next.write(toFile: path, atomically: true, encoding: .utf8) } catch { return "Could not write \(path): \(error.localizedDescription)" }
    return nil
  }
}

/// The menu bar's own reads, timed from the ask to the full answer and sent to the engine about once a minute (POST /api/window-times),
/// beside the window's rows. A timeout or an error is ok false. Rows wait here while the engine is away; at most 500 are kept.
final class MenuTimes {
  static let shared = MenuTimes()
  private let lock = NSLock()
  private var rows: [[String: Any]] = [], lastSent = Date(), sending = false

  func add(_ path: String, _ began: Date, ok: Bool) {
    let row: [String: Any] = ["kind": "read", "what": Route.timed(path), "ms": Int(Date().timeIntervalSince(began) * 1000), "jobs": 0, "ok": ok, "at": Int(Date().timeIntervalSince1970 * 1000)]
    lock.lock(); rows.append(row); if rows.count > 500 { rows.removeFirst(rows.count - 500) }; lock.unlock()
  }

  private func finish(_ took: Bool, _ count: Int) {
    lock.lock(); defer { lock.unlock() }
    if took { rows.removeFirst(min(count, rows.count)) }
    sending = false
  }

  func sendIfDue() {
    lock.lock()
    guard !sending, !rows.isEmpty, Date().timeIntervalSince(lastSent) >= 60 else { lock.unlock(); return }
    sending = true; lastSent = Date(); let batch = rows; lock.unlock()
    Task.detached(priority: .utility) {
      var req = URLRequest(url: Settings.base.appendingPathComponent("api/window-times"), timeoutInterval: 5)
      req.httpMethod = "POST"; req.setValue("application/json", forHTTPHeaderField: "content-type")
      req.httpBody = try? JSONSerialization.data(withJSONObject: ["rows": batch])
      req.engineAuth()
      var took = false
      if let (_, res) = try? await URLSession.shared.data(for: req), let code = (res as? HTTPURLResponse)?.statusCode {
        if (200..<300).contains(code) { took = true }
        // The engine read the batch and refused its rows (400, 413, 422): sent again it is refused again, so the batch is dropped and the refusal is logged
        else if [400, 413, 422].contains(code) { took = true; NSLog("menu times: the engine refused %d rows (HTTP %d); dropped", batch.count, code) }
      }
      self.finish(took, batch.count)
    }
  }
}
