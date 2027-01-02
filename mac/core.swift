// The app's decisions, with no window code: what the engine state is, what the menu shows, which notifications to send,
// what the usage metrics hold, why the engine is not answering and what fixes it, and how to flip `paused` in the config.
// mac/test.sh compiles this file with mac/tests/main.swift and runs the checks.
import Foundation
import CryptoKit

// ---- When the window page is reloaded to free its memory ---------------------------------------------------------

enum PageMemory {
  /// A page open for an hour that nobody uses is reloaded; so is a page whose web process holds this much, once nobody uses it.
  static let recycleAfter: TimeInterval = 3600, ceiling: UInt64 = 150 << 20
  /// Past this the web process is reloaded even while the person uses the window (the same keep call saves the drafts and the route first),
  /// so a window left open on a busy board all day stays bounded.
  static let hardCeiling: UInt64 = 600 << 20
  /// "Unused": the window is not the key window, or the person has sent no key or click for `quiet` seconds.
  static let quiet: TimeInterval = 300, minAge: TimeInterval = 300
  static func due(age: TimeInterval, footprint: UInt64?, keyWindow: Bool, idle: TimeInterval) -> Bool {
    let unused = !keyWindow || idle >= quiet
    if age >= recycleAfter && !keyWindow { return true }
    guard age >= minAge, let f = footprint else { return false }
    if f >= hardCeiling { return true }
    return unused && f >= ceiling
  }
}

// ---- What the engine says ------------------------------------------------------------------------------------

struct Ticket: Equatable {
  var id: String, title: String, stage: String, parent: String?, job: String?, body: String, updated: Double
  /// The engine's intent ("outcome", "build", "cancelled"), and whether the row is a closed ticket read short (no body or job).
  var intent: String? = nil, short = false
  /// The tracker priority (1 Urgent .. 4 Low, 0 none): an Urgent ticket the engine starts before every other ready ticket.
  var priority = 0
}

/// An alarm the owner can answer with Try again: the engine marks it `retry: true` and names it by `key`.
struct RetryAlarm: Equatable { var key: String, text: String }

/// The Try again presses: a key in flight takes no second press, and a refused call keeps the engine's error text on its alarm.
struct RetryGate: Equatable {
  private(set) var inFlight: Set<String> = []
  private(set) var errors: [String: String] = [:]
  /// True when the press starts a call; false when one is already out (two presses make one call).
  mutating func begin(_ key: String) -> Bool {
    guard inFlight.insert(key).inserted else { return false }
    errors[key] = nil
    return true
  }
  mutating func finish(_ key: String, error: String?) { inFlight.remove(key); errors[key] = error }
  /// An alarm the engine no longer lists has no error to show.
  mutating func keep(only keys: Set<String>) { errors = errors.filter { keys.contains($0.key) } }
}

struct Question: Equatable { var ticket: String, round: Int, text: String, title: String, at: Double }

struct Run: Equatable { var id: String, state: String, started: Double, ended: Double? }

/// One read of the engine. `up == false` means it did not answer.
struct Snapshot: Equatable {
  var up = false
  var paused = false
  var tickets: [Ticket] = []
  var questions: [Question] = []
  var ticketsCut = false // the ticket list stopped at the paging cap (20,000 rows): the board is not whole
  var runs: [Run] = []
  var runsRead = false // the day's runs were read in this snapshot (only when the usage report is due); without it `runs` is empty, not a day with none
  var slotsUsed = 0, slotsTotal = 0
  var avgClaimToDoneMs: Double? = nil
  var retryable: [RetryAlarm] = [] // the alarms marked `retry: true`; none from an engine that sends no such field
  var alarms: [String] = [] // what the engine says needs a person (`GET /api/stats` "alarms"); empty from an engine that gives none
  var errorCode: Int? = nil // the engine answered with this HTTP error code (not up), and its `error` text
  var errorReason: String? = nil
  var totals: NSDictionary? = nil // the engine's lifetime counts (`GET /api/stats`); nil from an engine too old to give them
  var pullRequests: NSDictionary? = nil // the engine's pull request counts (`GET /api/stats`); nil from an engine that gives none
}

/// Reads a list the engine serves in pages: it takes one page after another while the last page was full and `wantsMore`
/// of its last row holds. The engine gives at most 1000 rows a page, so one read would cut a larger board short.
enum Paging {
  static func all(size: Int, maxPages: Int = 20, wantsMore: ([String: Any]) -> Bool = { _ in true },
                  fetch: (Int) async -> [[String: Any]]?) async -> [[String: Any]] {
    await allCut(size: size, maxPages: maxPages, wantsMore: wantsMore, fetch: fetch).rows
  }
  /// As `all`, and `cut` says the last page allowed was full and wanted more: the list goes on past the cap.
  static func allCut(size: Int, maxPages: Int = 20, wantsMore: ([String: Any]) -> Bool = { _ in true },
                     fetch: (Int) async -> [[String: Any]]?) async -> (rows: [[String: Any]], cut: Bool) {
    var out: [[String: Any]] = []
    for n in 0..<maxPages {
      guard let rows = await fetch(n * size) else { break }
      out += rows
      guard rows.count == size, let last = rows.last, wantsMore(last) else { break }
      if n == maxPages - 1 { return (out, true) }
    }
    return (out, false)
  }
}

/// The reads of one tick besides the ticket list: stats and config always. The day's runs (pages of 200, newest first, at most 20 pages)
/// are read only when `wantRuns` is set: their one reader is the daily usage report.
enum TickReads {
  static func read(wantRuns: Bool, now: Date = Date(), get: @escaping (String) async -> (Any?, Int)) async -> (stats: (Any?, Int), config: (Any?, Int), runs: [[String: Any]]?) {
    async let stats = get("api/stats")
    async let config = get("api/config")
    var runs: [[String: Any]]? = nil
    if wantRuns {
      // Runs come newest first, so older pages are read only while they can still fall in the last 24 hours.
      let since = (now.timeIntervalSince1970 - 86_400) * 1000
      runs = await Paging.all(size: 200, wantsMore: { (Parse.num($0["started"]) ?? 0) >= since }) { await get("api/runs?limit=200&offset=\($0)").0 as? [[String: Any]] }
    }
    return (await stats, await config, runs)
  }
}

/// The open questions of the waiting tickets: one read of the questions route (`GET /api/questions?state=open`, the page's own),
/// and for an older engine without it the entries of each waiting ticket (at most 30 reads). No waiting ticket: no read.
enum OpenQuestions {
  static let route = "api/questions?state=open&limit=1000"
  /// `missing`: the engine has no such route (404 or 405), so the next ticks go straight to the old reads.
  static func read(waiting: [Ticket], routeMissing: Bool, get: @escaping (String) async -> (Any?, Int)) async -> (questions: [Question], routeMissing: Bool) {
    let waiting = Array(waiting.filter { $0.stage == "waiting" })
    if waiting.isEmpty { return ([], routeMissing) }
    var missing = routeMissing
    if !missing {
      let (v, code) = await get(route)
      if code == 200, let rows = v as? [[String: Any]] {
        let byId = Dictionary(waiting.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        return (rows.compactMap { r in
          guard let id = Parse.str(r["ticket"]), let t = byId[id] else { return nil }
          return Question(ticket: id, round: Int(Parse.num(r["round"]) ?? 0), text: Parse.str(r["text"]) ?? "", title: t.title, at: Parse.num(r["at"]) ?? t.updated)
        }, false)
      }
      if code == 404 || code == 405 { missing = true }
    }
    let each = Array(waiting.prefix(30))
    let out = await withTaskGroup(of: Question?.self) { g -> [Question] in
      for t in each { g.addTask { Parse.openQuestion(ticket: t, entries: ((await get("api/tickets/\(Route.enc(t.id))")).0 as? [String: Any])?["entries"]) } }
      var out: [Question] = []
      for await q in g { if let q { out.append(q) } }
      return out
    }
    return (out, missing)
  }
}

enum Parse {
  /// The engine's alarms as lines: text, or objects with a text or message.
  static func alarms(_ v: Any?) -> [String] {
    (v as? [Any] ?? []).compactMap { a in (a as? String) ?? ((a as? [String: Any]).flatMap { ($0["text"] ?? $0["message"]) as? String }) }.filter { !$0.isEmpty }
  }
  /// The alarms the engine marks `retry: true`, with their `key`. An alarm with no key or no `retry: true` is not one.
  static func retryable(_ v: Any?) -> [RetryAlarm] {
    (v as? [Any] ?? []).compactMap { a in
      guard let o = a as? [String: Any], o["retry"] as? Bool == true, let key = o["key"] as? String, !key.isEmpty else { return nil }
      let text = (o["text"] ?? o["message"]) as? String ?? ""
      return RetryAlarm(key: key, text: text.isEmpty ? key : text)
    }
  }
  /// The alarm that says Claude is not signed in (its text starts "Claude is not signed in").
  static func claudeAlarm(_ lines: [String]) -> String? { lines.first { $0.hasPrefix("Claude is not signed in") } }
  static func num(_ v: Any?) -> Double? { (v as? NSNumber)?.doubleValue }
  static func str(_ v: Any?) -> String? { v as? String }

  static func tickets(_ json: Any?) -> [Ticket] {
    (json as? [[String: Any]] ?? []).compactMap { t in
      guard let id = str(t["id"]) else { return nil }
      return Ticket(id: id, title: str(t["title"]) ?? id, stage: str(t["stage"]) ?? "new", parent: str(t["parent"]),
                    job: str(t["job"]), body: str(t["body"]) ?? "", updated: num(t["updated"]) ?? 0,
                    intent: str(t["intent"]), short: t["short"] as? Bool ?? false, priority: Int(num(t["priority"]) ?? 0))
    }
  }

  static func runs(_ json: Any?) -> [Run] {
    (json as? [[String: Any]] ?? []).compactMap { r in
      guard let id = str(r["id"]) else { return nil }
      return Run(id: id, state: str(r["state"]) ?? "", started: num(r["started"]) ?? 0, ended: num(r["ended"]))
    }
  }

  /// The open question of a ticket: the newest question round with no answer (the engine's rule, and web/model/questions.js openQuestion).
  static func openQuestion(ticket: Ticket, entries: Any?) -> Question? {
    let es = entries as? [[String: Any]] ?? []
    guard let q = es.last(where: { str($0["kind"]) == "question" }) else { return nil }
    let round = Int(num(q["round"]) ?? 0)
    if es.contains(where: { str($0["kind"]) == "answer" && Int(num($0["round"]) ?? -1) == round }) { return nil }
    let body = q["body"] as? [String: Any]
    return Question(ticket: ticket.id, round: round, text: str(body?["text"]) ?? "", title: ticket.title, at: num(q["at"]) ?? ticket.updated)
  }
}

// ---- What the menu bar shows ---------------------------------------------------------------------------------

enum EngineState: String { case down = "Not answering", paused = "Paused", waiting = "Needs you", running = "Running", idle = "Idle" }

struct Board: Equatable {
  var state: EngineState
  var building = 0, toMerge = 0, doneToday = 0, stopped = 0
  /// Outcomes, the unit a person queues: a top-level ticket and everything under it. Running: one of its tickets runs.
  /// Open: one of its tickets is not done. The menu counts these, never tickets, so "2 running" can't read as 2 of 3 outcomes.
  var runningOutcomes = 0, openOutcomes = 0
  var questions: [Question] = []
  var ticketsCut = false
  /// The urgent fixes the engine runs first: tickets of tracker priority 1 that are ready or running, running ones first, then by id.
  /// The menu bar item and the Dock badge show their count; the page's own list is web/model/urgent.js.
  var urgent: [Ticket] = []
  /// The engine's alarm that says Claude is not signed in, whole: a held run waits on it, and the menu offers the way forward.
  var claudeAlarm: String?
  /// The alarms that offer Try again.
  var retryable: [RetryAlarm] = []
  /// The engine is down but answered with an HTTP error: its code and reason. The pill says "Error 500", never "Not answering".
  var errorCode: Int?
  var errorReason: String?

  /// Building: a ticket at stage running. Waiting to merge: a waiting ticket with no open question (it waits on a check:
  /// a merge, CI). Done today: a ticket that reached done since local midnight.
  init(_ s: Snapshot, now: Date = Date(), calendar: Calendar = .current) {
    let asks = Set(s.questions.map(\.ticket))
    let midnight = calendar.startOfDay(for: now).timeIntervalSince1970 * 1000
    building = s.tickets.filter { $0.stage == "running" }.count
    let parentOf = Dictionary(s.tickets.map { ($0.id, $0.parent) }, uniquingKeysWith: { a, _ in a })
    func top(_ id: String) -> String { // its topmost parent; a parent missing from the read is the top
      var at = id, seen: Set<String> = [id]
      while case let p?? = parentOf[at], seen.insert(p).inserted { at = p }
      if case let p?? = parentOf[at] { return p }
      return at
    }
    runningOutcomes = Set(s.tickets.filter { $0.stage == "running" }.map { top($0.id) }).count
    openOutcomes = max(runningOutcomes, Set(s.tickets.filter { $0.stage != "done" && $0.stage != "cancelled" }.map { top($0.id) }).count)
    toMerge = s.tickets.filter { $0.stage == "waiting" && !asks.contains($0.id) }.count
    doneToday = s.tickets.filter { $0.stage == "done" && $0.updated >= midnight }.count
    stopped = s.tickets.filter { $0.stage == "stopped" }.count
    questions = s.questions.sorted { $0.at < $1.at }
    ticketsCut = s.up && s.ticketsCut
    if s.up { urgent = s.tickets.filter { $0.priority == 1 && ($0.stage == "ready" || $0.stage == "running") && Rules.isOpen($0.intent) }.sorted { ($0.stage == "running") != ($1.stage == "running") ? $0.stage == "running" : $0.id.localizedStandardCompare($1.id) == .orderedAscending } }
    if s.up { claudeAlarm = Parse.claudeAlarm(s.alarms); retryable = s.retryable }
    if !s.up { state = .down; errorCode = s.errorCode; errorReason = s.errorReason }
    else if s.paused { state = .paused }
    else if !questions.isEmpty { state = .waiting }
    else if building > 0 || s.slotsUsed > 0 { state = .running }
    else { state = .idle }
  }

  var stateLine: String {
    switch state {
    case .down: return errorCode.map { "Outcome Factory error \($0)" } ?? "Outcome Factory does not answer"
    case .paused: return "Outcome Factory paused"
    case .waiting: return questions.count == 1 ? "Needs you: 1 question" : "Needs you: \(questions.count) questions"
    case .running: return "Outcome Factory running"
    case .idle: return "Outcome Factory idle"
    }
  }
  /// The urgent fixes line of the menu: how many run first. Empty when none does.
  var urgentLine: String { urgent.isEmpty ? "" : urgent.count == 1 ? "1 urgent fix runs first" : "\(urgent.count) urgent fixes run first" }
  var countsLine: String {
    let n = { (k: Int, w: String) in "\(k) \(w)\(k == 1 ? "" : "s")" }
    return "\(runningOutcomes) of \(n(openOutcomes, "outcome")) running · \(n(toMerge, "ticket")) to merge · \(n(doneToday, "ticket")) done today"
  }
}

/// The page route a ticket, question or outcome opens (the hash routes of web/model/route.js).
enum Route {
  static func enc(_ s: String) -> String { s.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(CharacterSet(charactersIn: "-_."))) ?? s }
  /// A read's route as a timing row names it: no query, the ticket id as {id} (never a name or id in a row).
  static func timed(_ path: String) -> String {
    var parts = (path.split(separator: "?").first.map(String.init) ?? path).split(separator: "/").map(String.init)
    if parts.first == "api" { parts.removeFirst() }
    if parts.count > 1, parts[0] == "tickets" { parts[1] = "{id}" }
    return "GET " + parts.joined(separator: "/")
  }
  /// The engine route that tries a refused call again.
  static func retry(_ key: String) -> String { "api/alarms/\(enc(key))/retry" }
  static func needs(_ id: String) -> String { "#/needs/\(enc(id))" }
  static func ticket(_ id: String) -> String { "#/ticket/\(enc(id))" }
  static func outcome(_ id: String) -> String { "#/outcomes/\(enc(id))" }
  /// What the person typed in "Open a ticket": an id like OF-12, or a tracker link that ends in one.
  static func ticketId(fromInput raw: String) -> String? {
    let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !s.isEmpty else { return nil }
    let last = s.split(separator: "/").map(String.init).last(where: { $0.range(of: #"^[A-Za-z][A-Za-z0-9]*-\d+$"#, options: .regularExpression) != nil })
    if let last { return last.uppercased() }
    return s.range(of: #"^[A-Za-z0-9_.:-]+$"#, options: .regularExpression) != nil ? s : nil
  }
}

// ---- Notifications -------------------------------------------------------------------------------------------

enum NoteKind: String, CaseIterable { case question, stopped, outcomeDone, engineDown, update
  var setting: String { "notify." + rawValue }
  var label: String {
    switch self {
    case .question: return "A question needs you"
    case .stopped: return "A ticket stopped"
    case .outcomeDone: return "An outcome is done"
    case .engineDown: return "Outcome Factory does not answer"
    case .update: return "An update is ready or installed"
    }
  }
}

struct Note: Equatable { var kind: NoteKind, id: String, title: String, body: String, route: String? }

/// Rules the page shares (web/model/rules.js); tests/vectors/rules.json holds the answers both give.
enum Rules {
  static let doneHeading = #"(?im)^[ \t]*#*[ \t]*(done when|kept true when)[ \t]*:?[ \t]*$"#
  static func isDoneHeading(_ line: String) -> Bool { line.range(of: doneHeading, options: .regularExpression) != nil }
  static func isOpen(_ intent: String?) -> Bool { (intent ?? "open") == "open" }
}

enum Notes {
  /// A ticket is an outcome when another ticket names it as parent, or when it is top-level and has a Done when heading
  /// ("## Done when", or the plain "Done when" line the app's New outcome page writes). A short row has no body: its intent says.
  static func outcomeIds(_ ts: [Ticket]) -> Set<String> {
    let parents = Set(ts.compactMap(\.parent))
    return Set(ts.filter { parents.contains($0.id) || ($0.parent == nil && ($0.short ? $0.intent == "outcome" : $0.body.range(of: Rules.doneHeading, options: .regularExpression) != nil)) }.map(\.id))
  }

  /// What changed between two reads that a person must hear about. Routine progress (a run started, a ticket moved
  /// to running or done) sends nothing; only the four kinds below do (the update notes come from the updater, not from a read). The first read (`old == nil`) sends nothing:
  /// it is the baseline. `downFor` counts the reads in a row that failed; the engine is "down" after 3.
  static func diff(old: Snapshot?, new: Snapshot, downFor: Int, wasUpOnce: Bool, enabled: (NoteKind) -> Bool) -> [Note] {
    guard let old else { return [] }
    var out: [Note] = []
    if !new.up {
      if downFor == 3 && wasUpOnce && enabled(.engineDown) {
        out.append(Note(kind: .engineDown, id: "engine-down", title: "Outcome Factory does not answer", body: "No answer for 15 seconds.", route: nil))
      }
      return out
    }
    guard old.up else { return out } // the first read after the engine comes back is a new baseline
    let had = Set(old.questions.map { "\($0.ticket)#\($0.round)" })
    if enabled(.question) {
      for q in new.questions where !had.contains("\(q.ticket)#\(q.round)") {
        out.append(Note(kind: .question, id: "q:\(q.ticket):\(q.round)", title: "\(q.ticket) needs you", body: q.text.isEmpty ? q.title : q.text, route: Route.needs(q.ticket)))
      }
    }
    let was = Dictionary(old.tickets.map { ($0.id, $0.stage) }, uniquingKeysWith: { a, _ in a })
    let outs = outcomeIds(new.tickets)
    for t in new.tickets {
      guard let before = was[t.id], before != t.stage else { continue }
      if t.stage == "stopped" && enabled(.stopped) {
        out.append(Note(kind: .stopped, id: "s:\(t.id)", title: "\(t.id) stopped", body: t.title, route: Route.ticket(t.id)))
      }
      if t.stage == "done" && outs.contains(t.id) && enabled(.outcomeDone) {
        out.append(Note(kind: .outcomeDone, id: "o:\(t.id)", title: "Outcome \(t.id) is done", body: t.title, route: Route.outcome(t.id)))
      }
    }
    return out
  }
}

// ---- Pause and resume: the engine reads `paused` from its config and takes a change on the next tick ----------------

enum ConfigFile {
  /// Sets `"paused": value` in the config text and keeps everything else as written. A config with no `paused` key gets one.
  static func setPaused(_ text: String, _ value: Bool) -> String? {
    let re = try! NSRegularExpression(pattern: #""paused"\s*:\s*(true|false)"#)
    let range = NSRange(text.startIndex..., in: text)
    if let m = re.firstMatch(in: text, range: range), let r = Range(m.range, in: text) {
      return text.replacingCharacters(in: r, with: "\"paused\": \(value)")
    }
    guard let brace = text.firstIndex(of: "{") else { return nil }
    let rest = text[text.index(after: brace)...].trimmingCharacters(in: .whitespacesAndNewlines)
    return text.replacingCharacters(in: brace...brace, with: rest.hasPrefix("}") ? "{ \"paused\": \(value)" : "{\n  \"paused\": \(value),")
  }
  static func paused(_ text: String) -> Bool {
    text.range(of: #""paused"\s*:\s*true"#, options: .regularExpression) != nil
  }
  /// The one workstream a new factory starts with: it takes every outcome, 2 at a time (as `outcome-factory init` writes it).
  static let defaultLanes: [[String: Any]] = [["id": "main", "catchAll": true, "slots": 2]]
  /// A settings file with no workstream gets the default; one that has any keeps its own.
  static func needsLanes(_ config: [String: Any]?) -> Bool {
    guard let config else { return false }
    return ((config["lanes"] as? [Any]) ?? []).isEmpty
  }
}

// ---- Usage metrics: counts and timings only --------------------------------------------------------------------

enum Metrics {
  /// A key the engine sends (a stage or a run state) goes out only when it is a short lower-case word; anything else
  /// becomes "other", so no free text can leave in a key.
  static func safeKey(_ k: String) -> String { k.range(of: #"^[a-z][a-z_]{0,19}$"#, options: .regularExpression) != nil ? k : "other" }

  static func median(_ xs: [Double]) -> Double? {
    guard !xs.isEmpty else { return nil }
    let s = xs.sorted(); let n = s.count
    return n % 2 == 1 ? s[n / 2] : (s[n / 2 - 1] + s[n / 2]) / 2
  }

  /// The engine's pull request counts, each only when it is a whole number zero or above: a count the engine does not give
  /// is unknown, never 0.
  static func pullRequests(_ v: NSDictionary?) -> [String: Int] {
    var out: [String: Int] = [:]
    for k in ["opened", "merged", "open"] {
      guard let n = v?[k] as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(), let i = Int(exactly: n.doubleValue), i >= 0 else { continue }
      out[k] = i
    }
    return out
  }

  /// The tools an install is set up with, read from the engine's config. Only the words listed here can leave; any
  /// other tracker or agent reads "other", so a private tool's name stays on the machine.
  static func setup(_ config: Data?, memoryBytes: UInt64) -> [String: Any] {
    var out: [String: Any] = ["memory_gb": Int((Double(memoryBytes) / 1_073_741_824).rounded())]
    #if arch(arm64)
    out["chip"] = "apple"
    #else
    out["chip"] = "intel"
    #endif
    guard let config, let c = (try? JSONSerialization.jsonObject(with: config)) as? [String: Any] else { return out }
    let a = c["adapters"] as? [String: Any] ?? [:]
    let tracker = (a["tracker"] as? [String: Any]).map { $0["kind"] as? String ?? "other" } ?? "local"
    out["tracker"] = ["linear", "local"].contains(tracker) ? tracker : "other"
    let agent = a["agent"] as? [String: Any]
    let chosen = (c["companions"] as? [String: Any])?["agent"] as? String
    let preset = agent?["cmd"] != nil ? "other" : agent?["preset"] as? String ?? (agent == nil ? chosen : nil) ?? "claude-code"
    out["agent"] = ["claude-code", "codex", "gemini-cli"].contains(preset) ? preset.replacingOccurrences(of: "-", with: "_") : "other"
    out["chat"] = a["chat"] is [String: Any]
    out["repos"] = (a["repos"] as? [String: Any])?.count ?? 0
    return out
  }

  /// The exact body that is sent. Counts, timings, the app and OS versions and a random install id; never a ticket
  /// title or body, a repository, a person, a key or a path. `day` is the 24 hours before `now`.
  static func payload(_ s: Snapshot, installId: String, appVersion: String, osVersion: String, now: Date = Date(), installAgeDays: Int? = nil, setup: [String: Any]? = nil) -> [String: Any] {
    let since = (now.timeIntervalSince1970 - 86_400) * 1000
    let weekSince = (now.timeIntervalSince1970 - 7 * 86_400) * 1000
    let outs = Notes.outcomeIds(s.tickets)
    let outTickets = s.tickets.filter { outs.contains($0.id) }
    let children = s.tickets.filter { $0.parent != nil }.count
    var stages: [String: Int] = [:]
    for t in s.tickets { stages[safeKey(t.stage), default: 0] += 1 }
    let day = s.runs.filter { $0.started >= since }
    var byState: [String: Int] = [:]
    for r in day { byState[safeKey(r.state), default: 0] += 1 }
    let failures = byState.filter { ["failed", "cancelled", "paused", "other"].contains($0.key) }
    let durations = day.compactMap { r in r.ended.map { $0 - r.started } }.filter { $0 >= 0 }
    var timings: [String: Any] = ["runs_measured": durations.count]
    if let m = median(durations) { timings["run_median_ms"] = Int(m) }
    if let a = s.avgClaimToDoneMs { timings["claim_to_done_avg_ms"] = Int(a) }
    var out: [String: Any] = [
      "schema": 2,
      "diag_schema": 1,
      "install_id": installId,
      "app_version": appVersion,
      "os_version": osVersion,
      "engine_up": s.up,
      "tickets": ["total": s.tickets.count, "by_stage": stages],
      "runs_24h": ["total": day.count, "by_state": byState],
      "failures_24h": failures,
      "timings_24h": timings,
      "slots": ["used": s.slotsUsed, "total": s.slotsTotal],
      // Outcomes: what the work delivered. Counts only; an outcome is a ticket with children or a "Done when" line.
      "outcomes": ["total": outTickets.count, "done": outTickets.filter { $0.stage == "done" }.count,
                   "done_24h": outTickets.filter { $0.stage == "done" && $0.updated >= since }.count,
                   "done_7d": outTickets.filter { $0.stage == "done" && $0.updated >= weekSince }.count,
                   "open": outTickets.filter { $0.stage != "done" && $0.stage != "stopped" }.count],
      "delivery": ["done_24h": s.tickets.filter { $0.stage == "done" && $0.updated >= since }.count,
                   "done_7d": s.tickets.filter { $0.stage == "done" && $0.updated >= weekSince }.count,
                   "child_tickets": children],
      "questions_open": s.questions.count,
      "paused": s.paused,
    ]
    if let a = installAgeDays { out["install_age_days"] = a }
    if let setup { out["setup"] = setup }
    if let t = s.totals as? [String: Any] { out["totals"] = t }
    let pulls = pullRequests(s.pullRequests)
    if !pulls.isEmpty { out["pull_requests"] = pulls }
    return out
  }

  /// The one-time and per-outcome events between two reads: an outcome that just reached done, and the first time an
  /// install ever finishes a ticket or an outcome. `already` holds the milestones this install sent before.
  static func milestones(old: Snapshot?, new: Snapshot, already: Set<String>, installAgeDays: Int) -> [(name: String, props: [String: Any])] {
    guard let old else { return [] }
    let was = Dictionary(old.tickets.map { ($0.id, $0.stage) }, uniquingKeysWith: { a, _ in a })
    let outs = Notes.outcomeIds(new.tickets)
    var out: [(name: String, props: [String: Any])] = []
    var firstTicket = false, firstOutcome = false
    for t in new.tickets where t.stage == "done" {
      guard let before = was[t.id], before != "done" else { continue }
      if outs.contains(t.id) {
        let kids = new.tickets.filter { $0.parent == t.id }.count
        out.append((name: "outcome_done", props: ["child_tickets": kids, "install_age_days": installAgeDays]))
        firstOutcome = true
      }
      firstTicket = true
    }
    if firstTicket && !already.contains("first_ticket_done") { out.append((name: "first_ticket_done", props: ["install_age_days": installAgeDays])) }
    if firstOutcome && !already.contains("first_outcome_done") { out.append((name: "first_outcome_done", props: ["install_age_days": installAgeDays])) }
    return out
  }

  static func json(_ p: [String: Any]) -> String {
    let d = (try? JSONSerialization.data(withJSONObject: p, options: [.prettyPrinted, .sortedKeys])) ?? Data()
    return String(decoding: d, as: UTF8.self)
  }

  /// The usage summary goes at most every 6 hours. Its event keeps the name `daily_usage`, so the history stays one series.
  /// A failed send tries again after 5 minutes, so a dead network is not hit on every read.
  static func due(lastSent: Date?, lastTried: Date? = nil, now: Date = Date()) -> Bool {
    if let t = lastTried, now.timeIntervalSince(t) < 5 * 60 { return false }
    return lastSent.map { now.timeIntervalSince($0) >= 6 * 3600 } ?? true
  }

  /// The last-sent time after one send: it moves only when PostHog accepted the report (a 2xx reply).
  static func sentAt(_ last: Date?, status: Int?, at: Date) -> Date? { (200..<300).contains(status ?? 0) ? at : last }
}

// ---- Setup import: the lines `outcome-factory install` prints ------------------------------------------------------

/// `install` prints one line per check: "PASS link <to>: <state>", "FAIL tool <name> (fix: <fix>)", and doctor's
/// "PASS <name>: <detail>" / "FAIL <name>: <detail> (fix: <fix>)". Anything else is ignored.
enum SetupImport {
  static func parse(_ text: String) -> [[String: Any]] {
    text.split(separator: "\n").compactMap { raw in
      var l = raw.trimmingCharacters(in: .whitespaces)
      let ok: Bool
      if l.hasPrefix("PASS ") { ok = true } else if l.hasPrefix("FAIL ") { ok = false } else { return nil }
      l = String(l.dropFirst(5))
      var fix = ""
      if l.hasSuffix(")"), let r = l.range(of: " (fix: ", options: .backwards) { fix = String(l[r.upperBound...].dropLast()); l = String(l[..<r.lowerBound]) }
      var kind = "check"
      for k in ["link", "tool"] where l.hasPrefix(k + " ") { kind = k; l = String(l.dropFirst(k.count + 1)) }
      let parts = l.split(separator: ":", maxSplits: 1).map { $0.trimmingCharacters(in: .whitespaces) }
      return ["ok": ok, "kind": kind, "name": parts.first ?? l, "detail": parts.count > 1 ? parts[1] : "", "fix": fix]
    }
  }
}

// ---- Telemetry: anonymous events to PostHog -------------------------------------------------------------------------

/// The one list of what may be sent: the engine's `telemetry-allowlist.json`, bundled in the app. Every event and every
/// field of it is checked here, field by field, before it is sent; anything not listed, or a string that holds a path, an
/// email or a title, refuses the whole event. The engine checks its own events against the same file.
struct Allowlist {
  let events: [String: [String: Any]]   // event name -> its fields
  let common: [String: Any]             // fields every event carries

  init?(data: Data?) {
    guard let data, let j = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
          let ev = j["events"] as? [String: Any], let common = j["common"] as? [String: Any] else { return nil }
    events = ev.compactMapValues { ($0 as? [String: Any])?["fields"] as? [String: Any] }
    self.common = common
  }
  private init(events: [String: [String: Any]], common: [String: Any]) { self.events = events; self.common = common }

  /// This list, with the events only `other` lists: the engine the app carries can be older than the app's own copy,
  /// which then holds the app's newest events. An event both list is checked against this one.
  func adding(_ other: Allowlist?) -> Allowlist {
    guard let other else { return self }
    return Allowlist(events: events.merging(other.events) { mine, _ in mine }, common: common)
  }

  static let source = #"^[a-z][a-z0-9_-]*(/[A-Za-z0-9][A-Za-z0-9_-]*)*\.(swift|js|mjs)$"#
  static let symbol = #"^[A-Za-z_$][A-Za-z0-9_$]*(\.[A-Za-z_$][A-Za-z0-9_$]*)*$"#

  private static func isBool(_ v: Any) -> Bool { CFGetTypeID(v as AnyObject) == CFBooleanGetTypeID() }
  private static func listed(_ v: Any, _ f: [String: Any]) -> Bool {
    guard let vs = f["values"] as? [Any] else { return true }
    return vs.contains { ($0 as AnyObject).isEqual(v as AnyObject) }
  }

  /// Why this value may not go under field `f`, or nil when it may.
  private static func problem(_ v: Any, _ f: [String: Any], at: String) -> String? {
    if !["source", "app_source"].contains(f["type"] as? String ?? ""), let s = v as? String, s.range(of: #"[\s/\\@~:]"#, options: .regularExpression) != nil { return "\(at) holds a path, an email or a title" }
    switch f["type"] as? String {
    case "source", "app_source":
      guard let s = v as? String, s.count <= 120, s.range(of: source, options: .regularExpression) != nil else { return "\(at) is not a file of our own code" }
    case "symbol":
      guard let s = v as? String, s.count <= 80, s.range(of: symbol, options: .regularExpression) != nil else { return "\(at) is not a function name" }
    case "number":
      guard !isBool(v), let n = v as? NSNumber, n.doubleValue.isFinite, n.doubleValue >= 0 else { return "\(at) is not a number zero or above" }
    case "boolean":
      guard isBool(v) else { return "\(at) is not true or false" }
    case "word":
      guard v is String else { return "\(at) is not one of its listed words" }
    case "version":
      guard let s = v as? String, s.range(of: #"^\d+(\.\d+){0,3}$"#, options: .regularExpression) != nil else { return "\(at) is not a version" }
    case "null":
      guard v is NSNull else { return "\(at) is not empty" }
    case "counts":
      guard let m = v as? [String: Any] else { return "\(at) is not a set of counts" }
      let keys = f["keys"] as? [String] ?? []
      for (k, n) in m.sorted(by: { $0.key < $1.key }) {
        guard keys.contains(k) else { return "\(at).\(k) is not on the telemetry allowlist" }
        if let p = problem(n, ["type": "number"], at: "\(at).\(k)") { return p }
      }
    case "group":
      guard let m = v as? [String: Any] else { return "\(at) is not a group" }
      return group(m, f["fields"] as? [String: Any] ?? [:], at: at)
    default:
      return "\(at) has an unknown type"
    }
    return listed(v, f) ? nil : "\(at) is not one of its listed words"
  }

  private static func group(_ m: [String: Any], _ fields: [String: Any], at: String) -> String? {
    for (k, x) in m.sorted(by: { $0.key < $1.key }) {
      guard let f = fields[k] as? [String: Any] else { return "\(at).\(k) is not on the telemetry allowlist" }
      if let p = problem(x, f, at: "\(at).\(k)") { return p }
    }
    return nil
  }

  /// Why this event may not be sent, or nil when every field of it is on the list and every required field is there.
  /// `properties` is the whole set that leaves, the common fields included.
  func problem(_ name: String, _ properties: [String: Any]) -> String? {
    guard let fields = events[name] else { return "\(name) is not on the telemetry allowlist" }
    for k in fields.keys.sorted() where (fields[k] as? [String: Any])?["required"] as? Bool == true && properties[k] == nil { return "\(name).\(k) is required and missing" }
    return Allowlist.group(properties, fields.merging(common) { a, _ in a }, at: name)
  }

  /// Keeps only what the list names: counts under listed keys, fields of listed groups. For what the engine reports
  /// (its stages and lifetime counts), so a newer engine's new word is left out instead of refusing the whole summary.
  func trim(_ name: String, _ props: [String: Any]) -> [String: Any] {
    func fit(_ m: [String: Any], _ fields: [String: Any]) -> [String: Any] {
      var out: [String: Any] = [:]
      for (k, v) in m {
        guard let f = fields[k] as? [String: Any] else { continue }
        switch f["type"] as? String {
        case "group": if let g = v as? [String: Any] { out[k] = fit(g, f["fields"] as? [String: Any] ?? [:]) }
        case "counts":
          let keys = f["keys"] as? [String] ?? []
          if let c = v as? [String: Any] { out[k] = c.filter { keys.contains($0.key) } }
        default: if Allowlist.problem(v, f, at: k) == nil { out[k] = v }
        }
      }
      return out
    }
    return fit(props, events[name] ?? [:])
  }
}

enum Telemetry {
  static let defaultHost = "https://us.i.posthog.com"
  static let uuid = #"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"#

  /// The bundled list: the engine's copy inside the app, with the events only the app's own copy has (an engine
  /// older than this app lacks them); else the app's own copy. No list: nothing is sent.
  static var allowlist: Allowlist? = {
    let lists = bundledFiles.compactMap { Allowlist(data: $0) }
    return lists.first.map { $0.adding(lists.dropFirst().first) }
  }()

  /// The allowlist as the Settings page reads it (its words and fields): the first file that reads, with the events
  /// only a later one lists, and the `shown` words from the first file that has them. Same order as `allowlist`.
  static func pageList(_ files: [Data?]) -> [String: Any]? {
    let lists = files.compactMap { d in d.flatMap { (try? JSONSerialization.jsonObject(with: $0)) as? [String: Any] } }.filter { $0["events"] is [String: Any] }
    guard var out = lists.first else { return nil }
    var events = out["events"] as? [String: Any] ?? [:]
    for l in lists.dropFirst() { events.merge(l["events"] as? [String: Any] ?? [:]) { mine, _ in mine } }
    out["events"] = events
    if out["shown"] == nil, let shown = lists.first(where: { $0["shown"] != nil })?["shown"] { out["shown"] = shown }
    return out
  }
  /// The two bundled copies, the engine's first.
  static var bundledFiles: [Data?] {
    ["engine/src/telemetry-allowlist.json", "telemetry-allowlist.json"].map { name in Bundle.main.resourceURL.flatMap { FileManager.default.contents(atPath: $0.appendingPathComponent(name).path) } }
  }

  /// One PostHog event, or nil when the list refuses it (or there is no list, or the install id is not a random one).
  /// The random install id is the only id: no person profile, no location, and no network address (`$ip` is empty).
  static func event(_ name: String, _ props: [String: Any] = [:], installId: String, appVersion: String, osVersion: String,
                    at: Date = Date(), isTest: Bool = false, list: Allowlist? = allowlist) -> [String: Any]? {
    guard let list, installId.range(of: uuid, options: .regularExpression) != nil else { return nil }
    var p = props
    p["app_version"] = appVersion
    p["os_version"] = osVersion
    p["is_test"] = isTest
    p["$process_person_profile"] = false   // anonymous: no person profile is made
    p["$geoip_disable"] = true             // no location from the IP address
    p["$ip"] = NSNull()                    // no IP address is kept with the event
    p["$lib"] = "outcome-factory-mac"
    if let why = list.problem(name, p) { NSLog("telemetry refused: %@", why); return nil }
    let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return ["event": name, "distinct_id": installId, "properties": p, "timestamp": f.string(from: at)]
  }

  /// What the app adds to the environment of the engine it starts: the build's PostHog key and host, so the engine's
  /// own reports go to the same project (it still sends only with usage sharing on), and the app's version (mac_version).
  static func engineEnv(key: String, host: String, appVersion: String) -> [String: String] {
    let k = key.trimmingCharacters(in: .whitespaces), h = host.trimmingCharacters(in: .whitespaces)
    var e = ["OF_APP_VERSION": appVersion]
    if !k.isEmpty { e["OF_POSTHOG_KEY"] = k; e["OF_POSTHOG_HOST"] = h.isEmpty ? defaultHost : h }
    return e
  }

  static func batch(_ events: [[String: Any]], key: String) -> [String: Any] { ["api_key": key, "batch": events] }

  /// The exact bytes posted, and saved as the last sent batch.
  static func body(_ events: [[String: Any]], key: String) -> Data {
    (try? JSONSerialization.data(withJSONObject: batch(events, key: key), options: [.sortedKeys])) ?? Data()
  }

  /// Where to send, or nil: the consent file must say usage sharing is on and the build must carry a PostHog project
  /// key. https only. No consent file (the person has not chosen) sends nothing.
  static func target(consent: Consent?, key: String, host: String) -> URL? {
    guard consent?.usage == true, !key.trimmingCharacters(in: .whitespaces).isEmpty else { return nil }
    let h = host.trimmingCharacters(in: .whitespaces).isEmpty ? defaultHost : host.trimmingCharacters(in: .whitespaces)
    guard let u = URL(string: h), u.scheme == "https" else { return nil }
    return u.appendingPathComponent("batch/")
  }
}

/// The consent file the app writes and the engine reads, `<engine home>/consent.json`:
/// `{ "usage": true|false, "install_id": "<uuid>" }`. It holds the one install id both send with.
struct Consent: Equatable {
  var usage: Bool
  var installId: String

  /// The engine's home: OF_HOME, else ~/.outcome-factory (as the engine finds it).
  static func home(_ env: [String: String] = ProcessInfo.processInfo.environment) -> URL {
    if let h = env["OF_HOME"], !h.isEmpty { return URL(fileURLWithPath: h) }
    return URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent(".outcome-factory")
  }
  static func file(home: URL = home()) -> URL { home.appendingPathComponent("consent.json") }

  /// Where the app writes its logs: ~/Library/Logs/Outcome Factory, or <OF_HOME>/logs when OF_HOME is set. A test copy runs in a
  /// throwaway home, and its engine log replaced the real engine's open log, which then went on writing to a deleted file.
  static func logs(_ env: [String: String] = ProcessInfo.processInfo.environment) -> URL {
    if let h = env["OF_HOME"], !h.isEmpty { return URL(fileURLWithPath: h).appendingPathComponent("logs") }
    return FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0].appendingPathComponent("Logs/Outcome Factory")
  }

  static func read(_ file: URL = file()) -> Consent? {
    guard let d = try? Data(contentsOf: file), let j = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any],
          let id = j["install_id"] as? String, id.range(of: Telemetry.uuid, options: .regularExpression) != nil else { return nil }
    return Consent(usage: j["usage"] as? Bool == true, installId: id)
  }

  /// Writes the file, keeping the install id already in it; `newId` gives one only when there is none.
  @discardableResult
  static func write(usage: Bool, to file: URL = file(), newId: () -> String = { UUID().uuidString.lowercased() }) -> Consent {
    let c = Consent(usage: usage, installId: read(file)?.installId ?? newId())
    try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
    let d = try? JSONSerialization.data(withJSONObject: ["usage": c.usage, "install_id": c.installId], options: [.sortedKeys])
    try? d?.write(to: file, options: .atomic)
    return c
  }
}

/// The last batch PostHog accepted, saved byte for byte as it was posted, for the metrics screens:
/// `<engine home>/telemetry-last-sent.json`.
enum LastSent {
  static func file(home: URL = Consent.home()) -> URL { home.appendingPathComponent("telemetry-last-sent.json") }
  static func save(_ body: Data, to file: URL = file()) { try? body.write(to: file, options: .atomic) }
  static func read(_ file: URL = file()) -> Data? { try? Data(contentsOf: file) }
}

// ---- Faults: the app's own faults to PostHog, as the allowlisted app_fault event ------------------------------------
// A hard crash (sent on the next launch), an engine crash the app restarts, an uncaught error, an error shown on screen,
// a setup step left open too long, and a slowdown. A report holds the kind and code places only: a file relative to our
// source root, a line and a function of our own code, never a message, a path, a title or a name. One report per kind
// and code place per launch, and only with usage sharing on. The I/O (the crash handler, the watchdog) is faults.swift.

/// A place in our own code: a file relative to the source root (mac/main.swift, web/views/home.js), a line, a function.
struct CodePlace: Equatable {
  var file: String, line: Int, function: String?

  /// Only a file of our own code and a plain function name: anything else is dropped (the function) or refused (the file).
  init?(file: String, line: Int, function: String? = nil) {
    guard line > 0, file.count <= 120, file.range(of: Allowlist.source, options: .regularExpression) != nil else { return nil }
    self.file = file; self.line = line
    self.function = function.flatMap { $0.count <= 80 && $0.range(of: Allowlist.symbol, options: .regularExpression) != nil ? $0 : nil }
  }

  /// A place in the app's Swift code, from the compiler's #fileID, #line and #function: right in a release build too.
  static func swift(_ fileID: String, _ line: Int, _ function: String, type: String? = nil) -> CodePlace? {
    let name = function.split(separator: "(").first.map(String.init) ?? function
    return CodePlace(file: "mac/" + (fileID.split(separator: "/").last.map(String.init) ?? fileID), line: line, function: type.map { "\($0).\(name)" } ?? name)
  }

  /// A place in a page the app shows: of-app://app/<path> is web/<path>, of-guide://app/<path> is mac/onboarding/<path>.
  static func page(url: String, line: Int, function: String?) -> CodePlace? {
    guard let u = URLComponents(string: url), u.host == "app" else { return nil }
    let root: String
    switch u.scheme { case "of-app": root = "web"; case "of-guide": root = "mac/onboarding"; default: return nil }
    return CodePlace(file: root + u.path, line: line, function: function)
  }

  /// Where a page draws an alert of this class: the first line of `sources` ([(file, text)]) that holds both the
  /// class and the alert role, in markup (class="<cls>" role="alert"), DOM calls (className = '<cls>' and
  /// setAttribute('role', 'alert')) or compiled JSX (role:"alert",className:"<cls>"), and the function it sits in.
  /// A vendored (minified) file gives no function.
  static func alert(class cls: String, in sources: [(file: String, text: String)]) -> CodePlace? {
    guard cls.range(of: #"^[a-z][a-z0-9 _/-]*$"#, options: .regularExpression) != nil else { return nil }
    let roles = [#"role="alert""#, #"'role', 'alert'"#, #"role:"alert""#]
    let classes = ["class=\"\(cls)\"", "className = '\(cls)'", "className:\"\(cls)\""]
    for (file, text) in sources {
      let vendored = file.contains("/vendor/")
      var fn: String?
      for (i, l) in text.split(separator: "\n", omittingEmptySubsequences: false).enumerated() {
        if !vendored, let r = l.range(of: #"^(export\s+)?(async\s+)?(function\s*\*?\s*|const\s+)[A-Za-z_$][A-Za-z0-9_$]*"#, options: .regularExpression) {
          fn = l[r].split(separator: " ").last.map(String.init)
        }
        if roles.contains(where: { l.contains($0) }), classes.contains(where: { l.contains($0) }) { return CodePlace(file: file, line: i + 1, function: fn) }
      }
    }
    return nil
  }
}

/// When each app fault kind is reported: the shared fault-thresholds.json, the engine's copy first, then the app's own
/// copy for the kinds the engine's lacks.
struct FaultLimits {
  var kinds: [String: [String: Any]] = [:]
  init(_ files: [Data?]) {
    for d in files {
      guard let d, let j = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] else { continue }
      for (k, v) in j { if kinds[k] == nil, let v = v as? [String: Any] { kinds[k] = v } }
    }
  }
  /// A number of the app's kind `kind` (its key is app_<kind>), else `d`.
  func value(_ kind: String, _ field: String, _ d: Double) -> Double { (kinds["app_" + kind]?[field] as? NSNumber)?.doubleValue ?? d }
}

/// The reports of one launch. `make` builds the PostHog event (nil when the allowlist refuses it), `send` posts it;
/// `sharing` says whether usage sharing is on now. Not thread safe: call it on one queue (the main one).
final class Faults {
  static let kinds = ["crash", "engine_crash", "uncaught", "shown", "onboarding", "slow", "update"]
  /// The cause of each kind of fault, a word of the allowlist's cause list: used when the fault names none of its own.
  static let causes = ["crash": "crash", "engine_crash": "engine_crash", "uncaught": "uncaught", "shown": "shown",
                       "onboarding": "onboarding", "slow": "slow", "update": "update"]
  let limits: FaultLimits
  var sharing: () -> Bool
  var make: (String, [String: Any]) -> [String: Any]?
  var send: ([String: Any]) -> Void
  /// When each cause class was last reported: a class is reported at most once an hour.
  private(set) var sentAt: [String: Date] = [:]
  var sent: Set<String> { Set(sentAt.keys) }
  var now: () -> Date = { Date() }
  static let hour: TimeInterval = 3600
  private var times: [String: Int] = [:]

  init(limits: FaultLimits, sharing: @escaping () -> Bool, make: @escaping (String, [String: Any]) -> [String: Any]?, send: @escaping ([String: Any]) -> Void) {
    self.limits = limits; self.sharing = sharing; self.make = make; self.send = send
  }

  /// What the person is told (FaultNotice), once per launch; and how the one report they tap Send for goes out, with usage sharing left off.
  var tell: (FaultNotice) -> Void = { _ in }
  var sendAsked: ([String: Any]) -> Void = { _ in }
  private(set) var told = false
  private var held: (key: String, event: [String: Any])?

  /// One fault met. Reported when usage sharing is on, it is the count-th time this kind and place were met in this
  /// launch (count from the thresholds, 1 by default), and it was not reported before in this launch. Returns the event sent.
  /// The first fault the person saw in a launch (FaultNotice.seen) tells them: reported, or, with sharing off, an ask
  /// whose Send (sendHeld) sends that one fault.
  @discardableResult
  func report(_ kind: String, _ place: CodePlace?, _ extra: [String: Any] = [:]) -> [String: Any]? {
    guard Faults.kinds.contains(kind) else { return nil }
    let on = sharing()
    guard on || (!told && FaultNotice.seen.contains(kind)) else { return nil }
    var p = extra
    p["kind"] = kind
    if p["cause"] == nil { p["cause"] = Faults.causes[kind] }
    if p["origin"] == nil { p["origin"] = place == nil ? "none" : "ours" }
    if let place { p["file"] = place.file; p["line"] = place.line; if let f = place.function { p["function"] = f } }
    let key = Faults.faultClass(kind, place)
    if on { times[key, default: 0] += 1 }
    let recent = sentAt[key].map { now().timeIntervalSince($0) < Faults.hour } ?? false
    guard !recent, !on || times[key]! >= Int(limits.value(kind, "count", 1)), let e = make("app_fault", p) else { return nil }
    let seen = !told && FaultNotice.seen.contains(kind)
    if seen { told = true }
    guard on else { held = (key, e); tell(.ask(FaultNotice.ask)); return nil }
    sentAt[key] = now()
    send(e)
    if seen { tell(.reported(FaultNotice.reported)) }
    return e
  }

  /// The person tapped Send: the one fault the ask was about goes out, once. Usage sharing stays as it was.
  @discardableResult
  func sendHeld() -> [String: Any]? {
    guard let h = held else { return nil }
    held = nil
    sentAt[h.key] = now()
    sendAsked(h.event)
    return h.event
  }

  /// The cause class of a fault: its code place and its kind, `<file>:<kind>`,
  /// or `unplaced:<kind>` with no place. Never a message, a path or a name.
  static func faultClass(_ kind: String, _ place: CodePlace?) -> String {
    guard let place else { return "unplaced:\(kind)" }
    return "\(place.file):\(kind)"
  }

  /// A setup step open this long (with the guide on screen) is stuck.
  var stuckAfter: TimeInterval { limits.value("onboarding", "minutes", 15) * 60 }
  /// The setup steps a person can be stuck on: the guide's own steps, not its endings.
  static let openSteps = ["welcome", "replay", "connect", "project", "choices", "first", "plan"]
  /// The main thread did not answer within this many seconds.
  var slowAfter: TimeInterval { limits.value("slow", "seconds", 5) }
}

/// Where the setup guide opens. The film plays until the person presses Set up (the `guide.setupReached` setting);
/// after that every open (a relaunch, an update's restart, the menu) goes straight to Connect your tools.
enum GuideStart {
  static let reachedKey = "guide.setupReached"
  static func step(asked: String?, replay: Bool, setupReached: Bool, dryRun: Bool) -> String? {
    asked ?? (!replay && setupReached && !dryRun ? "connect" : nil)
  }
}

/// What the person is told after a fault they saw: a hard crash (on the next launch), an engine crash, an error on
/// screen.
enum FaultNotice: Equatable {
  case reported(String), ask(String)
  static let seen = ["crash", "engine_crash", "shown"]
  static let reported = "Something went wrong. We've reported it."
  static let ask = "Send a report so it gets fixed?"
}

/// The crash marker the crash handler writes, `<engine home>/app-crash-marker.txt`: a first line `OFCRASH 1 <arch>`, then
/// one address of our own code per line (hex, as in the symbol map; return addresses already less one), innermost first.
enum CrashMarker {
  static func file(home: URL = Consent.home()) -> URL { home.appendingPathComponent("app-crash-marker.txt") }
  static func parse(_ text: String) -> (arch: String, addresses: [UInt64])? {
    let lines = text.split(separator: "\n")
    guard let head = lines.first?.split(separator: " "), head.count == 3, head[0] == "OFCRASH", head[1] == "1",
          ["arm64", "x86_64"].contains(String(head[2])) else { return nil }
    return (String(head[2]), lines.dropFirst().compactMap { UInt64($0, radix: 16) })
  }
}

/// The code places of one build, made from its debug symbols at build time (mac/symbols.mjs), so a release build
/// resolves an address to a file, a line and a function with nothing more on the Mac. Lines:
/// `F <file>` and `N <function>` (numbered in order from 0), `R <hex address> <file number> <line>` (the line table,
/// -1 for code that is not ours or has no line; a negative line is a function's epilogue) and
/// `S <hex address> <function number>` (function starts).
struct SymbolMap {
  var files: [String] = [], names: [String] = []
  var rows: [(at: UInt64, file: Int, line: Int)] = []
  var starts: [(at: UInt64, name: Int)] = []

  init?(text: String) {
    for l in text.split(separator: "\n") {
      let f = l.split(separator: " ", maxSplits: 1)
      guard f.count == 2 else { continue }
      let rest = String(f[1])
      switch f[0] {
      case "F": files.append(rest)
      case "N": names.append(rest)
      case "R":
        let x = rest.split(separator: " ")
        if x.count == 3, let a = UInt64(x[0], radix: 16), let fi = Int(x[1]), let ln = Int(x[2]) { rows.append((a, fi, ln)) }
      case "S":
        let x = rest.split(separator: " ")
        if x.count == 2, let a = UInt64(x[0], radix: 16), let n = Int(x[1]) { starts.append((a, n)) }
      default: continue
      }
    }
    guard !rows.isEmpty else { return nil }
    rows.sort { $0.at < $1.at }; starts.sort { $0.at < $1.at }
  }

  private static func last<T>(_ xs: [T], atOrBefore a: UInt64, _ at: (T) -> UInt64) -> Int? {
    var lo = 0, hi = xs.count
    while lo < hi { let m = (lo + hi) / 2; if at(xs[m]) <= a { lo = m + 1 } else { hi = m } }
    return lo == 0 ? nil : lo - 1
  }

  /// The place of one address. Code the compiler made (no line, such as a trap placed after the epilogue) inside one
  /// of our functions takes the nearest line before it in that function that is not the epilogue: the check whose
  /// failure it handles.
  func place(_ a: UInt64) -> CodePlace? {
    guard var i = Self.last(rows, atOrBefore: a, { $0.at }) else { return nil }
    let s = Self.last(starts, atOrBefore: a, { $0.at }).map { starts[$0] }
    let fn = s.flatMap { $0.name >= 0 && $0.name < names.count ? names[$0.name] : nil }
    if rows[i].file < 0 || rows[i].line == 0 {
      repeat {
        guard let s, fn != nil, i > 0, rows[i - 1].at >= s.at else { return nil }
        i -= 1
      } while rows[i].file < 0 || rows[i].line <= 0
    }
    let r = rows[i]
    guard r.file < files.count else { return nil }
    return CodePlace(file: files[r.file], line: abs(r.line), function: fn)
  }

  /// The innermost address that lies in our own code.
  func first(_ addresses: [UInt64]) -> CodePlace? { addresses.lazy.compactMap { place($0) }.first }
}

// ---- Onboarding checks --------------------------------------------------------------------------------------

struct DoctorLine: Equatable { var name: String, ok: Bool, detail: String, fix: String? }

enum Doctor {
  /// Reads `outcome-factory doctor`: one line per check, "PASS name: detail" or "FAIL name: detail (fix: what to do)".
  /// The port check fails when something holds the port; when that something is our engine, it passes.
  static func parse(_ text: String, engineUp: Bool) -> [DoctorLine] {
    text.split(separator: "\n").compactMap { raw in
      let l = String(raw)
      guard l.hasPrefix("PASS ") || l.hasPrefix("FAIL ") else { return nil }
      let ok = l.hasPrefix("PASS ")
      let rest = String(l.dropFirst(5))
      guard let colon = rest.range(of: ": ") else { return DoctorLine(name: rest, ok: ok, detail: "", fix: nil) }
      let name = String(rest[..<colon.lowerBound])
      var detail = String(rest[colon.upperBound...]), fix: String?
      if !ok, let f = detail.range(of: " (fix: ", options: .backwards), detail.hasSuffix(")") {
        fix = String(detail[f.upperBound..<detail.index(before: detail.endIndex)])
        detail = String(detail[..<f.lowerBound])
      }
      if name == "port" && !ok && engineUp { return DoctorLine(name: name, ok: true, detail: "\(detail): Outcome Factory answers there", fix: nil) }
      return DoctorLine(name: name, ok: ok, detail: detail, fix: fix)
    }
  }

  /// The engine's command line without its `serve` verb, so the guide can run `doctor` and `init` the same way.
  /// "outcome-factory serve" -> "outcome-factory"; "node /x/bin/of.mjs serve --every 30" -> "node /x/bin/of.mjs".
  static func cliPrefix(_ engineCommand: String) -> String {
    let words = engineCommand.trimmingCharacters(in: .whitespaces).components(separatedBy: " ")
    if let i = words.lastIndex(of: "serve") { return words[..<i].joined(separator: " ") }
    return words.joined(separator: " ")
  }

  /// A Linear key may only hold these characters; anything else is refused before it reaches the Keychain command.
  static func keyLooksValid(_ k: String) -> Bool { k.range(of: #"^[A-Za-z0-9_\-]{20,200}$"#, options: .regularExpression) != nil }
}

// ---- Claude Code on this Mac ----
// What the setup guide's Claude card reads. The engine's `claude --json` answers when it can; these are the app's own
// reading of the same things when it cannot (no engine yet, or one without that command). Pure, so mac/tests checks them.
enum ClaudeSetup {
  /// The way Claude is signed in, in words a person reads (the engine sends its own `how`; the same words are used here).
  static let how: [String: String] = [
    "claude.ai": "your Claude account", "console": "an Anthropic Console key", "api_key": "an API key",
    "oauth_token": "a Claude token", "third_party": "your cloud account", "cswap": "claude-swap",
  ]

  /// Where Claude Code is usually found when the shell does not say, in the order to try.
  static func knownPaths(home: String) -> [String] {
    ["\(home)/.local/bin/claude", "\(home)/.claude/local/claude", "/opt/homebrew/bin/claude", "/usr/local/bin/claude"]
  }

  /// The last line of a shell's output that is an absolute path. An interactive shell prints its own noise around the answer.
  static func lastPath(_ out: String) -> String? {
    out.split(whereSeparator: \.isNewline).map { $0.trimmingCharacters(in: .whitespaces) }.last { $0.hasPrefix("/") && !$0.contains(" -> ") }
  }

  /// The newest of some version folder names (1.10.0 is newer than 1.9.2), compared by number.
  static func newest(_ versions: [String]) -> String? {
    versions.max { $0.compare($1, options: .numeric) == .orderedAscending }
  }

  /// Which Keychain account a pasted key goes to, or nil when it is not a Claude key or token. Strict: only the
  /// characters a key has, so nothing can break out of the Keychain command it is typed into.
  static func account(forKey k: String) -> String? {
    func has(_ prefix: String) -> Bool { k.range(of: "^\(prefix)[A-Za-z0-9_-]{20,}\\z", options: .regularExpression) != nil }
    if has("sk-ant-oat01-") { return "CLAUDE_CODE_OAUTH_TOKEN" }
    if has("sk-ant-api03-") { return "ANTHROPIC_API_KEY" }
    return nil
  }

  /// The engine's `claude --json` as the page reads it, or nil when the text is not that JSON (an older engine, or an error).
  static func fromEngine(_ out: String) -> [String: Any]? {
    guard let a = out.firstIndex(of: "{"), let b = out.lastIndex(of: "}"), a < b,
          let j = try? JSONSerialization.jsonObject(with: Data(out[a...b].utf8)) as? [String: Any], j["found"] is Bool else { return nil }
    var r: [String: Any] = [:]
    if let p = j["path"] as? String, !p.isEmpty { r["path"] = p }
    if let f = j["fix"] as? String, !f.isEmpty { r["fix"] = f }
    if j["found"] as? Bool != true || j["next"] as? String == "install" { r["ok"] = false; r["missing"] = true; return r }
    if j["loggedIn"] as? Bool == true {
      r["ok"] = true
      if let m = j["method"] as? String { r["method"] = m }
      r["how"] = (j["how"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? how[j["method"] as? String ?? ""] ?? ""
      return r
    }
    r["ok"] = false
    if j["next"] as? String == "update" { r["old"] = true }
    return r
  }

  /// The engine's `claude --check --json`: whether Claude really answered (true or false), with the first error line when it did not.
  /// Nil for text that is no such JSON, and `works` nil when the engine has no live check: both count as a pass, as before the check existed.
  static func live(_ out: String) -> (works: Bool?, error: String?)? {
    guard let a = out.firstIndex(of: "{"), let b = out.lastIndex(of: "}"), a < b,
          let j = try? JSONSerialization.jsonObject(with: Data(out[a...b].utf8)) as? [String: Any], j["found"] is Bool else { return nil }
    return (j["works"] as? Bool, (j["error"] as? String).flatMap { $0.isEmpty ? nil : $0 })
  }

  /// The words on a card when Claude is signed in but did not answer.
  static func didNotAnswer(_ error: String?) -> String { error.map { "Claude did not answer: \($0)" } ?? "Claude did not answer." }

  /// Which candidate to use: the first that runs and has `auth`, else the first that runs. `runs` and `hasAuth` are per candidate.
  static func pick(_ candidates: [String], runs: (String) -> Bool, hasAuth: (String) -> Bool) -> String? {
    var fallback: String?
    for c in candidates where runs(c) {
      if hasAuth(c) { return c }
      fallback = fallback ?? c
    }
    return fallback
  }

  // ---- The live check's outcomes ----

  /// What the engine's `claude --check --json` came to. Only `answered` and `limit` (signed in, but at a usage limit) are
  /// remembered as a pass. `noCheck` (an engine that has no such flag) lets the card go green without remembering anything.
  enum Live: Equatable {
    case answered
    case limit(String?)
    case failed(kind: String, error: String?, fix: String?)
    case noCheck, unknown, timedOut, noEngine, unclear
  }
  static let installDocs = "https://docs.claude.com/en/docs/claude-code/setup"
  static let kinds: Set<String> = ["auth", "limit", "credit", "model", "other"]

  /// The kind of a failure from its words, for an engine that sends none.
  static func kind(fromWords error: String?) -> String {
    let t = (error ?? "").lowercased()
    if t.contains("credit balance") || t.contains("billing") || t.contains("insufficient credit") || t.contains("out of credit") { return "credit" }
    if t.contains("rate limit") || t.contains("usage limit") || t.contains("limit reached") || t.contains("overloaded") { return "limit" }
    if t.contains("model") && (t.contains("not found") || t.contains("not available") || t.contains("access") || t.contains("not exist")) { return "model" }
    if t.contains("invalid api key") || t.contains("authentication") || t.contains("unauthorized") || t.contains("401") || t.contains("not logged in")
        || t.contains("login") || t.contains("sign in") || t.contains("oauth") || t.contains("token") || t.contains("expired") { return "auth" }
    return "other"
  }

  /// Tells apart the three things a check can end in: an answer with `works`, an engine with no `--check`, and nothing at all
  /// (killed or empty), with no engine as a fourth.
  static func outcome(code: Int32, out: String, timedOut: Bool) -> Live {
    let text = out.trimmingCharacters(in: .whitespacesAndNewlines)
    if timedOut { return .timedOut }
    if let a = text.firstIndex(of: "{"), let b = text.lastIndex(of: "}"), a < b,
       let j = try? JSONSerialization.jsonObject(with: Data(text[a...b].utf8)) as? [String: Any], j["found"] is Bool {
      guard j.keys.contains("works") else { return .noCheck } // an engine that ignored the flag printed its plain answer
      guard let works = j["works"] as? Bool else { return .unknown }
      if works { return .answered }
      let error = (j["error"] as? String).flatMap { $0.isEmpty ? nil : $0 }, fix = (j["fix"] as? String).flatMap { $0.isEmpty ? nil : $0 }
      let kind = (j["kind"] as? String).flatMap { kinds.contains($0) ? $0 : nil } ?? kind(fromWords: error)
      return kind == "limit" ? .limit(error) : .failed(kind: kind, error: error, fix: fix)
    }
    let low = text.lowercased()
    if code == 127 || low.contains("command not found") || low.contains("no such file or directory") { return .noEngine }
    if text.isEmpty { return .timedOut }
    if low.contains("unknown") || low.contains("unrecognized") || low.contains("usage:") { return .noCheck }
    return .unclear
  }

  /// The page's answer for a failed check: its words, its kind, and the engine's fix.
  static func failure(kind: String, error: String?, fix: String?) -> [String: Any] {
    var r: [String: Any] = ["ok": false, "error": didNotAnswer(error), "kind": kind]
    if let fix { r["fix"] = fix }
    return r
  }

  // ---- The person's shell settings ----

  /// What the interactive shell exports that Claude needs to reach its service: where its settings are, the proxy, a company
  /// certificate, a cloud provider or a gateway. Never a key or a token.
  static let envNames: Set<String> = [
    "CLAUDE_CONFIG_DIR", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS",
    "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "ANTHROPIC_BASE_URL", "AWS_PROFILE", "AWS_REGION", "CLOUD_ML_REGION", "ANTHROPIC_VERTEX_PROJECT_ID",
  ]
  static let envStart = "<<OF_ENV_START>>", envEnd = "<<OF_ENV_END>>"
  /// Run by `$SHELL -ilc`: the markers keep a shell's own noise out of the NUL-separated list.
  static let envScript = "printf '\(envStart)'; env -0; printf '\(envEnd)'"
  static func parseEnv(_ out: String) -> [String: String] {
    guard let a = out.range(of: envStart), let b = out.range(of: envEnd, range: a.upperBound..<out.endIndex) else { return [:] }
    var r: [String: String] = [:]
    for entry in out[a.upperBound..<b.lowerBound].split(separator: "\0") {
      guard let eq = entry.firstIndex(of: "=") else { continue }
      let name = String(entry[..<eq]), value = String(entry[entry.index(after: eq)...])
      if envNames.contains(name), !value.isEmpty { r[name] = value }
    }
    return r
  }

  // ---- Signing in ----

  /// The first https address in what `claude auth login` prints: the page that finishes the sign-in.
  static func firstURL(_ text: String) -> String? {
    guard let r = text.range(of: #"https://[^\s"'<>)\]]+"#, options: .regularExpression) else { return nil }
    return String(text[r]).trimmingCharacters(in: CharacterSet(charactersIn: ".,;:"))
  }
  /// What the card says when `auth login` ended and the person is still not signed in.
  static func loginEnded(lastLine: String) -> String { lastLine.isEmpty ? "Sign-in ended before it finished." : "Sign-in ended before it finished. \(lastLine)" }

  /// `claude auth status` as the page reads it. Older versions have no `auth` command: they need an update.
  static func fromStatus(_ out: String) -> [String: Any] {
    if let j = try? JSONSerialization.jsonObject(with: Data(out.utf8)) as? [String: Any] {
      let ok = j["loggedIn"] as? Bool == true, m = j["authMethod"] as? String ?? ""
      return ["ok": ok, "how": ok ? (how[m] ?? "") : "", "method": m]
    }
    let t = out.lowercased()
    if t.contains("unknown command") || t.contains("unknown argument") || t.contains("invalid command") { return ["ok": false, "old": true] }
    return ["ok": t.contains("logged in") && !t.contains("not logged in"), "how": ""]
  }
}

// ---- Permission cards ----
// Each macOS permission as one card for the setup guide and Settings. `raw` is what the check found:
// "ok", "todo" (not asked yet), "denied", "off", "approval" (waiting in System Settings), "unneeded".
enum PermissionCard {
  static let ids = ["notifications", "files", "keychain", "login", "automation"]

  static func card(id: String, raw: String) -> [String: Any] {
    func make(_ name: String, _ why: String, _ state: String, _ line: String, _ op: String? = nil, _ label: String = "") -> [String: Any] {
      var c: [String: Any] = ["id": id, "name": name, "why": why, "state": state, "line": line]
      if let op { c["action"] = ["op": op, "label": label] }
      return c
    }
    switch (id, raw) {
    case ("notifications", _):
      let why = "Lets Outcome Factory tell you when an outcome is done or needs you."
      switch raw {
      case "ok": return make("Notifications", why, "ok", "Allowed.")
      case "denied": return make("Notifications", why, "denied", "Turned off in macOS.", "permissionFix", "Open notification settings")
      default: return make("Notifications", why, "todo", "Not asked yet.", "permissionAsk", "Allow Notifications")
      }
    case ("files", _):
      let why = "Lets Outcome Factory find your repository folders on this Mac."
      switch raw {
      case "ok": return make("Repository folders", why, "ok", "Outcome Factory can read your Desktop, Documents and Downloads.")
      case "denied": return make("Repository folders", why, "denied", "A folder is blocked.", "permissionFix", "Open privacy settings")
      default: return make("Repository folders", why, "todo", "Not asked yet.", "permissionAsk", "Allow folder access")
      }
    case ("keychain", _):
      let why = "Keeps keys safe on this Mac, such as a Linear key."
      switch raw {
      case "ok": return make("Keychain", why, "ok", "Your login keychain works.")
      case "denied": return make("Keychain", why, "denied", "The login keychain is locked.", "permissionFix", "Open Keychain Access")
      default: return make("Keychain", why, "todo", "Not checked yet.", "permissionAsk", "Check keychain")
      }
    case ("login", _):
      let why = "Starts Outcome Factory when you log in, so it keeps watching your outcomes."
      switch raw {
      case "ok", "on": return make("Open at login", why, "ok", "On.", "permissionFix", "Turn off")
      case "approval": return make("Open at login", why, "todo", "Waiting for your approval in System Settings.", "permissionFix", "Open login items settings")
      default: return make("Open at login", why, "off", "Off.", "permissionAsk", "Open at login")
      }
    case ("automation", _):
      return make("Automation", "Lets an app control other apps.", "unneeded", "Not needed.")
    default:
      return make(id, "", "todo", "Unknown.")
    }
  }
}

// ---- Dictation (pure parts; mac/dictate.swift runs it) ----
// Speech to text for the page's answer and new-goal boxes, on this Mac only: no audio leaves the Mac. Apple's speech by default;
// Whisper when it is on in Voice settings and its checked model is on the Mac (WhisperSetup below).
enum DictationPlan {
  enum Engine: String { case whisper, analyzer, recognizer }
  /// Whisper when it is ready; else SpeechAnalyzer (macOS 26 and later) when its model for the language is already on the Mac,
  /// else SFSpeechRecognizer when it can run on device; nil when none can, and the page says so.
  static func engine(whisper: Bool = false, analyzerReady: Bool, recognizerOnDevice: Bool) -> Engine? {
    whisper ? .whisper : analyzerReady ? .analyzer : recognizerOnDevice ? .recognizer : nil
  }
  /// The whole text heard so far from SpeechTranscriber's results: the final ones add up, and the newest volatile one rides after them.
  struct Heard {
    private var done = "", live = ""
    mutating func add(_ text: String, final: Bool) -> String {
      let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
      if final { done = Self.join(done, t); live = "" } else { live = t }
      return Self.join(done, live)
    }
    static func join(_ a: String, _ b: String) -> String { a.isEmpty ? b : b.isEmpty ? a : "\(a) \(b)" }
  }
  /// How a session ends for the page: "end" when words were heard, else the error that nothing was.
  static func ending(heard: String) -> [String: Any] {
    heard.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? ["state": "error", "error": "nospeech"] : ["state": "end"]
  }
}

// ---- Voice notes (pure parts; mac/dictate.swift records them) ----
// A voice note is the microphone's audio as an m4a file plus its transcript, written by the same on-device engine as dictation.
// The page uploads the file to the ticket and puts the transcript in the answer's text.
enum VoiceNote {
  static let type = "audio/mp4"
  static let barCount = 48
  /// The loudness of one buffer (its root mean square) as 0 to 1, on a scale of decibels from -50 dB (silence) to 0 dB.
  static func level(rms: Float) -> Double {
    guard rms > 0 else { return 0 }
    let db = 20 * log10(Double(rms))
    return min(1, max(0, (db + 50) / 50))
  }
  /// The levels of the whole note as `count` bars: the loudest level of each equal part; fewer levels than bars keep them all.
  static func bars(_ levels: [Double], count: Int = barCount) -> [Double] {
    guard levels.count > count, count > 0 else { return levels.map { ($0 * 100).rounded() / 100 } }
    return (0..<count).map { i in
      let a = i * levels.count / count, b = max(a + 1, (i + 1) * levels.count / count)
      return ((levels[a..<b].max() ?? 0) * 100).rounded() / 100
    }
  }
  /// How a note ends for the page: "end" with its transcript, its audio and its bars; else the error that nothing usable was heard.
  static func ending(heard: String, audio: Data?, seconds: Double, levels: [Double]) -> [String: Any] {
    guard let audio, !audio.isEmpty else { return ["state": "error", "error": "failed"] }
    let text = heard.trimmingCharacters(in: .whitespacesAndNewlines)
    if text.isEmpty { return ["state": "error", "error": "nospeech"] }
    return ["state": "end", "text": text, "audio": audio.base64EncodedString(), "type": type, "seconds": (seconds * 10).rounded() / 10, "levels": bars(levels)]
  }
}

/// Voice-note test mode, off unless OF_VOICE_TEST_AUDIO names a recorded sound file (an m4a). The voice note then takes that file in place
/// of the microphone: no microphone or speech permission is asked, nothing is recorded. Its transcript is OF_VOICE_TEST_TRANSCRIPT, else
/// the text file beside it (the same name plus .txt); its length is OF_VOICE_TEST_SECONDS (default 1). A missing or empty file, or no
/// transcript, leaves the mode off. The note then goes through the same ending, page upload and forwarding as a recorded one.
struct VoiceTestSource {
  let audio: Data, transcript: String, seconds: Double
  var levels: [Double] { Array(repeating: 0.5, count: 24) }
  static func load(_ env: [String: String] = ProcessInfo.processInfo.environment) -> VoiceTestSource? {
    guard let path = env["OF_VOICE_TEST_AUDIO"], !path.isEmpty,
          let audio = try? Data(contentsOf: URL(fileURLWithPath: path)), !audio.isEmpty else { return nil }
    let text = env["OF_VOICE_TEST_TRANSCRIPT"] ?? (try? String(contentsOfFile: path + ".txt", encoding: .utf8)) ?? ""
    let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
    if words.isEmpty { return nil }
    return VoiceTestSource(audio: audio, transcript: words, seconds: env["OF_VOICE_TEST_SECONDS"].flatMap(Double.init) ?? 1)
  }
  /// Start with no click: OF_VOICE_TEST_TICKET names the ticket that gets the note once the page is up. Off unless the sound file loads too.
  static let ticketVariable = "OF_VOICE_TEST_TICKET"
  static func autoTicket(_ env: [String: String] = ProcessInfo.processInfo.environment) -> String? {
    guard load(env) != nil, let t = env[ticketVariable]?.trimmingCharacters(in: .whitespaces), !t.isEmpty else { return nil }
    return t
  }
  /// The payload of window.of.testVoice: the note the page gets from a recording, plus the ticket to send it to.
  static func payload(ticket: String, _ t: VoiceTestSource) -> String {
    var m = VoiceNote.ending(heard: t.transcript, audio: t.audio, seconds: t.seconds, levels: t.levels)
    m["ticket"] = ticket
    return (try? JSONSerialization.data(withJSONObject: m, options: [.sortedKeys, .withoutEscapingSlashes])).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
  }
}

// ---- Whisper (pure parts; mac/whisper.swift runs the of-whisper helper) ----
// Voice settings: Whisper is off on a fresh install. Turning it on first sets it up: pick a model, download it, check it. Then
// the mic uses Whisper; turned off, Apple's speech again. The models are Argmax's Core ML builds of OpenAI Whisper.
enum WhisperModel: String, CaseIterable {
  case small, turbo
  static let preset = WhisperModel.small
  var name: String { self == .small ? "Small" : "Large turbo" }
  /// The WhisperKit variant in argmaxinc/whisperkit-coreml, and its download in bytes (the files' sizes there).
  var variant: String { self == .small ? "openai_whisper-small_216MB" : "openai_whisper-large-v3-v20240930_turbo_632MB" }
  var bytes: Int64 { self == .small ? 217_000_000 : 646_000_000 }
  /// The size the setup shows, to the nearest 10 MB.
  var mb: Int { Int((Double(bytes) / 1e7).rounded()) * 10 }
}

struct WhisperSetup {
  static let defaultOn = false
  var on = WhisperSetup.defaultOn
  var model: WhisperModel? // the checked model on this Mac
  var folder: String?      // its folder
  var job: Job?
  enum Job: Equatable { case downloading(WhisperModel, got: Int64), checking(WhisperModel), failed(WhisperModel, why: String) }

  /// The mic uses Whisper only when it is on and its checked model is still on the Mac.
  func ready(folderExists: (String) -> Bool) -> Bool { on && model != nil && folder.map(folderExists) == true }
  /// The switch turns on only with a checked model; without one the page opens the setup.
  func canTurnOn() -> Bool { model != nil }

  /// One line of of-whisper's output.
  enum Line: Equatable { case got(Int64), checking, ready(String), failed(String), text(String), end }
  static func line(_ s: String) -> Line? {
    guard let d = s.data(using: .utf8), let o = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] else { return nil }
    if let e = o["error"] as? String { return .failed(e) }
    if let p = o["ready"] as? String { return .ready(p) }
    if o["phase"] as? String == "checking" { return .checking }
    if let n = (o["got"] as? NSNumber)?.int64Value { return .got(n) }
    if let t = o["text"] as? String { return .text(t) }
    if o["end"] as? Bool == true { return .end }
    return nil
  }
  /// The setup after one line of the download of `m`. Ready: the model is checked, and Whisper is on.
  mutating func apply(_ l: Line, for m: WhisperModel) {
    switch l {
    case .got(let n): if case .downloading = job { job = .downloading(m, got: min(n, m.bytes)) }
    case .checking: job = .checking(m)
    case .ready(let path): model = m; folder = path; on = true; job = nil
    case .failed(let why): job = .failed(m, why: why)
    case .text, .end: break
    }
  }
  /// For the page (window.ofApp's whisper, and window.ofWhisper while a download runs).
  var json: [String: Any] {
    var j: [String: Any] = [:]
    switch job {
    case .downloading(let m, let got)?: j = ["state": "downloading", "model": m.rawValue, "got": got, "total": m.bytes]
    case .checking(let m)?: j = ["state": "checking", "model": m.rawValue]
    case .failed(let m, let why)?: j = ["state": "failed", "model": m.rawValue, "error": why]
    case nil: break
    }
    return ["on": on, "model": model?.rawValue ?? NSNull(), "preset": WhisperModel.preset.rawValue,
            "models": WhisperModel.allCases.map { ["key": $0.rawValue, "name": $0.name, "mb": $0.mb] },
            "job": job == nil ? NSNull() : j]
  }
}

// ---- Saving a file the page holds ----
enum SaveName {
  /// The file name to write: the last part of `name`, with a number before the ending while that name is taken.
  static func free(_ name: String, taken: (String) -> Bool) -> String {
    let last = (name as NSString).lastPathComponent
    let base = ["", ".", "..", "/"].contains(last) ? "file" : last
    let stem = (base as NSString).deletingPathExtension, ext = (base as NSString).pathExtension
    var out = base, n = 2
    while taken(out) { out = ext.isEmpty ? "\(stem) \(n)" : "\(stem) \(n).\(ext)"; n += 1 }
    return out
  }
}

// ---- A screen region for the answer or goal box (pure parts) ----
// The page's + menu asks for a region; the app runs the system's own crosshair grab and gives the PNG back to the page.
enum Grab {
  static let tool = "/usr/sbin/screencapture"
  /// -i: the person drags a region (Space picks a window, Esc cancels); -x: no sound; -t png; -o: no window shadow.
  static func args(to path: String) -> [String] { ["-i", "-x", "-o", "-t", "png", path] }
  /// What the page's window.of.grabbed gets: { key, name, type, data } (base64), or { key } when nothing was grabbed.
  static func payload(key: String, png: Data?, at: Date) -> String {
    var m: [String: String] = ["key": key]
    if let png, !png.isEmpty {
      let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.timeZone = TimeZone(identifier: "UTC"); f.dateFormat = "yyyy-MM-dd-HH-mm-ss"
      m["name"] = "screen-region-\(f.string(from: at)).png"; m["type"] = "image/png"; m["data"] = png.base64EncodedString()
    }
    return (try? JSONSerialization.data(withJSONObject: m, options: [.sortedKeys, .withoutEscapingSlashes])).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
  }
}

// ---- Test mode: a script run once in the app's own page (off unless OF_CHAT_PROBE is set) ----
// OF_CHAT_PROBE names a JavaScript file (the body of an async function that returns a text) and OF_CHAT_PROBE_OUT the file the text goes to.
// Once the page is up the app runs the script in it, writes what it returned (or the fault) to that file, and ends. The chat case run
// (scripts/chat-mac/run.mjs) uses it to drive the chat panel in the built app. Unset or unreadable: nothing happens.
enum ChatProbe {
  static let scriptVariable = "OF_CHAT_PROBE", outVariable = "OF_CHAT_PROBE_OUT"
  static func load(_ env: [String: String] = ProcessInfo.processInfo.environment) -> (script: String, out: String)? {
    guard let path = env[scriptVariable], !path.isEmpty, let out = env[outVariable], !out.isEmpty,
          let script = try? String(contentsOfFile: path, encoding: .utf8), !script.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
    return (script, out)
  }
  /// What the out file holds when the script threw or returned no text: a failed case, with the reason.
  static func failure(_ why: String) -> String {
    let m: [[String: String]] = [["attempt": "fail", "why": why]]
    return (try? JSONSerialization.data(withJSONObject: m)).flatMap { String(data: $0, encoding: .utf8) } ?? "[]"
  }
}

// ---- Test mode: a fixed region of the app's own page, sent with no person (off unless OF_TEST_GRAB is set) ----
// OF_TEST_GRAB="<ticket>,<x>,<y>,<width>,<height>" (points of the page). The app snapshots that region of its own web view (no
// Screen Recording permission, no crosshair, no window of its own) and gives it to the page like a real grab; the page then sends it
// to the ticket through the engine's attachments route. Unset, empty or malformed: nothing happens.
extension Grab {
  static let testVariable = "OF_TEST_GRAB"
  static func testRegion(_ value: String?) -> (ticket: String, x: Double, y: Double, w: Double, h: Double)? {
    guard let value else { return nil }
    let p = value.split(separator: ",", omittingEmptySubsequences: false).map { $0.trimmingCharacters(in: .whitespaces) }
    guard p.count == 5, !p[0].isEmpty, let x = Double(p[1]), let y = Double(p[2]), let w = Double(p[3]), let h = Double(p[4]),
          x >= 0, y >= 0, w > 0, h > 0 else { return nil }
    return (p[0], x, y, w, h)
  }
  /// The payload of window.of.testGrab: the real grab's object plus the ticket to send it to.
  static func testPayload(ticket: String, png: Data?, at: Date) -> String {
    guard var m = (try? JSONSerialization.jsonObject(with: Data(payload(key: ticket, png: png, at: at).utf8))) as? [String: String] else { return "{}" }
    m["ticket"] = ticket
    return (try? JSONSerialization.data(withJSONObject: m, options: [.sortedKeys, .withoutEscapingSlashes])).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
  }
}

// ---- Node download (pure parts) ----
// The app installs its own Node when the Mac has none that is new enough. These pick the file and check versions.
enum NodeDist {
  static let minMajor = 22
  static let indexURL = "https://nodejs.org/dist/latest-v22.x/"

  /// "arm64" or "x64", from the machine name uname reports.
  static func arch(_ machine: String) -> String { machine.contains("arm") || machine.contains("aarch") ? "arm64" : "x64" }

  /// The major version in "v22.11.0" (or "22.11.0"); 0 when unreadable.
  static func major(_ v: String) -> Int {
    let t = v.trimmingCharacters(in: .whitespacesAndNewlines)
    return Int(t.drop(while: { $0 == "v" }).split(separator: ".").first ?? "") ?? 0
  }
  /// The engine needs 22.5 or newer (its database support); 23 and up are fine.
  static func isNewEnough(_ v: String) -> Bool {
    let p = v.trimmingCharacters(in: .whitespacesAndNewlines).drop(while: { $0 == "v" }).split(separator: ".").map { Int($0) ?? 0 }
    guard let a = p.first, a > 0 else { return false }
    return a > minMajor || (a == minMajor && (p.count > 1 ? p[1] : 0) >= 5)
  }

  /// The macOS tarball for this arch in SHASUMS256.txt: its file name and SHA-256, or nil.
  static func pick(shasums: String, arch: String) -> (file: String, sha256: String)? {
    for line in shasums.split(whereSeparator: \.isNewline) {
      let parts = line.split(whereSeparator: { $0 == " " || $0 == "\t" }).map(String.init)
      guard parts.count == 2, parts[1].hasPrefix("node-v"), parts[1].hasSuffix("-darwin-\(arch).tar.gz"),
            parts[0].count == 64, parts[0].allSatisfy({ $0.isHexDigit }) else { continue }
      return (parts[1], parts[0].lowercased())
    }
    return nil
  }
}

// ---- One engine: which engine the app uses, or whether it starts one ---------------------------------------------

/// What the engine writes to engine.json in its home (OF_HOME, else ~/.outcome-factory) while it runs. Older engines write nothing.
/// Newer engines also write their API token there: every /api/ call but GET /api/version needs it as a Bearer header.
struct EngineFile: Equatable {
  var pid: Int, port: Int, token: String?
  init(pid: Int, port: Int, token: String? = nil) { self.pid = pid; self.port = port; self.token = token }
  init?(_ data: Data) {
    guard let j = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
          let pid = (j["pid"] as? NSNumber)?.intValue, let port = (j["port"] as? NSNumber)?.intValue,
          pid > 0, (1...65535).contains(port) else { return nil }
    self.pid = pid; self.port = port
    self.token = (j["token"] as? String).flatMap { $0.isEmpty ? nil : $0 }
  }
}

/// GitHub Issues as the tickets (the setup guide's GitHub Issues card on Connect your tools, under Linear): one private repository, whose issues
/// labeled for-of are the tickets. The engine reads them with GITHUB_TOKEN, which the app takes from the GitHub sign-in
/// (`gh auth token`) when it starts the engine or runs its check: never written to a file.
enum IssuesSetup {
  static let label = "for-of"
  /// `adapters.tracker` in the settings, in the shape the engine's config schema takes.
  static func tracker(_ repo: String) -> [String: Any] { ["kind": "github-issues", "repo": repo, "readyLabel": label] }
  /// Makes the label, or updates it when it is there already.
  static func labelArgs(_ repo: String) -> [String] {
    ["gh", "label", "create", label, "--repo", repo, "--color", "1F883D", "--description", "Outcome Factory builds this issue", "--force"]
  }
  /// The repository whose issues are the tickets, or nil when the settings use another tracker.
  static func repo(_ config: [String: Any]?) -> String? {
    guard let t = (config?["adapters"] as? [String: Any])?["tracker"] as? [String: Any], t["kind"] as? String == "github-issues" else { return nil }
    return t["repo"] as? String
  }
  // The engine gets no token from the app: with no GITHUB_TOKEN its adapter and its doctor read the gh sign-in themselves.

  /// The repository lists: the account's own (`owner` nil), then each organization's from `gh api user/orgs`, so a
  /// private repository under an organization is offered too. One line each: name, private, last push.
  static let orgsArgs = ["gh", "api", "user/orgs", "--paginate", "--jq", ".[].login"]
  static func listArgs(_ owner: String?) -> [String] {
    ["gh", "repo", "list"] + (owner.map { [$0] } ?? []) + ["--limit", "200", "--json", "nameWithOwner,pushedAt,isPrivate",
      "--jq", ".[] | [.nameWithOwner, (.isPrivate | tostring), .pushedAt] | @tsv"]
  }
  /// The lists read into one: each repository once, the last pushed first, and which ones are private.
  static func listing(_ outs: [String]) -> (repos: [String], priv: [String]) {
    var seen = Set<String>(), rows: [[String]] = []
    for out in outs {
      for line in out.split(separator: "\n") {
        let f = line.split(separator: "\t", omittingEmptySubsequences: false).map(String.init)
        guard f.count >= 2, !f[0].isEmpty, seen.insert(f[0].lowercased()).inserted else { continue }
        rows.append(f)
      }
    }
    // ISO times sort as text; the stable sort keeps the account's own order among equal times.
    let sorted = rows.enumerated().sorted { a, b in
      let x = a.element.count > 2 ? a.element[2] : "", y = b.element.count > 2 ? b.element[2] : ""
      return x != y ? x > y : a.offset < b.offset
    }.map(\.element)
    return (sorted.map { $0[0] }, sorted.filter { $0[1] == "true" }.map { $0[0] })
  }

  /// Turn on replaces `adapters.tracker`; the block it replaces (Linear, say) is kept in the app's settings under this
  /// key, so Turn off puts it back. A GitHub Issues block is never kept: changing the repository keeps the first one.
  static let earlierKey = "issuesEarlierTracker"
  static func toKeep(_ config: [String: Any]?) -> [String: Any]? {
    guard let t = (config?["adapters"] as? [String: Any])?["tracker"] as? [String: Any], t["kind"] as? String != "github-issues" else { return nil }
    return t
  }
  /// What Turn off writes: the kept block, else the board on this Mac.
  static func restored(_ kept: [String: Any]?) -> [String: Any] { kept ?? ["kind": "local"] }
  /// A Linear team goes into the tracker block, unless that block is GitHub Issues: then into the kept block, for Turn off.
  static func teamGoesToKept(_ config: [String: Any]?) -> Bool { repo(config) != nil }
}

/// The settings an engine got at its start. After an app update the new app adopts the running engine; when what this
/// app would give it differs (the old app passed no PostHog key), the engine restarts once, its jobs handed over.
enum EngineStart {
  /// Read only at start. The app version is left out (it differs after every update and only labels reports), and so is
  /// the update switch (the app sets it while the engine runs).
  static let keys = ["OF_POSTHOG_KEY", "OF_POSTHOG_HOST", "OF_ENGINE_HOME"]

  /// Only an engine an app started (OF_SUPERVISED) whose settings were read and differ.
  static func needsRestart(running: [String: String]?, wanted: [String: String]) -> Bool {
    guard let running, running["OF_SUPERVISED"] == "1" else { return false }
    return keys.contains { running[$0] != wanted[$0] }
  }

  /// The environment a process of this user started with (KERN_PROCARGS2: argc, the executable, the arguments, then
  /// the environment), or nil when it cannot be read.
  static func environment(pid: Int32) -> [String: String]? {
    guard pid > 0 else { return nil }
    var mib = [CTL_KERN, KERN_ARGMAX], max: Int32 = 0, size = MemoryLayout<Int32>.size
    guard sysctl(&mib, 2, &max, &size, nil, 0) == 0, max > 0 else { return nil }
    var buf = [UInt8](repeating: 0, count: Int(max)); size = Int(max)
    mib = [CTL_KERN, KERN_PROCARGS2, pid]
    guard sysctl(&mib, 3, &buf, &size, nil, 0) == 0, size > 4 else { return nil }
    let argc = buf.withUnsafeBytes { $0.load(as: Int32.self) }
    var i = 4
    func next() -> String? { // one string, skipping the nulls before it
      while i < size, buf[i] == 0 { i += 1 }
      guard i < size else { return nil }
      let start = i; while i < size, buf[i] != 0 { i += 1 }
      return String(decoding: buf[start..<i], as: UTF8.self)
    }
    _ = next() // the executable
    for _ in 0..<argc { _ = next() }
    var env: [String: String] = [:]
    while i < size, buf[i] != 0 || (i + 1 < size && buf[i + 1] != 0) {
      guard let s = next(), let eq = s.firstIndex(of: "=") else { break }
      env[String(s[..<eq])] = String(s[s.index(after: eq)...])
    }
    return env
  }
}

extension URLRequest {
  /// Adds the engine's token to a call to the engine, picked as the engine's own command line picks it (bin/of.mjs).
  /// Both files are read at every call, since a restart makes new tokens. A read sends engine.json's file token. A write
  /// sends the owner credential (OF_TOKEN, else owner.token beside engine.json), which answers and notes need, and
  /// sends it only to the running engine engine.json names, on this Mac. Without one, as with an older engine, the
  /// write carries engine.json's token. An engine without a token takes the call as before. Set the method first.
  mutating func engineAuth(file: URL = Consent.home().appendingPathComponent("engine.json"),
                           env: [String: String] = ProcessInfo.processInfo.environment) {
    guard let claim = (try? Data(contentsOf: file)).flatMap({ EngineFile($0) }) else { return }
    var token = claim.token
    if !["GET", "HEAD"].contains(httpMethod ?? "GET"), url?.scheme == "http", url?.host == "127.0.0.1", url?.port == claim.port,
       kill(pid_t(claim.pid), 0) == 0 || errno == EPERM {
      let kept = (try? String(contentsOf: file.deletingLastPathComponent().appendingPathComponent("owner.token"), encoding: .utf8))?
        .trimmingCharacters(in: .whitespacesAndNewlines)
      token = [env["OF_TOKEN"], kept].compactMap { $0 }.first { !$0.isEmpty } ?? token
    }
    guard let t = token else { return }
    setValue("Bearer \(t)", forHTTPHeaderField: "Authorization")
  }
}

/// The headers of an engine answer the app's page gets (page.swift). The last two keep a stored file a job made from running
/// as the app's page: its script would call the engine, and the app adds the token to every call of its page.
enum PageAnswer {
  static let headers = ["content-type", "x-total-count", "cache-control", "content-security-policy", "x-content-type-options"]
}

enum EngineChoice: Equatable {
  case use(port: Int), start

  /// Where the engine's own settings file says it listens ("port" in outcome-factory.json), when it says.
  static func configPort(_ data: Data?) -> Int? {
    guard let data, let j = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
          let p = (j["port"] as? NSNumber)?.intValue, (1...65535).contains(p) else { return nil }
    return p
  }

  /// The ports worth asking, in the order they win: the file's, the saved one, the engine config's.
  static func candidates(file: EngineFile?, saved: Int, config: Int?) -> [Int] {
    var out: [Int] = []
    for p in [file?.port, saved, config] { if let p, !out.contains(p) { out.append(p) } }
    return out
  }

  /// The one decision. `answering` holds the candidate ports where an engine answered.
  /// A live file (its process is alive and its port answers) wins. Without one, the saved port and then the config's
  /// port are used when they answer, so an old engine that writes no file is never started twice. Only when nothing
  /// answers anywhere the app knows of does it start one.
  /// A live file that was written seconds ago (`fresh`) is the app's own engine too, though it does not answer yet: the app
  /// restarted just after it started one (an update). It takes that engine and starts no second one.
  static let freshLimit: TimeInterval = 60
  static func choose(file: EngineFile?, pidAlive: Bool, answering: Set<Int>, saved: Int, config: Int?, fresh: Bool = false) -> EngineChoice {
    if let f = file, pidAlive, answering.contains(f.port) || fresh { return .use(port: f.port) }
    for p in [saved, config] { if let p, answering.contains(p) { return .use(port: p) } }
    return .start
  }
}

// ---- Health: why Outcome Factory did not start, what fixes it, and a problem report ------------------------------

/// One reason the engine is not answering, in plain words, with the actions that can fix it.
/// Actions: retry, restart, repair (use the engine inside the app, fetching it when missing), installNode, usePort.
struct Problem: Equatable {
  var kind: String, title: String, detail: String, lines: [String], actions: [String]
}

enum Health {
  /// The last `n` non-empty lines of a log.
  static func tail(_ log: String, _ n: Int = 12) -> [String] {
    Array(log.split(separator: "\n", omittingEmptySubsequences: true).map(String.init).suffix(n))
  }

  /// Reads what is known after a start (the exit code, the log, how long it has waited) and names the problem.
  /// Nil while there is nothing wrong yet. The log is read newest first: an old failure does not hide a new one.
  static func diagnose(exitCode: Int32?, log: String, waited: Double, running: Bool, startError: String?, port: Int) -> Problem? {
    let lines = tail(log)
    let recent = lines.joined(separator: "\n")
    func has(_ p: String) -> Bool { recent.range(of: p, options: [.regularExpression, .caseInsensitive]) != nil }
    if let e = startError {
      let node = e.contains("Node")
      return Problem(kind: node ? "node" : "start", title: node ? "Node.js is not ready" : "Outcome Factory could not start",
                     detail: e, lines: lines, actions: node ? ["installNode", "retry"] : ["repair", "retry"])
    }
    if running && waited < 20 && exitCode == nil { return nil }
    if has("EADDRINUSE|address already in use") {
      return Problem(kind: "port", title: "Another program uses port \(port)",
                     detail: "Outcome Factory needs a free port. It can move to another one.", lines: lines, actions: ["usePort", "retry"])
    }
    if has("node: command not found|ERR_UNKNOWN_BUILTIN_MODULE|node:sqlite|requires node|unsupported engine") {
      return Problem(kind: "node", title: "This Mac needs Node.js 22.5 or newer",
                     detail: "Outcome Factory can get its own copy. It does not change the Node.js you use.", lines: lines, actions: ["installNode", "retry"])
    }
    if exitCode == 127 || has("command not found|Cannot find module|ENOENT.*of\\.mjs") {
      return Problem(kind: "missing", title: "Outcome Factory's files are missing",
                     detail: "Outcome Factory can use the engine it carries, or download it again.", lines: lines, actions: ["repair", "retry"])
    }
    if let c = exitCode, !running {
      return Problem(kind: "crash", title: "Outcome Factory stopped with an error",
                     detail: "It stopped with code \(c). The last lines of its log are below.", lines: lines, actions: ["restart"])
    }
    if running && waited >= 20 {
      return Problem(kind: "slow", title: "Outcome Factory started but does not answer",
                     detail: "It has run for \(Int(waited)) seconds without answering on port \(port).", lines: lines, actions: ["restart"])
    }
    return nil
  }

  /// Seconds to wait before restart number `attempt` (0 first): 2, 4, 8, 16, 32, then 60.
  static func backoff(_ attempt: Int) -> Double { min(60, pow(2, Double(max(0, attempt) + 1))) }

  /// Restart on its own while it crashed fewer than five times in five minutes; after that, show the problem.
  static func shouldRestart(crashes: [Date], now: Date = Date()) -> Bool {
    crashes.filter { now.timeIntervalSince($0) < 300 }.count < 5
  }

  /// Start the engine again when it has stopped answering and no process of the app's own will: an engine the app
  /// adopted after its own update has no exit handler here, so when it exits to install an engine update nothing else starts it.
  /// Once per outage (on the third failed read, about 15 seconds), and never while a start, a crash wait or a problem screen owns it.
  static func shouldRevive(up: Bool, downFor: Int, running: Bool, lastExit: Int32?, startError: String?, startEngine: Bool) -> Bool {
    !up && downFor == 3 && startEngine && !running && lastExit == nil && startError == nil
  }

  /// connect() starts an engine only when no engine process lives: the app's own, or the one engine.json names (an adopted
  /// engine that answers late is alive). The unanswered check alone restarts a live engine that does not answer.
  static func shouldStartOnConnect(processAlive: Bool, handingOver: Bool, lastExit: Int32?, startError: String?, startEngine: Bool) -> Bool {
    startEngine && !processAlive && !handingOver && lastExit == nil && startError == nil
  }

  /// Quitting the app with "Keep Outcome Factory running" on leaves the engine running, as an update's restart does: its
  /// jobs go on, and the app opened next takes the engine over at once instead of waiting for a slow stop (about 30 seconds).
  /// With the switch off, the quit stops the engine as before.
  static func leavesEngineOnQuit(startEngine: Bool) -> Bool { startEngine }

  /// The engine is gone: nothing answers and no engine process runs (the app's own, or the one engine.json names).
  /// Checked on every read, but acts at most once per gap: 15 seconds after the outage began, then 30, 60, 120 and up to 300
  /// while starts keep failing. Never when the owner stopped it (the "Keep running" switch off) or paused it, or while a
  /// hand-over, a stop or a start owns the engine. The gap starts again when an engine answers.
  struct Revival {
    static let first: TimeInterval = 15, longest: TimeInterval = 300
    /// A "busy" or "starting" state with no engine process behind it stops blocking after this long.
    static let busyLimit: TimeInterval = 90
    private(set) var attempts = 0, nextAt: Date?, busySince: Date?
    static func gap(_ attempt: Int) -> TimeInterval { min(longest, first * pow(2, Double(max(0, attempt)))) }
    /// Why the engine is left alone right now, or nil when nothing holds it. Written to the app log once per change.
    static func hold(up: Bool, processAlive: Bool, ownerStopped: Bool, busy: Bool) -> String? {
      if up { return nil }
      if processAlive { return "an engine process runs but does not answer; left to the unanswered check" }
      if ownerStopped { return "the owner stopped or paused the engine" }
      if busy { return "a hand-over, a stop or a start owns the engine" }
      return nil
    }
    mutating func read(up: Bool, processAlive: Bool, ownerStopped: Bool, busy: Bool, now: Date = Date()) -> Bool {
      var busy = busy, overdue = false
      if busy && !up && !processAlive && !ownerStopped {
        busySince = busySince ?? now
        if now.timeIntervalSince(busySince!) > Self.busyLimit { busy = false; overdue = true } // no process stands behind it: a stale lock or a hung start
      } else { busySince = nil }
      if up || processAlive || ownerStopped || busy { attempts = 0; nextAt = nil; return false }
      let due = nextAt ?? (overdue ? now : now.addingTimeInterval(Self.first))
      nextAt = due
      guard now >= due else { return false }
      attempts += 1; nextAt = now.addingTimeInterval(Self.gap(attempts))
      return true
    }
  }

  /// A start (the check for a missing runtime, then the launch) that has run this long is taken as hung: the next try goes on. The check
  /// takes under a second, so it gets 20 seconds; a start that fetches the engine or Node gets 90.
  static let startLimit: TimeInterval = 20, fetchLimit: TimeInterval = 90
  static func startLimit(fetching: Bool) -> TimeInterval { fetching ? fetchLimit : startLimit }
  static func startBlocked(starting: Bool, since: Date?, fetching: Bool = false, now: Date = Date()) -> Bool {
    starting && since.map { now.timeIntervalSince($0) < startLimit(fetching: fetching) } ?? false
  }

  /// The exit code an engine ends with when another engine already runs or starts (its engine.lock is held by a live process).
  /// An older engine ends with 0 here; the app then reads a normal stop, and the short-start wait below still slows it.
  static let alreadyRunningCode: Int32 = 73
  /// An engine process that ended sooner than this after its start counts as a short start.
  static let shortStart: TimeInterval = 10
  /// How many short starts in a row, counting this end: a start that lived at least `shortStart` seconds ends the row.
  static func nextShortRun(previous: Int, lived: TimeInterval?) -> Int {
    guard let lived, lived < shortStart else { return 0 }
    return previous + 1
  }
  /// Seconds to wait after short start number `run` (1 first): 1, 2, 4, 8, 16, 32, then 60.
  static func shortWait(_ run: Int) -> Double { min(60, pow(2, Double(max(1, run) - 1))) }

  /// What the app does when the engine process it started ends, and the one app log line that says so.
  /// A normal stop (exit 0, or the signals TERM, INT and HUP) and exit 75 start it again in a second without counting as a crash;
  /// any other end is a crash with a growing wait, up to five in five minutes. Exit 73 means another engine already runs:
  /// the app takes it over and starts none. From the second short start in a row, whatever the exit code, the wait grows.
  struct EndDecision: Equatable {
    enum Action: Equatable { case none, start(after: Double), adopt }
    var action: Action, crash: Bool, line: String
  }
  static func endDecision(code: Int32, signal: Bool, stopping: Bool, leaveRunning: Bool, crashes: [Date], now: Date = Date(), shortRun: Int = 0, otherRuns: Bool = false) -> EndDecision {
    let what = signal ? "ended by signal \(code)" : "ended with exit code \(code)"
    if stopping { return EndDecision(action: .none, crash: false, line: "engine \(what); the app asked for the stop, so it does not start one here") }
    if leaveRunning { return EndDecision(action: .none, crash: false, line: "engine \(what); the app is updating and leaves the engine to the new app, no start") }
    // An older engine ends with 0 when another one holds the lock and the port: a short start with a live engine behind it.
    if (code == alreadyRunningCode || code == 0 && shortRun >= 1 && otherRuns) && !signal {
      return EndDecision(action: .adopt, crash: false, line: "engine \(what): another engine already runs; the app takes it over and starts none")
    }
    var d: EndDecision
    if code == 75 && !signal { d = EndDecision(action: .start(after: 0), crash: false, line: "engine \(what): it handed its jobs over; starting one now") }
    else if code == 0 && !signal || signal && [1, 2, 15].contains(code) {
      d = EndDecision(action: .start(after: 1), crash: false, line: "engine \(what): a normal stop the app did not ask for; starting one in 1 s")
    } else {
      let all = crashes + [now]
      guard shouldRestart(crashes: all, now: now) else {
        return EndDecision(action: .none, crash: true, line: "engine \(what): five ends in five minutes; no start, the problem screen shows it")
      }
      let wait = backoff(all.count - 1)
      d = EndDecision(action: .start(after: wait), crash: true, line: "engine \(what): a crash; starting one in \(Int(wait)) s")
    }
    if shortRun >= 2, case .start(let after) = d.action, shortWait(shortRun) > after {
      let w = shortWait(shortRun)
      d.action = .start(after: w)
      d.line = "engine \(what): short start \(shortRun) in a row; starting one in \(Int(w)) s"
    }
    return d
  }

  /// An engine the app found already running (exit 73): no start while it may still be busy and has not answered.
  /// Ends when an engine answers, or after `limit` seconds, so a hung engine is still handled by the unanswered check.
  struct Adoption: Equatable {
    static let limit: TimeInterval = 120
    private(set) var since: Date?
    mutating func begin(now: Date = Date()) { since = now }
    mutating func answered() { since = nil }
    func holds(now: Date = Date()) -> Bool { since.map { now.timeIntervalSince($0) < Self.limit } ?? false }
  }

  /// The engine's own stop has begun (its lock file's third line says `stopping`): it ends by itself, bounded at 60 seconds.
  static func engineStopping(home: URL) -> Bool {
    ((try? String(contentsOf: home.appendingPathComponent("engine.lock"), encoding: .utf8)) ?? "").components(separatedBy: "\n").dropFirst(2).first == "stopping"
  }

  /// Takes out what is private before a report leaves the Mac: the home folder, keys and tokens, and email addresses.
  static func redact(_ s: String, home: String) -> String {
    var t = home.isEmpty ? s : s.replacingOccurrences(of: home, with: "~")
    let patterns = [
      #"(gh[pousr]_|github_pat_)[A-Za-z0-9_]{10,}"#, #"lin_(api|oauth)_[A-Za-z0-9]{10,}"#, #"sk-[A-Za-z0-9_-]{10,}"#,
      #"phc_[A-Za-z0-9]{10,}"#, #"(?i)(token|secret|password|api[_-]?key)(["'\s:=]+)[^\s"',]+"#,
      #"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"#,
    ]
    for p in patterns {
      guard let re = try? NSRegularExpression(pattern: p) else { continue }
      let tpl = p.hasPrefix("(?i)(token") ? "$1$2[redacted]" : "[redacted]"
      t = re.stringByReplacingMatches(in: t, range: NSRange(t.startIndex..., in: t), withTemplate: tpl)
    }
    return t
  }

  /// The problem report: versions, the problem and a redacted log tail. Shown to the person before anything is sent.
  static func report(app: String, engine: String, os: String, problem: Problem?, log: String, home: String) -> String {
    let p = problem.map { "\($0.title)\n\($0.detail)" } ?? "No problem found."
    return redact("""
    **What happened**
    \(p)

    **Versions**
    - App: \(app)
    - Engine: \(engine)
    - macOS: \(os)

    **Last lines of the engine log**
    ```
    \(tail(log, 30).joined(separator: "\n"))
    ```
    """, home: home)
  }

  /// A new GitHub issue with the title and text filled in. Nothing is sent until the person submits it on GitHub.
  static func issueURL(repo: String, title: String, body: String) -> URL? {
    var c = URLComponents(string: "https://github.com/\(repo)/issues/new")
    c?.queryItems = [URLQueryItem(name: "title", value: title), URLQueryItem(name: "body", value: String(body.prefix(6000)))]
    return c?.url
  }
}

// ---- The engine the app manages: <home>/<version>, with <home>/current pointing at the one that runs ---------------

/// An engine whose process runs but whose health read fails (shouldRevive covers only an engine that ended). Fed each
/// health read: after 60 seconds of failed reads in a row the process goes back to normal priority, and when it still does
/// not answer 15 seconds later it is restarted, unless its log still moves (then it is busy, not dead). No restart in the first
/// 300 seconds after a start or while a hand-over runs; each forced stop of the hour doubles the wait before the next;
/// at most 3 in an hour; after that the menu bar says so, until the engine answers or an hour frees a restart.
struct Unanswered {
  enum Step: Equatable { case wait, normalPriority, restart }
  /// `startLimit`: a start has its own, longer limit (a large board takes longer to open than a read may take).
  /// `quiet` doubles with each forced stop of the last hour, up to `longestQuiet`, so a loaded Mac is not stopped in a loop.
  static let quiet: TimeInterval = 60, recheck: TimeInterval = 15, startLimit: TimeInterval = 300, longestQuiet: TimeInterval = 900, perHour = 3
  private(set) var downSince: Date?, nudgedAt: Date?, restarts: [Date] = [], gaveUp = false, busy = false

  /// Seconds of failed reads before the nudge: 60, then 120, 240 ... after each forced stop of the last hour.
  func quietNow(now: Date) -> TimeInterval {
    let n = restarts.filter { now.timeIntervalSince($0) < 3600 }.count
    return min(Self.longestQuiet, Self.quiet * pow(2, Double(n)))
  }

  /// `moving`: the engine's log or heartbeat file changed within the last `quiet` seconds. An engine whose process runs and
  /// whose files still move is slow, not dead: it is left alone and the status says it is busy.
  mutating func read(up: Bool, alive: Bool, startedAt: Date?, handingOver: Bool, moving: Bool = false, now: Date = Date()) -> Step {
    guard !up, alive else { downSince = nil; nudgedAt = nil; gaveUp = false; busy = false; return .wait }
    if handingOver { downSince = nil; nudgedAt = nil; busy = false; return .wait }
    let since = max(downSince ?? now, startedAt ?? .distantPast) // a new start begins a new count
    downSince = since
    if let s = startedAt, now.timeIntervalSince(s) < Self.startLimit { busy = true; return .wait }
    guard now.timeIntervalSince(since) >= quietNow(now: now) else { busy = false; return .wait }
    if moving { busy = true; nudgedAt = nil; return .wait }
    busy = false
    guard let n = nudgedAt else { nudgedAt = now; return .normalPriority }
    guard now.timeIntervalSince(n) >= Self.recheck else { return .wait }
    restarts = restarts.filter { now.timeIntervalSince($0) < 3600 }
    guard restarts.count < Self.perHour else { gaveUp = true; return .wait }
    restarts.append(now); downSince = nil; nudgedAt = nil; gaveUp = false
    return .restart
  }

  /// The menu bar's one line: the engine is busy, or the restarts of the hour are used.
  var menuLine: String? {
    if gaveUp { return "The engine runs but does not answer. \(Self.perHour) restarts this hour did not help." }
    return busy ? "The engine is busy and slow to answer. It is still working." : nil
  }

  /// Takes the process out of the background band (where a heat tool's `taskpolicy -b` puts it) and asks for nice 0,
  /// which macOS allows only when it was not raised. A restart resets both.
  static func normalPriority(_ pid: pid_t) {
    _ = setpriority(PRIO_DARWIN_PROCESS, id_t(pid), 0)
    _ = setpriority(PRIO_PROCESS, id_t(pid), 0)
  }

  /// Ends the engine process alone, not its process group: its jobs run in their own groups and keep their claims, so the
  /// next engine leaves them running, as after an update's hand-over. Its SIGTERM stop would end their runs, and a process
  /// that does not answer may not run that handler at all.
  static func end(_ pid: pid_t) -> Bool { kill(pid, SIGKILL) == 0 }
}

enum EngineDist {
  /// The engine file on a release: outcome-factory-<version>.tgz. Returns its version, or nil for any other file.
  static func version(asset name: String) -> String? {
    guard let r = name.range(of: #"^outcome-factory-([0-9]+\.[0-9]+\.[0-9]+)\.tgz$"#, options: .regularExpression) else { return nil }
    return String(name[r].dropFirst("outcome-factory-".count).dropLast(".tgz".count))
  }
  /// The engine file among a release's assets: (version, download address).
  static func pick(assets: [[String: Any]]) -> (version: String, url: URL)? {
    for a in assets {
      if let n = a["name"] as? String, let v = version(asset: n), let u = (a["browser_download_url"] as? String).flatMap(URL.init(string:)) { return (v, u) }
    }
    return nil
  }
}

// ---- The front end on its own releases ----------------------------------------------------------------------

/// What a front-end folder's page.json says. `version` is the Outcome Factory release it ships in (for example 0.4.2): the one
/// number people see. `build` is the commit time (yyyyMMddHHmmss): it only orders downloads and names folders, and never shows.
/// `minEngineApi` is the oldest engine release the front end works with.
struct PageInfo: Equatable {
  var build: String, version: String?, minEngineApi: String, sha256: String?
  /// The release's signature (base64) over "page-<build>:<sha256>", made with the key whose public half the app carries.
  var signature: String?
  /// The source folder of a local dev copy (scripts/dev-page.sh link); nil for a release.
  var dev: String?
  init(build: String, version: String? = nil, minEngineApi: String = "0.0.0", sha256: String? = nil, signature: String? = nil, dev: String? = nil) {
    self.build = build; self.version = version; self.minEngineApi = minEngineApi; self.sha256 = sha256; self.signature = signature; self.dev = dev
  }
  /// A page.json from before the release number held the commit time in `version`: it is read as the build.
  init?(_ data: Data) {
    guard let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
    let v = j["version"] as? String
    guard let b = (j["build"] as? String) ?? v, PageDist.isBuild(b) else { return nil }
    self.init(build: b, version: v.flatMap { Version.isRelease($0) ? $0 : nil }, minEngineApi: j["minEngineApi"] as? String ?? "0.0.0",
              sha256: (j["sha256"] as? String)?.lowercased(), signature: j["signature"] as? String, dev: j["dev"] as? String)
  }
}

/// Release numbers (1.2.3): the one version of Outcome Factory that people see, whichever part an update brings.
enum Version {
  static func parts(_ s: String) -> [Int]? {
    let p = s.split(separator: ".", omittingEmptySubsequences: false)
    guard p.count == 3 else { return nil }
    let n = p.compactMap { $0.allSatisfy({ $0.isASCII && $0.isNumber }) && !$0.isEmpty ? Int($0) : nil }
    return n.count == 3 ? n : nil
  }
  static func isRelease(_ s: String) -> Bool { parts(s) != nil }
  /// The newest release number among these; nil when none is one.
  static func newest(_ list: [String?]) -> String? {
    list.compactMap { $0 }.filter(isRelease).max { parts($0)!.lexicographicallyPrecedes(parts($1)!) }
  }
}

enum PageDist {
  static func isBuild(_ v: String) -> Bool { !v.isEmpty && v.count <= 18 && v.allSatisfy { $0.isASCII && $0.isNumber } }
  static func isNewer(_ a: String, than b: String) -> Bool { (Int(a) ?? 0) > (Int(b) ?? 0) }

  /// True when the engine is at least `min`. An engine of unknown version only meets "0.0.0".
  static func engine(_ version: String?, meets min: String) -> Bool {
    func parts(_ s: String) -> [Int] {
      let p = (s.split(separator: "-").first ?? "").split(separator: ".").map { Int($0) ?? 0 }
      return p + Array(repeating: 0, count: max(0, 3 - p.count))
    }
    let need = parts(min)
    guard let version, !version.isEmpty else { return need.allSatisfy { $0 == 0 } }
    return !parts(version).lexicographicallyPrecedes(need)
  }

  /// Why a downloaded page archive is refused, or nil when it is accepted. Its checksum must match page.json, and page.json must
  /// carry a signature over the build and that checksum from `key` (the base64 public key built into the app; none refuses
  /// every release). A checksum alone comes from the same release, so whoever can write a release could pass it.
  static func refusal(_ meta: PageInfo, archive: Data, key: String) -> String? {
    guard let sum = meta.sha256 else { return "page.json has no checksum" }
    guard SHA256.hash(data: archive).map({ String(format: "%02x", $0) }).joined() == sum else { return "the download failed its checksum" }
    guard let sig = meta.signature.flatMap({ Data(base64Encoded: $0) }) else { return "the release is not signed by the key this app trusts" }
    let message = Data("page-\(meta.build):\(sum)".utf8)
    // The app holds the current key and the next one (several keys, separated by spaces or commas): any one that verifies accepts.
    let accepted = keys(key).contains { k in
      guard let raw = Data(base64Encoded: k), let pub = try? Curve25519.Signing.PublicKey(rawRepresentation: raw) else { return false }
      return pub.isValidSignature(sig, for: message)
    }
    return accepted ? nil : "the release is not signed by the key this app trusts"
  }

  /// The keys in the app's key text: one or more base64 keys separated by white space or commas.
  static func keys(_ text: String) -> [String] { text.split(whereSeparator: { $0 == " " || $0 == "," || $0.isNewline || $0 == "\t" }).map(String.init) }

  /// The notice of a page download that got no answer; the build is tried again at the next look.
  static let downloadMissed = UpdateText.downloadFailure(status: nil, error: nil)
  /// What the owner reads when the app refuses a page release: the reason in plain words and what to do.
  static func refusalNotice(_ why: String) -> String {
    "A new front end is out, but this app does not accept it: \(why). Install the newest app to get it."
  }

  /// The newest front-end release in GitHub's list of releases: tag page-<build> with page.json and page-<build>.tar.gz.
  static func newest(_ releases: [[String: Any]]) -> (build: String, info: URL, archive: URL)? {
    var best: (build: String, info: URL, archive: URL)?
    for r in releases where r["draft"] as? Bool != true {
      guard let tag = r["tag_name"] as? String, tag.hasPrefix("page-") else { continue }
      let v = String(tag.dropFirst(5))
      guard isBuild(v), best.map({ isNewer(v, than: $0.build) }) ?? true else { continue }
      let assets = r["assets"] as? [[String: Any]] ?? []
      func url(_ name: String) -> URL? { assets.first { $0["name"] as? String == name }.flatMap { ($0["browser_download_url"] as? String).flatMap(URL.init(string:)) } }
      if let i = url("page.json"), let a = url("page-\(v).tar.gz") { best = (v, i, a) }
    }
    return best
  }

  /// True when the git checkout holding a dev link's source folder has no commit that main lacks (its branch is merged
  /// into main, or has nothing newer): the released page is then the right one to show.
  static func devSourceIsInMain(_ src: String) -> Bool {
    func git(_ args: [String]) -> (Int32, String) {
      let p = Process(), out = Pipe()
      p.executableURL = URL(fileURLWithPath: "/usr/bin/git"); p.arguments = ["-C", src] + args
      p.standardOutput = out; p.standardError = FileHandle.nullDevice
      guard (try? p.run()) != nil else { return (-1, "") }
      let data = out.fileHandleForReading.readDataToEndOfFile(); p.waitForEnd()
      return (p.terminationStatus, String(decoding: data, as: UTF8.self))
    }
    for ref in ["origin/main", "main"] where git(["rev-parse", "-q", "--verify", ref]).0 == 0 {
      if git(["merge-base", "--is-ancestor", "HEAD", ref]).0 == 0 { return true }
      let c = git(["cherry", ref, "HEAD"])
      if c.0 == 0 && !c.1.split(separator: "\n").contains(where: { $0.hasPrefix("+") }) { return true }
      // Work rebuilt on main in other commits: main has a commit under this folder newer than the branch's last commit.
      let m = Int(git(["log", "-1", "--format=%ct", ref, "--", "."]).1.trimmingCharacters(in: .whitespacesAndNewlines))
      let h = Int(git(["log", "-1", "--format=%ct", "HEAD"]).1.trimmingCharacters(in: .whitespacesAndNewlines))
      if let m = m, let h = h { return m > h }
      return false
    }
    return false
  }

  /// Drops a dev link (scripts/dev-page.sh link) whose source folder is gone, or is already in main: its version outranks every release, so
  /// left in place it would hold the page back for good. `current` goes back to the newest downloaded build, else
  /// away (the page inside the app shows, and the next update check installs the release). True when it dropped one.
  static func dropGoneDev(home: String) -> Bool {
    let fm = FileManager.default, current = home + "/current"
    guard let d = fm.contents(atPath: current + "/page.json").flatMap({ PageInfo($0) }), let src = d.dev,
          !fm.fileExists(atPath: src + "/index.html") || devSourceIsInMain(src) else { return false }
    let builds = ((try? fm.contentsOfDirectory(atPath: home)) ?? []).filter { isBuild($0) && fm.fileExists(atPath: home + "/" + $0 + "/index.html") }
    let link = current + ".new"
    try? fm.removeItem(atPath: link)
    if let newest = builds.max(by: { isNewer($1, than: $0) }), (try? fm.createSymbolicLink(atPath: link, withDestinationPath: newest)) != nil {
      guard rename(link, current) == 0 else { return false }
    } else { try? fm.removeItem(atPath: current) }
    for f in ["dev", "dev.previous", "dev.mirror", "dev.pid"] { try? fm.removeItem(atPath: home + "/" + f) }
    return true
  }

  /// Whether to show the downloaded front end rather than the one inside the app. It must not have failed to load,
  /// must suit the engine, and must be newer than the app's own copy (an app update can overtake a download).
  static func useDownloaded(_ downloaded: PageInfo?, bundled: PageInfo?, engine version: String?, failed: String?) -> Bool {
    guard let d = downloaded, d.build != failed, engine(version, meets: d.minEngineApi) else { return false }
    return bundled.map { isNewer(d.build, than: $0.build) } ?? true
  }
}

// ---- Updates: what is newer, what the update window shows, and what the engine's update calls answer ----------------

/// What a check found newer than what runs. People see one number: the newest release among the parts found.
struct UpdateFound: Equatable {
  var appVersion: String?, appBuild: String?, pageBuild: String?, pageVersion: String?, engine: String?
  var isEmpty: Bool { appBuild == nil && pageBuild == nil && engine == nil }
  /// The Outcome Factory version the update brings, e.g. 0.4.2. Nil only for a front end released without a number.
  var version: String? { Version.newest([appVersion, pageVersion, engine]) }
  /// One notification for each distinct set of downloads.
  var key: String {
    [appBuild.map { "app:\($0)" }, pageBuild.map { "page:\($0)" }, engine.map { "engine:\($0)" }].compactMap { $0 }.joined(separator: "|")
  }
  var body: String { "Outcome Factory\(version.map { " " + $0 } ?? "") is ready. Click to see what changed." }
}

enum UpdateText {
  /// Say it once for each distinct set of versions: when nothing is found, or the same set was already said, say nothing.
  static func shouldNotify(_ found: UpdateFound, last: String?) -> Bool { !found.isEmpty && found.key != last }

  /// The release problem the engine repository's `app` release carries while the app or page release is red on main
  /// (release-problem-<app|page>.json, written by scripts/publish-alert.sh): its text, or nil when it is not readable.
  static func releaseProblem(_ data: Data) -> String? {
    guard let j = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], let t = j["text"] as? String, !t.isEmpty else { return nil }
    return String(t.prefix(300))
  }

  /// The fixed reason word of a failed update, sent with its fault report in place of the failure text.
  enum FailureReason: String, CaseIterable { case download, verify, install, engine, other }
  /// Sorts a failure text into one reason word: a download (feed, fetch), a verify (checksum, signature, trust),
  /// an install (disk image, copy, replace), the engine's own update, or other. Only the word leaves the Mac.
  static func failureReason(_ why: String) -> FailureReason {
    let t = why.lowercased()
    func has(_ words: [String]) -> Bool { words.contains { t.contains($0) } }
    if has(["checksum", "signature", "signed", "does not accept"]) { return .verify }
    if has(["download", "feed", "updates come from", "release"]) { return .download }
    if has(["engine"]) { return .engine }
    if has(["disk image", "copy", "replace", "folder", "bundle", "temporary"]) { return .install }
    return .other
  }

  /// The text of a failed download with its real cause: the status the server answered, else what the network said.
  static func downloadFailure(status: Int?, error: String?) -> String {
    if let status, status != 200 { return "The download failed: the server answered \(status)." }
    if let e = error, !e.isEmpty { return "The download failed: \(e)" }
    return "The download failed: no answer."
  }
  /// True when trying the download again can help: no answer, a network fault, a busy server or a rate limit.
  static func retriesDownload(status: Int?) -> Bool {
    guard let status else { return true }
    return status == 429 || status == 408 || status >= 500
  }

  /// A failed automatic update is retried every 5 minutes with the same cause: report and show it once for each cause.
  static func shouldReportFailure(_ why: String, last: String?) -> Bool { why != last }
  /// True while the feed still names the build whose install failed: it is not downloaded again until a newer build is out.
  static func skipsFailedBuild(_ build: String, failed: String?) -> Bool { failed == build }

  struct Seen: Equatable { var note: String?, store: String? }

  /// On launch: a bigger build than the stored one means the app was updated. The first launch ever only stores.
  static func appUpdated(build: String, version: String, stored: String?) -> Seen {
    guard let b = Int(build) else { return Seen() }
    guard let stored, let s = Int(stored) else { return Seen(note: nil, store: build) }
    if b > s { return Seen(note: "Outcome Factory updated to \(version)", store: build) }
    return b == s ? Seen() : Seen(note: nil, store: build)
  }

  /// After a restart for an update: the What's new version to keep (seenNotes), so the page shows the notes since the version
  /// that ran before the restart once. Nil leaves the kept version as it is (it is already as old, or no release number is known).
  static func seenAfterRestart(seen: String?, ranBefore: String) -> String? {
    guard Version.isRelease(ranBefore) else { return nil }
    guard let seen, Version.isRelease(seen) else { return ranBefore }
    return Version.newest([seen, ranBefore]) == seen && seen != ranBefore ? ranBefore : nil
  }

  /// When the engine version the app sees changes: a newer one is said, any change is stored. The first read ever only stores.
  static func engineChanged(seen: String, stored: String?) -> Seen {
    guard !seen.isEmpty, seen != stored else { return Seen() }
    guard let stored, !stored.isEmpty else { return Seen(note: nil, store: seen) }
    return Seen(note: PageDist.engine(seen, meets: stored) ? "Outcome Factory updated to \(seen)" : nil, store: seen)
  }
}

/// What the update window shows, sent to the front end's window.ofUpdate as JSON (mac/bridge.json names the fields).
/// available: what is ready, with Install now and Later. downloading: the share done, 0 to 1. installing: no share known.
/// done: installed. current: nothing newer. failed: why, with Try again. restarting: installed, the app restarts when
/// `seconds` reach zero; `laters` is how many more times Later may start the countdown again.
struct UpdateShow: Equatable {
  enum Phase: String { case available, downloading, installing, restarting, done, current, failed }
  var phase: Phase, version: String?, from: String?, progress: Double? = nil, error: String? = nil, seconds: Int? = nil, laters: Int? = nil
  var json: [String: Any] {
    var j: [String: Any] = ["phase": phase.rawValue, "version": version ?? "", "from": from ?? ""]
    if let progress { j["progress"] = (min(1, max(0, progress)) * 100).rounded() / 100 }
    if let error { j["error"] = error }
    if let seconds { j["seconds"] = max(0, seconds) }
    if let laters { j["laters"] = max(0, laters) }
    return j
  }
  /// The share of the whole download when it runs in `of` steps one after another and step `step` (from 0) is `fraction` done.
  static func overall(step: Int, of: Int, fraction: Double) -> Double {
    guard of > 0 else { return 0 }
    return min(1, max(0, (Double(step) + min(1, max(0, fraction))) / Double(of)))
  }
}

/// The restart after an update is installed: it waits 10 minutes, so it never cuts into the person's work. Later starts
/// the 10 minutes again, at most 3 times; after that the app restarts when the countdown ends.
struct RestartCountdown: Equatable {
  static let seconds = 600
  static let maxLaters = 3
  private(set) var deadline: Date
  private(set) var laters = 0
  init(start: Date) { deadline = start.addingTimeInterval(TimeInterval(RestartCountdown.seconds)) }
  var latersLeft: Int { RestartCountdown.maxLaters - laters }
  /// Whole seconds until the restart, never below zero.
  func remaining(_ now: Date) -> Int { max(0, Int(deadline.timeIntervalSince(now).rounded(.up))) }
  func due(_ now: Date) -> Bool { now >= deadline }
  /// Later: the countdown starts again at 10 minutes. False, and nothing changes, when the 3 Laters are used.
  mutating func later(_ now: Date) -> Bool {
    guard latersLeft > 0 else { return false }
    laters += 1
    deadline = now.addingTimeInterval(TimeInterval(RestartCountdown.seconds))
    return true
  }
}

/// GET /api/update on the engine: {"version", "latest", "available", "auto"}.
struct EngineStatus: Equatable {
  var version: String, latest: String?, available: Bool, auto: Bool
  init?(_ data: Data) {
    guard let j = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], let v = j["version"] as? String else { return nil }
    version = v
    latest = (j["latest"] as? String).flatMap { $0.isEmpty ? nil : $0 }
    available = j["available"] as? Bool ?? false
    auto = j["auto"] as? Bool ?? true
  }
}

/// POST /api/update: {"state": "installed" | "current" | "failed" | ..., "version", "error"}.
struct EngineRun: Equatable {
  var state: String, version: String?, error: String?
  init?(_ data: Data) {
    guard let j = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], let s = j["state"] as? String else { return nil }
    state = s; version = j["version"] as? String; error = j["error"] as? String
  }
  /// Why it failed, for the update window; nil when it did not fail.
  var failure: String? { state == "failed" ? (error?.isEmpty == false ? error! : "Outcome Factory could not update.") : nil }
  /// What the engine's answer to POST /api/update means for Install now: no 200 answer (down, or any other code) is a failure,
  /// never a finished update. Nil when the engine installed or had nothing to install.
  static func failure(code: Int?, data: Data) -> String? {
    guard let code else { return "The engine did not answer." }
    guard code == 200 else { return "The engine answered \(code), so it was not updated." }
    return EngineRun(data)?.failure
  }
}

enum PageCache {
  /// Headers for a page file served from the app. No cache: the web view keeps old CSS and JS across a reload otherwise.
  static func headers(contentType: String) -> [String: String] {
    ["Content-Type": contentType, "Cache-Control": "no-store", "Pragma": "no-cache"]
  }
}

/// Cmd plus, minus and zero: the size of the whole main window (the web view's pageZoom), in a browser's steps.
enum PageZoom {
  static let steps: [Double] = [0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2]
  static var smallest: Double { steps.first! }
  static var largest: Double { steps.last! }
  static let key = "pageZoom" // the saved size, kept between launches
  /// The next step up (by 1) or down (by -1) from z; the ends stay where they are.
  static func step(_ z: Double, by d: Int) -> Double {
    d > 0 ? steps.first { $0 > z + 0.001 } ?? largest : steps.last { $0 < z - 0.001 } ?? smallest
  }
  /// The saved size, within the smallest and the largest; none (or zero) is normal.
  static func saved(_ v: Double?) -> Double { guard let v, v > 0 else { return 1 }; return min(max(v, smallest), largest) }
}

// ---- The engine log: kept across starts, capped at 10 MB with one older file --------------------------------

enum EngineLog {
  static let cap = 10_000_000

  /// Opens the log for appending, creating it only when it is missing. Every write goes to the end of the file, so a
  /// rotation that empties the file never leaves a hole. Nil when it cannot be opened: the engine then starts anyway.
  static func open(_ log: URL) -> FileHandle? {
    try? FileManager.default.createDirectory(at: log.deletingLastPathComponent(), withIntermediateDirectories: true)
    let fd = Darwin.open(log.path, O_WRONLY | O_APPEND | O_CREAT, 0o644)
    return fd < 0 ? nil : FileHandle(fileDescriptor: fd, closeOnDealloc: true)
  }

  /// The size of the log now: where the current start begins.
  static func size(_ log: URL) -> UInt64 {
    ((try? FileManager.default.attributesOfItem(atPath: log.path))?[.size] as? NSNumber)?.uint64Value ?? 0
  }

  /// The line the app writes at each start: the time, the app version and the process id.
  static func startLine(at: Date, version: String, pid: Int32) -> String {
    let f = ISO8601DateFormatter()
    return "app started the engine at \(f.string(from: at)) (app \(version), process \(pid))\n"
  }

  /// When the log is over `limit` bytes: copy it over `<log>.1`, then empty it (the same file, so a running engine keeps
  /// writing to it). True when it rotated. A failure is false and never an error: the engine starts and runs regardless.
  @discardableResult
  static func rotate(_ log: URL, limit: Int = cap) -> Bool {
    guard size(log) > UInt64(limit) else { return false }
    let older = URL(fileURLWithPath: log.path + ".1")
    do {
      try? FileManager.default.removeItem(at: older)
      try FileManager.default.copyItem(at: log, to: older)
      let h = try FileHandle(forWritingTo: log)
      defer { try? h.close() }
      try h.truncate(atOffset: 0)
      return true
    } catch { return false }
  }

  /// The end of the log, at most `bytes` long, and only what was written from `offset` on (the start of the current run).
  /// With no offset (an engine the app did not start) the whole end counts. A file smaller than the offset was rotated: read it all.
  static func read(_ log: URL, from offset: UInt64?, bytes: Int = 16_000) -> String {
    guard let h = try? FileHandle(forReadingFrom: log) else { return "" }
    defer { try? h.close() }
    let end = (try? h.seekToEnd()) ?? 0
    var from = offset.map { $0 <= end ? $0 : 0 } ?? 0
    if end - from > UInt64(bytes) { from = end - UInt64(bytes) }
    try? h.seek(toOffset: from)
    return String(decoding: h.readDataToEndOfFile(), as: UTF8.self)
  }
}

// ---- The menu bar's held tickets (the same rules as web/model/held.js) --------------------------------------------------
/// The ticket rows of the last full read, with each `ticket` message of the engine's stream applied on top. The menu bar reads the
/// tickets in full once, then only when the board is not whole: at the start, after the engine starts again, after a gap (a `board` or
/// `reset` event, a stream that drops or opens again). The engine's catch-up sends any row that differs, so nothing else checks.
final class HeldRows {
  /// The lowest engine API that sends moved rows.
  static let minApi = [0, 13, 0]
  static func canHold(api: String?) -> Bool {
    guard let api else { return false }
    let a = api.split(separator: ".").map { Int($0) ?? 0 }
    for i in 0..<3 { let x = i < a.count ? a[i] : 0; if x != minApi[i] { return x > minApi[i] } }
    return true
  }

  private let lock = NSLock()
  private var rows: [[String: Any]]? = nil
  private var seq = 0
  private(set) var changes = 0

  /// The held rows, or nil when the board is not whole.
  var whole: [[String: Any]]? { lock.lock(); defer { lock.unlock() }; return rows }
  /// The count to hand to `full`: a row or a gap since then means the read is not the board.
  func begin() -> Int { lock.lock(); defer { lock.unlock() }; return seq }
  /// A row that comes while the board is gapped is not applied, but it still counts as a row that came.
  func apply(_ row: [String: Any]) {
    lock.lock(); defer { lock.unlock() }
    guard row["id"] is String, row["stage"] is String else { return }
    seq += 1
    guard var r = rows else { return }
    if let i = r.firstIndex(where: { ($0["id"] as? String) == (row["id"] as? String) }) { r[i] = row } else { r.append(row) }
    rows = r; changes += 1
  }
  func gap() { lock.lock(); defer { lock.unlock() }; rows = nil; seq += 1 }
  /// A full read becomes the held board only when the board was quiet while it ran and the stream was open.
  func full(_ list: [[String: Any]], began: Int, hold: Bool) {
    lock.lock(); defer { lock.unlock() }
    rows = hold && began == seq ? list : nil
  }
}

/// One event of the engine's stream (`text/event-stream`), built line by line.
struct SSEParser {
  private var event = "message", data = ""
  /// Feeds one line (without its line break); a blank line ends an event and returns it.
  mutating func feed(_ line: String) -> (event: String, data: String)? {
    if line.isEmpty {
      defer { event = "message"; data = "" }
      return data.isEmpty ? nil : (event, data)
    }
    if line.hasPrefix(":") { return nil }
    let parts = line.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false)
    let field = String(parts[0]), value = parts.count > 1 ? String(parts[1]).drop { $0 == " " }.description : ""
    if field == "event" { event = value } else if field == "data" { data += (data.isEmpty ? "" : "\n") + value }
    return nil
  }
}


// ---- Commands -----------------------------------------------------------------------------------------------

extension Process {
  /// Waits until the program has ended. Foundation's own wait can miss the end and then never return, also when the program is long gone
  /// (once in a few hundred short commands, two at a time): a start of the engine waited behind it for up to 4.5 minutes (2026-12-30).
  func waitForEnd() {
    var nap: UInt32 = 1_000
    while isRunning { usleep(nap); nap = min(nap * 2, 50_000) }
  }
}

/// One command, run to its end, with its output. It always answers: a command past `timeout` is ended, and `grace` seconds later it is
/// killed and the answer is given, even when a program it left behind still holds its output open.
enum Command {
  private final class State: @unchecked Sendable {
    private let lock = NSLock(); private var answered = false, late = false
    var timedOut: Bool { get { lock.lock(); defer { lock.unlock() }; return late } set { lock.lock(); late = newValue; lock.unlock() } }
    func first() -> Bool { lock.lock(); defer { lock.unlock() }; if answered { return false }; answered = true; return true }
  }
  static func run(_ tool: String, _ args: [String], in dir: String, stdin: String? = nil, env: [String: String]? = nil, timeout: Double, grace: Double = 3) async -> (code: Int32, out: String, timedOut: Bool) {
    await withCheckedContinuation { done in
      let p = Process(), out = Pipe(), state = State()
      p.executableURL = URL(fileURLWithPath: tool); p.arguments = args
      if let env { p.environment = env }
      p.currentDirectoryURL = URL(fileURLWithPath: (dir as NSString).expandingTildeInPath)
      p.standardOutput = out; p.standardError = out
      let input = Pipe(); p.standardInput = stdin == nil ? FileHandle.nullDevice : input
      do { try p.run() } catch { done.resume(returning: (127, error.localizedDescription, false)); return }
      if let stdin { input.fileHandleForWriting.write(Data(stdin.utf8)); try? input.fileHandleForWriting.close() }
      let force = DispatchWorkItem {
        if p.isRunning { kill(p.processIdentifier, SIGKILL) }
        DispatchQueue.global().asyncAfter(deadline: .now() + 0.5) { if state.first() { done.resume(returning: (124, "", true)) } }
      }
      let end = DispatchWorkItem {
        state.timedOut = true
        if p.isRunning { p.terminate() }
        DispatchQueue.global().asyncAfter(deadline: .now() + grace, execute: force)
      }
      DispatchQueue.global().asyncAfter(deadline: .now() + timeout, execute: end)
      DispatchQueue.global().async {
        let data = out.fileHandleForReading.readDataToEndOfFile()
        p.waitForEnd(); end.cancel(); force.cancel()
        if state.first() { done.resume(returning: (p.terminationStatus, String(decoding: data, as: UTF8.self), state.timedOut)) }
      }
    }
  }
}
