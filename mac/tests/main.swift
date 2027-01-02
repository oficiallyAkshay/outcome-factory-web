// Checks for mac/core.swift. Run with mac/test.sh (no Xcode project, no XCTest).
import Foundation
import CryptoKit

var failed = 0, passed = 0
func check(_ ok: @autoclosure () -> Bool, _ what: String, line: Int = #line) {
  if ok() { passed += 1 } else { failed += 1; print("FAIL line \(line): \(what)") }
}
func eq<T: Equatable>(_ a: T, _ b: T, _ what: String, line: Int = #line) { check(a == b, "\(what): got \(a), want \(b)", line: line) }

let UD = "/Use" + "rs"
let now = Date(timeIntervalSince1970: 1_765_000_000) // a fixed clock
let ms = now.timeIntervalSince1970 * 1000
func T(_ id: String, _ stage: String, parent: String? = nil, body: String = "", updated: Double = ms) -> Ticket {
  Ticket(id: id, title: "title \(id)", stage: stage, parent: parent, job: nil, body: body, updated: updated)
}
func Q(_ t: String, _ r: Int, at: Double = ms) -> Question { Question(ticket: t, round: r, text: "Which one?", title: "title \(t)", at: at) }

// The bundled telemetry allowlist (mac/test.sh passes its path): every event below is checked against it.
let allowPath = CommandLine.arguments.dropFirst().first ?? "telemetry-allowlist.json"
do { // the vectors the page also answers (tests/vectors/rules.json)
  let vp = CommandLine.arguments.dropFirst(2).first ?? "../tests/vectors/rules.json"
  if let d = FileManager.default.contents(atPath: vp), let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any] {
    for c in j["doneHeading"] as? [[String: Any]] ?? [] { eq(Rules.isDoneHeading(c["line"] as! String), c["heading"] as! Bool, "heading vector \(c["line"]!)") }
    for c in j["intentOpen"] as? [[String: Any]] ?? [] { eq(Rules.isOpen(c["intent"] as? String), c["open"] as! Bool, "intent vector \(c["intent"]!)") }
    for c in j["waitingQuestions"] as? [[String: Any]] ?? [] { // the waiting-questions list, read the way an engine without the questions route is
      let name = c["name"] as! String
      let r = await OpenQuestions.read(waiting: [T("V-1", c["stage"] as! String)], routeMissing: true) { _ in (["entries": c["entries"] as Any] as [String: Any], 200) }
      let want = c["open"] as? [String: Any]
      eq(r.questions.count, want == nil ? 0 : 1, "waiting vector \(name): count")
      if let w = want, let q = r.questions.first { eq(q.round, w["round"] as! Int, "waiting vector \(name): round"); eq(q.text, w["text"] as! String, "waiting vector \(name): text") }
    }
  } else { check(false, "vector file not readable at \(vp)") }
}
guard let L0 = Allowlist(data: FileManager.default.contents(atPath: allowPath)) else { print("FAIL: no telemetry allowlist at \(allowPath)"); exit(1) }
// As the app reads it: the given list (the engine's, when there is one), with the events only the app's own copy has.
let L = L0.adding(Allowlist(data: FileManager.default.contents(atPath: "telemetry-allowlist.json")))
Telemetry.allowlist = L
let ID = "3f1c2a9e-6b7d-4c1e-9a2f-0e8d7c6b5a41" // a random install id

// ---- Parse ----
do {
  let ts = Parse.tickets([["id": "OF-1", "title": "A", "stage": "waiting", "parent": "OF-0", "updated": 5], ["title": "no id"]])
  eq(ts.count, 1, "a ticket without an id is skipped")
  eq(ts[0].parent, "OF-0", "parent is read")
  let t = ts[0]
  let open: [[String: Any]] = [["kind": "question", "round": 1, "body": ["text": "Pick"], "at": 9]]
  eq(Parse.openQuestion(ticket: t, entries: open)?.text, "Pick", "an unanswered question is open")
  let answered = open + [["kind": "answer", "round": 1]]
  check(Parse.openQuestion(ticket: t, entries: answered) == nil, "an answered round is not open")
  let second = answered + [["kind": "question", "round": 2, "body": ["text": "Again"]]]
  eq(Parse.openQuestion(ticket: t, entries: second)?.round, 2, "the newest round counts")
}

// ---- Board (the menu) ----
do {
  var s = Snapshot(up: true, tickets: [T("A", "running"), T("B", "waiting"), T("C", "waiting"), T("D", "done"),
                                       T("E", "done", updated: ms - 3 * 86_400_000), T("F", "stopped")], questions: [Q("C", 1)])
  let cal = Calendar(identifier: .gregorian)
  var b = Board(s, now: now, calendar: cal)
  eq(b.building, 1, "running tickets are building")
  eq(b.toMerge, 1, "a waiting ticket with no open question waits to merge")
  eq(b.doneToday, 1, "only today's done tickets count")
  eq(b.state, .waiting, "an open question makes the state Waiting on you")
  eq(b.stateLine, "Needs you: 1 question", "state line")
  eq(b.countsLine, "1 of 4 outcomes running · 1 ticket to merge · 1 ticket done today", "counts line: outcomes, not tickets")
  // Three queued outcomes, two tickets running in one of them: the menu says 1 of 3 outcomes running, never "2 running".
  let three = Board(Snapshot(up: true, tickets: [T("O1", "ready"), T("O2", "ready"), T("O3", "ready"),
    Ticket(id: "a", title: "a", stage: "running", parent: "O1", job: nil, body: "", updated: 0),
    Ticket(id: "b", title: "b", stage: "running", parent: "O1", job: nil, body: "", updated: 0),
    Ticket(id: "c", title: "c", stage: "ready", parent: "b", job: nil, body: "", updated: 0)]), now: now, calendar: cal)
  eq(three.runningOutcomes, 1, "two running tickets of one outcome are one running outcome")
  eq(three.openOutcomes, 3, "three queued outcomes are three open outcomes")
  eq(three.building, 2, "the ticket count is kept for the state")
  s.paused = true; b = Board(s, now: now, calendar: cal); eq(b.state, .paused, "paused wins over questions")
  s.up = false; b = Board(s, now: now, calendar: cal); eq(b.state, .down, "down wins over all")
  b = Board(Snapshot(up: true, tickets: [T("A", "running")]), now: now, calendar: cal); eq(b.state, .running, "running")
  // Urgent fixes: priority 1, ready or running; running first. The menu bar bolt and the Dock badge count them.
  var u1 = T("U2", "ready"); u1.priority = 1
  var u2 = T("U1", "running"); u2.priority = 1
  var u3 = T("U3", "done"); u3.priority = 1
  var plainReady = T("P1", "ready")
  b = Board(Snapshot(up: true, tickets: [u1, u2, u3, plainReady]), now: now, calendar: cal)
  eq(b.urgent.map(\.id), ["U1", "U2"], "urgent: running first; a done or an ordinary ticket is not one")
  eq(b.urgentLine, "2 urgent fixes run first", "urgent line")
  eq(Board(Snapshot(up: true, tickets: [plainReady]), now: now, calendar: cal).urgentLine, "", "no urgent fix, no line")
  eq(Parse.tickets([["id": "U9", "stage": "ready", "priority": 1]])[0].priority, 1, "priority is read from the engine's ticket")
  b = Board(Snapshot(up: true), now: now, calendar: cal); eq(b.state, .idle, "nothing to build is idle")
  b = Board(Snapshot(up: true, questions: [Q("B", 1, at: 9), Q("A", 1, at: 1)]), now: now, calendar: cal)
  eq(b.questions.map(\.ticket), ["A", "B"], "questions oldest first")
}

// ---- Routes ----
do {
  eq(Route.timed("api/tickets?limit=1000&offset=0"), "GET tickets", "a timed route keeps no query")
  eq(Route.timed("api/tickets/OF-12"), "GET tickets/{id}", "a timed route keeps no ticket id")
  eq(Route.needs("OF-12"), "#/needs/OF-12", "needs route")
  eq(Route.ticket("a b"), "#/ticket/a%20b", "ids are encoded")
  eq(Route.ticketId(fromInput: " of-12 "), "OF-12", "an id is upper-cased")
  eq(Route.ticketId(fromInput: "https://linear.app/team/issue/OF-7/some-title"), "OF-7", "a tracker link gives its id")
  check(Route.ticketId(fromInput: "") == nil, "empty is nothing")
  check(Route.ticketId(fromInput: "<script>") == nil, "odd text is refused")
}

// ---- Notifications ----
do {
  let all: (NoteKind) -> Bool = { _ in true }
  let base = Snapshot(up: true, tickets: [T("P", "running"), T("K", "running", parent: "P"), T("X", "running")])
  eq(Notes.diff(old: nil, new: base, downFor: 0, wasUpOnce: true, enabled: all), [], "the first read is a baseline")

  var n = base; n.questions = [Q("K", 1)]; n.tickets[1].stage = "waiting"
  var got = Notes.diff(old: base, new: n, downFor: 0, wasUpOnce: true, enabled: all)
  eq(got.map(\.kind), [.question], "a new question notifies")
  eq(got.first?.route, "#/needs/K", "a question opens Needs you on that ticket")
  eq(Notes.diff(old: n, new: n, downFor: 0, wasUpOnce: true, enabled: all), [], "the same question does not notify twice")
  var r2 = n; r2.questions = [Q("K", 2)]
  eq(Notes.diff(old: n, new: r2, downFor: 0, wasUpOnce: true, enabled: all).count, 1, "a new round notifies again")

  var st = base; st.tickets[2].stage = "stopped"
  got = Notes.diff(old: base, new: st, downFor: 0, wasUpOnce: true, enabled: all)
  eq(got.map(\.kind), [.stopped], "a stopped ticket notifies"); eq(got.first?.route, "#/ticket/X", "it opens the ticket")

  var dn = base; dn.tickets[0].stage = "done"; dn.tickets[1].stage = "done"
  got = Notes.diff(old: base, new: dn, downFor: 0, wasUpOnce: true, enabled: all)
  eq(got.map(\.kind), [.outcomeDone], "an outcome done notifies; its child going done does not")
  eq(got.first?.route, "#/outcomes/P", "it opens the outcome")

  var prog = base; prog.tickets[2].stage = "done"; prog.runs = [Run(id: "r", state: "running", started: ms, ended: nil)]
  eq(Notes.diff(old: base, new: prog, downFor: 0, wasUpOnce: true, enabled: all), [], "routine progress sends nothing")

  let top = Snapshot(up: true, tickets: [T("O", "running", body: "## Done when\n- [ ] x")])
  var topDone = top; topDone.tickets[0].stage = "done"
  eq(Notes.diff(old: top, new: topDone, downFor: 0, wasUpOnce: true, enabled: all).map(\.kind), [.outcomeDone], "a top-level ticket with Done when lines is an outcome")
  eq(Notes.outcomeIds([T("U", "new", body: "Done when\n- [ ] x")]), ["U"], "the plain Done when line of the New outcome page counts")
  eq(Notes.outcomeIds([T("V", "new", body: "We are done when it ships")]), [], "the words in a sentence do not")
  // A closed ticket read short (GET /api/tickets?closed=short) has no body: its intent says it is an outcome.
  let light = Parse.tickets([["id": "L", "title": "L", "stage": "done", "intent": "outcome", "short": true, "updated": ms],
                             ["id": "M", "title": "M", "stage": "done", "intent": "build", "short": true, "updated": ms]])
  eq(light.map(\.short), [true, true], "a short row is read as short"); eq(light.map(\.intent), ["outcome", "build"], "its intent is read")
  let lightOld = Snapshot(up: true, tickets: [T("L", "running", body: "## Done when\n- [ ] x"), T("M", "running")])
  let lightNew = Snapshot(up: true, tickets: light)
  eq(Notes.diff(old: lightOld, new: lightNew, downFor: 0, wasUpOnce: true, enabled: all).map(\.id), ["o:L"], "a top-level outcome read short as it closes notifies once")
  eq(Notes.diff(old: lightNew, new: lightNew, downFor: 0, wasUpOnce: true, enabled: all), [], "and not again on the next read")
  eq(Notes.outcomeIds([T("W", "new")].map { var t = $0; t.intent = "outcome"; return t }), [], "a whole row still needs its Done when lines")

  let down = Snapshot(up: false)
  eq(Notes.diff(old: base, new: down, downFor: 1, wasUpOnce: true, enabled: all), [], "one failed read is not down yet")
  eq(Notes.diff(old: down, new: down, downFor: 3, wasUpOnce: true, enabled: all).map(\.kind), [.engineDown], "three failed reads are down")
  eq(Notes.diff(old: down, new: down, downFor: 4, wasUpOnce: true, enabled: all), [], "down is said once")
  eq(Notes.diff(old: down, new: down, downFor: 3, wasUpOnce: false, enabled: all), [], "an engine never seen up is not 'down'")
  eq(Notes.diff(old: down, new: n, downFor: 0, wasUpOnce: true, enabled: all), [], "the first read after a restart is a baseline")

  let off: (NoteKind) -> Bool = { $0 != .question }
  eq(Notes.diff(old: base, new: n, downFor: 0, wasUpOnce: true, enabled: off), [], "a switched-off kind sends nothing")
  eq(Set(NoteKind.allCases.map(\.setting)).count, 5, "five switches")
  check(NoteKind.allCases.contains(.update), "the update note has its own switch")
}

// ---- Pause ----
do {
  let cfg = "{\n  \"paused\": false,\n  \"slots\": 2\n}\n"
  eq(ConfigFile.setPaused(cfg, true), "{\n  \"paused\": true,\n  \"slots\": 2\n}\n", "flips the key, keeps the rest")
  check(ConfigFile.paused(ConfigFile.setPaused(cfg, true)!), "reads paused back")
  eq(ConfigFile.setPaused("{\n  \"slots\": 2\n}", true), "{\n  \"paused\": true,\n  \"slots\": 2\n}", "adds a missing key")
  eq(ConfigFile.setPaused("{}", false), "{ \"paused\": false}", "an empty object")
  check(ConfigFile.setPaused("not json", true) == nil, "no object, no write")
  // A new factory gets one catch-all workstream when its settings have none; never a second one.
  eq(ConfigFile.defaultLanes.count, 1, "one default workstream")
  eq(ConfigFile.defaultLanes.first?["id"] as? String, "main", "named main")
  eq(ConfigFile.defaultLanes.first?["catchAll"] as? Bool, true, "it takes every outcome")
  eq(ConfigFile.defaultLanes.first?["slots"] as? Int, 2, "with 2 slots")
  check(ConfigFile.needsLanes(["slots": 2]), "no lanes key: gets the default")
  check(ConfigFile.needsLanes(["lanes": [Any]()]), "an empty lanes list: gets the default")
  check(!ConfigFile.needsLanes(["lanes": [["id": "web", "values": ["a/b"], "slots": 1]]]), "a workstream already there: no default")
  check(!ConfigFile.needsLanes(nil), "no settings file: nothing to add to")
}

// ---- Paging ----
do {
  let board = (0..<7).map { ["n": $0] as [String: Any] }
  func slice(_ size: Int) -> (Int) async -> [[String: Any]]? { { off in Array(board.dropFirst(off).prefix(size)) } }
  let all = await Paging.all(size: 3, fetch: slice(3))
  eq(all.count, 7, "a board larger than one page is read whole")
  let some = await Paging.all(size: 3, wantsMore: { ($0["n"] as? Int ?? 0) < 2 }, fetch: slice(3))
  eq(some.count, 3, "older pages are not read once they cannot count")
  let none = await Paging.all(size: 3, fetch: { _ in nil })
  eq(none.count, 0, "a failed read gives nothing")
}

// A page cut by the cap says so
do {
  let board = (0..<6).map { ["n": $0] as [String: Any] }
  func slice(_ size: Int) -> (Int) async -> [[String: Any]]? { { off in Array(board.dropFirst(off).prefix(size)) } }
  let capped = await Paging.allCut(size: 3, maxPages: 2, fetch: slice(3))
  check(capped.cut && capped.rows.count == 6, "a full last page at the cap is a cut list")
  let whole = await Paging.allCut(size: 3, maxPages: 3, fetch: slice(3))
  check(!whole.cut && whole.rows.count == 6, "a list that ends within the cap is not cut")
  check(Board(Snapshot(up: true, ticketsCut: true)).ticketsCut, "the board carries the notice")
  check(!Board(Snapshot(up: false, ticketsCut: true)).ticketsCut, "no notice while the engine is down")
}

// ---- Open questions: the reads one tick makes ----
actor Reads { var paths: [String] = []; func add(_ p: String) { paths.append(p) } }
do {
  let waiting = (0..<30).map { T("W-\($0)", "waiting") }
  let rows: [[String: Any]] = (0..<30).map { ["ticket": "W-\($0)", "round": 1, "at": 5, "text": "Pick"] }
  let log = Reads()
  let got = await OpenQuestions.read(waiting: waiting, routeMissing: false) { p in await log.add(p); return (p == OpenQuestions.route ? rows : nil, 200) }
  eq(await log.paths.count, 1, "30 waiting questions are one read")
  eq(got.questions.count, 30, "every row is a question")
  eq(got.questions.first?.text, "Pick", "the text comes from the row")
  // With stats, tickets, runs and config that is 5 reads; with none waiting, 4 and no read of the questions.
  let idleLog = Reads()
  let idle = await OpenQuestions.read(waiting: [T("D-1", "done")], routeMissing: false) { p in await idleLog.add(p); return (nil, 200) }
  eq(await idleLog.paths.count, 0, "an idle tick reads no questions")
  eq(idle.questions.count, 0, "no question")
  // An engine without the route: the old reads, and the route is not asked again.
  let oldLog = Reads()
  let old = await OpenQuestions.read(waiting: [T("W-1", "waiting")], routeMissing: false) { p in
    await oldLog.add(p)
    if p == OpenQuestions.route { return (nil, 404) }
    return (["entries": [["kind": "question", "round": 1, "body": ["text": "Old?"], "at": 1] as [String: Any]]] as [String: Any], 200)
  }
  eq(old.questions.first?.text, "Old?", "the fallback reads the entries")
  check(old.routeMissing, "a 404 marks the route missing")
  let again = Reads()
  _ = await OpenQuestions.read(waiting: [T("W-1", "waiting")], routeMissing: true) { p in await again.add(p); return (nil, 200) }
  eq(await again.paths, ["api/tickets/W-1"], "a missing route is not asked again")
}

// ---- The tick's reads: the day's runs only for the usage report ----
do {
  let nowD = Date(), nowMs = nowD.timeIntervalSince1970 * 1000
  // A fake engine with 11,000 runs in the last 24 hours, newest first, a fifth of them failed and the rest done.
  var day: [[String: Any]] = []
  for i in 0..<11_000 {
    let started: Double = nowMs - Double(i) * 1000
    day.append(["id": "r\(i)", "state": i % 5 == 0 ? "failed" : "done", "started": started, "ended": started + 500])
  }
  func engine(_ log: Reads) -> (String) async -> (Any?, Int) {
    { p in
      await log.add(p)
      if p == "api/stats" { return (["slots": ["used": 0, "total": 2]] as [String: Any], 200) }
      if p == "api/config" { return (["paused": false] as [String: Any], 200) }
      if p.hasPrefix("api/runs?limit=200&offset=") {
        let off = Int(p.split(separator: "=").last ?? "0") ?? 0
        return (Array(day.dropFirst(off).prefix(200)), 200)
      }
      return (nil, 404)
    }
  }
  // A held board (no ticket read) and no waiting ticket (no question read): an idle tick is at most 4 reads, and it takes no run page.
  let idle = Reads()
  let quiet = await TickReads.read(wantRuns: false, now: nowD, get: engine(idle))
  let qq = await OpenQuestions.read(waiting: [T("D-1", "done")], routeMissing: false, get: engine(idle))
  let idlePaths = await idle.paths
  check(idlePaths.count <= 4, "an idle tick makes at most 4 reads (made \(idlePaths.count))")
  check(!idlePaths.contains { $0.hasPrefix("api/runs") }, "an idle tick reads no run page")
  check(quiet.runs == nil && qq.questions.isEmpty, "an idle tick holds no runs")
  // The report is due: the same engine gives the runs, and the report counts them as before.
  let due = Reads()
  let full = await TickReads.read(wantRuns: true, now: nowD, get: engine(due))
  eq(full.runs?.count, 4_000, "the due read takes the pages it always took: 20 of 200")
  var snap = Snapshot(up: true); snap.runs = Parse.runs(full.runs); snap.runsRead = true
  let p = Metrics.payload(snap, installId: "i", appVersion: "0.3.0", osVersion: "15.1", now: nowD)
  let r24 = p["runs_24h"] as? [String: Any]
  eq(r24?["total"] as? Int, 4_000, "the report's runs_24h total is what its own read gave")
  eq((r24?["by_state"] as? [String: Int]) ?? [:], ["failed": 800, "done": 3_200], "the report's by_state counts")
}

// ---- Metrics ----
do {
  let s = Snapshot(up: true, tickets: [T("OF-1", "done", body: "secret body \(UD)/x/repo"), T("OF-2", "Weird Stage!")],
                   runs: [Run(id: "r1", state: "done", started: ms - 1000, ended: ms), Run(id: "r2", state: "failed", started: ms - 3000, ended: ms),
                          Run(id: "old", state: "failed", started: ms - 2 * 86_400_000, ended: ms)],
                   slotsUsed: 1, slotsTotal: 2, avgClaimToDoneMs: 1234)
  let p = Metrics.payload(s, installId: "11111111-2222-3333-4444-555555555555", appVersion: "0.3.0", osVersion: "15.1", now: now)
  let text = Metrics.json(p)
  for bad in ["OF-1", "OF-2", "secret", "/Users", "title", "r1", "Weird"] { check(!text.contains(bad), "the payload must not hold \(bad)") }
  eq((p["runs_24h"] as? [String: Any])?["total"] as? Int, 2, "only the last 24 hours of runs")
  eq((p["failures_24h"] as? [String: Int])?["failed"], 1, "failures by kind")
  eq(((p["tickets"] as? [String: Any])?["by_stage"] as? [String: Int])?["other"], 1, "an odd stage key becomes other")
  eq((p["timings_24h"] as? [String: Any])?["run_median_ms"] as? Int, 2000, "median run time")
  // Every string in the payload is one of the four allowed values.
  func strings(_ v: Any) -> [String] {
    if let s = v as? String { return [s] }
    if let d = v as? [String: Any] { return d.values.flatMap(strings) }
    if let a = v as? [Any] { return a.flatMap(strings) }
    return []
  }
  eq(Set(strings(p)), ["11111111-2222-3333-4444-555555555555", "0.3.0", "15.1"], "no free text in values")
  // Outcome metrics: counts only, keyed by the install.
  let os = Snapshot(up: true, tickets: [T("OF-10", "done"), T("OF-11", "done"), T("OF-12", "running"), T("OF-13", "stopped")], questions: [])
  var kids = os; kids.tickets[1].parent = "OF-10"; kids.tickets[2].parent = "OF-10"
  var kd = kids.tickets; for i in kd.indices { kd[i].updated = ms }; kids.tickets = kd
  let kp = Metrics.payload(kids, installId: "i", appVersion: "0.3.0", osVersion: "15.1", now: now, installAgeDays: 9)
  eq((kp["outcomes"] as? [String: Int])?["done"], 1, "one outcome is done")
  eq((kp["outcomes"] as? [String: Int])?["done_24h"], 1, "it finished in the last day")
  eq((kp["delivery"] as? [String: Int])?["done_7d"], 2, "two tickets done in 7 days")
  eq(kp["install_age_days"] as? Int, 9, "install age is the cohort key")
  check(!Metrics.json(kp).contains("OF-1"), "no ticket id in the outcome payload")
  var before = kids; before.tickets[0].stage = "running"; before.tickets[1].stage = "running"
  let ms1 = Metrics.milestones(old: before, new: kids, already: [], installAgeDays: 3)
  eq(ms1.map(\.name).sorted(), ["first_outcome_done", "first_ticket_done", "outcome_done"], "first milestones and the outcome event")
  eq(Metrics.milestones(old: before, new: kids, already: ["first_ticket_done", "first_outcome_done"], installAgeDays: 3).map(\.name), ["outcome_done"], "a first milestone goes once")
  eq(Metrics.milestones(old: nil, new: kids, already: [], installAgeDays: 3).count, 0, "the first read is a baseline")
  eq(Metrics.milestones(old: kids, new: kids, already: [], installAgeDays: 3).count, 0, "no change, no event")
  // What is sent is what the payload holds: no named metric is dropped on the way out.
  var sent = kp; for k in ["install_id", "app_version", "os_version"] { sent[k] = nil }
  let wire = Telemetry.event("daily_usage", L.trim("daily_usage", sent), installId: ID, appVersion: "0.3.0", osVersion: "15.1")?["properties"] as? [String: Any] ?? [:]
  eq(Set(sent.keys).subtracting(wire.keys), [], "every top-level metric is sent")
  for group in ["outcomes", "delivery", "timings_24h", "runs_24h"] {
    eq(Set((sent[group] as? [String: Any] ?? [:]).keys).subtracting((wire[group] as? [String: Any] ?? [:]).keys), [], "every \(group) metric is sent")
  }
  func setup(_ j: String) -> [String: Any] { Metrics.setup(Data(j.utf8), memoryBytes: 16 * 1_073_741_824) }
  let su = setup(#"{"adapters":{"tracker":{"kind":"linear","team":"ACME"},"agent":{"preset":"codex"},"chat":{"channel":"secret"},"repos":{"acme/app":{},"acme/web":{}}}}"#)
  eq(su["tracker"] as? String, "linear", "the tracker"); eq(su["agent"] as? String, "codex", "the agent")
  eq(su["chat"] as? Bool, true, "chat is set up"); eq(su["repos"] as? Int, 2, "repositories are only counted")
  eq(su["memory_gb"] as? Int, 16, "memory in GB")
  for bad in ["ACME", "acme", "secret"] { check(!Metrics.json(su).contains(bad), "setup must not hold \(bad)") }
  eq(setup("{}")["tracker"] as? String, "local", "no tracker is the local board")
  eq(setup("{}")["agent"] as? String, "claude_code", "no agent is Claude Code")
  eq(setup(#"{"companions":{"agent":"gemini-cli"}}"#)["agent"] as? String, "gemini_cli", "the agent chosen in the app")
  let own = setup(#"{"adapters":{"tracker":{"kind":"acmejira"},"agent":{"cmd":"acmebot"}}}"#)
  eq(own["tracker"] as? String, "other", "a private tracker name stays"); eq(own["agent"] as? String, "other", "a private agent name stays")
  check(Metrics.setup(nil, memoryBytes: 0)["tracker"] == nil, "no config, no guess")
  let suWire = Telemetry.event("daily_usage", ["setup": su], installId: ID, appVersion: "0.3.0", osVersion: "15.1")?["properties"] as? [String: Any] ?? [:]
  eq(Set((suWire["setup"] as? [String: Any] ?? [:]).keys), Set(su.keys), "every setup field is sent")

  var ts = Snapshot(up: true)
  ts.totals = ["done_when_lines": ["total": 3, "met": 1], "graph": ["depth": 4], "workstreams": 2, "errors": ["checks_failed": 1], "odd": "Private words"]
  let tp = Metrics.payload(ts, installId: "i", appVersion: "0.3.0", osVersion: "15.1", now: now)
  let tw = (Telemetry.event("daily_usage", L.trim("daily_usage", tp), installId: ID, appVersion: "0.3.0", osVersion: "15.1")?["properties"] as? [String: Any])?["totals"] as? [String: Any] ?? [:]
  eq(Set(tw.keys), ["done_when_lines", "graph", "workstreams", "errors"], "the engine's counts are sent, free text is not")
  check(Metrics.payload(Snapshot(up: true), installId: "i", appVersion: "0.3.0", osVersion: "15.1")["totals"] == nil, "an older engine gives no totals")

  func pulls(_ j: String) -> Snapshot {
    var s = Snapshot(up: true)
    s.pullRequests = ((try? JSONSerialization.jsonObject(with: Data(j.utf8))) as? [String: Any])?["pull_requests"] as? NSDictionary
    return s
  }
  func sentPulls(_ j: String) -> [String: Int]? {
    let p = Metrics.payload(pulls(j), installId: "i", appVersion: "0.3.0", osVersion: "15.1")
    var sent = p; for k in ["install_id", "app_version", "os_version"] { sent[k] = nil }
    return (Telemetry.event("daily_usage", L.trim("daily_usage", sent), installId: ID, appVersion: "0.3.0", osVersion: "15.1", list: L)?["properties"] as? [String: Any])?["pull_requests"] as? [String: Int]
  }
  eq(sentPulls(#"{"pull_requests":{"opened":12,"merged":1,"open":0}}"#), ["opened": 12, "merged": 1, "open": 0], "the pull request counts are sent, a real 0 and 1 too")
  eq(sentPulls(#"{"pull_requests":{"opened":12,"merged":10}}"#), ["opened": 12, "merged": 10], "an unknown open count is left out, never sent as 0")
  eq(sentPulls(#"{"pull_requests":{"opened":1.5,"merged":true,"open":"2"}}"#), nil, "what is not a whole number is not sent")
  eq(sentPulls(#"{"pull_requests":{"opened":-1,"title":"Private words"}}"#), nil, "no negative count and no other key")
  eq(sentPulls("{}"), nil, "an older engine gives no pull request counts")

  eq(Metrics.median([3, 1, 2]), 2, "odd median"); eq(Metrics.median([1, 2, 3, 4]), 2.5, "even median")

  let imp = SetupImport.parse("cloned\nPASS link \(UD)/x/.zshrc: linked\nFAIL tool gh (fix: install it: brew install gh)\nFAIL port: in use (fix: stop the other app)\nnoise")
  eq(imp.count, 3, "install lines parsed, noise skipped")
  eq(imp[0]["kind"] as? String, "link", "a link line"); eq(imp[0]["detail"] as? String, "linked", "link state")
  eq(imp[1]["kind"] as? String, "tool", "a tool line"); eq(imp[1]["fix"] as? String, "install it: brew install gh", "tool fix")
  eq(imp[2]["name"] as? String, "port", "a doctor line"); eq(imp[2]["ok"] as? Bool, false, "a failing line")
  check(Metrics.due(lastSent: nil, now: now), "first summary is due")
  check(!Metrics.due(lastSent: now.addingTimeInterval(-5 * 3600), now: now), "not within 6 hours")
  check(Metrics.due(lastSent: now.addingTimeInterval(-6 * 3600), now: now), "due again after 6 hours")
  let sent0 = now.addingTimeInterval(-7 * 3600)
  eq(Metrics.sentAt(sent0, status: 200, at: now), now, "an accepted send moves the last-sent time")
  eq(Metrics.sentAt(sent0, status: 500, at: now), sent0, "a non-2xx reply leaves the last-sent time")
  eq(Metrics.sentAt(sent0, status: 401, at: now), sent0, "a refused key leaves the last-sent time")
  eq(Metrics.sentAt(sent0, status: nil, at: now), sent0, "a failed send leaves the last-sent time")
  eq(Metrics.sentAt(nil, status: nil, at: now), nil, "a failed first send stays unsent")
  check(!Metrics.due(lastSent: sent0, lastTried: now.addingTimeInterval(-60), now: now), "a failed send waits before the next try")
  check(Metrics.due(lastSent: sent0, lastTried: now.addingTimeInterval(-5 * 60), now: now), "a failed send is tried again after 5 minutes")
  let yes = Consent(usage: true, installId: ID), no = Consent(usage: false, installId: ID)
  check(Telemetry.target(consent: yes, key: "", host: "") == nil, "no PostHog key, nothing sent")
  check(Telemetry.target(consent: no, key: "phc_x", host: "") == nil, "off, nothing sent")
  check(Telemetry.target(consent: yes, key: "phc_x", host: "http://ph.example") == nil, "plain http is refused")
  eq(Telemetry.target(consent: yes, key: "phc_x", host: "")?.absoluteString, "https://us.i.posthog.com/batch/", "default PostHog host")
  let ev = Telemetry.event("onboarding_finished", ["outcome": "own"], installId: ID, appVersion: "0.3.0", osVersion: "15.1", at: now)!
  let props = ev["properties"] as! [String: Any]
  eq(props["outcome"] as? String, "own", "a listed word is kept")
  eq(props["$process_person_profile"] as? Bool, false, "no person profile")
  eq(props["$geoip_disable"] as? Bool, true, "no location")
  check(props["$ip"] is NSNull, "IP capture is off: the event holds an empty $ip")
  eq(props["is_test"] as? Bool, false, "a real event is not a test event")
  eq(ev["distinct_id"] as? String, ID, "the random install id is the only id")
  eq((Telemetry.batch([ev], key: "phc_x")["batch"] as? [Any])?.count, 1, "batch body")
}

// ---- Doctor ----
do {
  let out = """
  PASS node: v22.9.0
  FAIL gh auth: gh is missing or not signed in (fix: install the GitHub CLI, then run: gh auth login)
  FAIL port: 127.0.0.1:7420 (fix: stop what holds port 7420, or set "port" to a free one)
  some other line
  """
  let ls = Doctor.parse(out, engineUp: false)
  eq(ls.count, 3, "only PASS and FAIL lines")
  eq(ls[1], DoctorLine(name: "gh auth", ok: false, detail: "gh is missing or not signed in", fix: "install the GitHub CLI, then run: gh auth login"), "fix is split out")
  check(!ls[2].ok, "a busy port fails when the engine is not ours")
  check(Doctor.parse(out, engineUp: true)[2].ok, "the port passes when our engine holds it")
  eq(Doctor.cliPrefix("outcome-factory serve"), "outcome-factory", "drops serve")
  eq(Doctor.cliPrefix("node /x/bin/of.mjs serve --every 30"), "node /x/bin/of.mjs", "drops serve and its options")
  eq(Doctor.cliPrefix("of"), "of", "no serve, as is")
  check(Doctor.keyLooksValid("lin_api_" + String(repeating: "a", count: 40)), "a Linear-shaped key")
  check(!Doctor.keyLooksValid("abc\" ; rm -rf /"), "quotes and spaces are refused")
}

// ---- Permission cards ----
do {
  func st(_ id: String, _ raw: String) -> String { PermissionCard.card(id: id, raw: raw)["state"] as? String ?? "" }
  func act(_ id: String, _ raw: String) -> [String: String]? { PermissionCard.card(id: id, raw: raw)["action"] as? [String: String] }
  eq(PermissionCard.ids, ["notifications", "files", "keychain", "login", "automation"], "five permissions, in order")
  eq(st("notifications", "ok"), "ok", "notifications allowed")
  eq(act("notifications", "todo")?["op"], "permissionAsk", "not asked: ask")
  eq(act("notifications", "denied")?["op"], "permissionFix", "denied: open settings")
  check(act("notifications", "ok") == nil, "allowed: no button")
  eq(st("files", "denied"), "denied", "files denied")
  eq(act("files", "todo")?["op"], "permissionAsk", "files not asked: ask")
  eq(act("keychain", "denied")?["label"], "Open Keychain Access", "keychain fix")
  eq(st("login", "off"), "off", "login off")
  eq(act("login", "off")?["op"], "permissionAsk", "login off: turn on")
  eq(st("login", "approval"), "todo", "login waits for approval")
  eq(act("login", "approval")?["op"], "permissionFix", "approval: open login items")
  eq(st("login", "on"), "ok", "login on")
  eq(st("automation", "unneeded"), "unneeded", "automation not needed")
  check(act("automation", "unneeded") == nil, "not needed: no button")
  for id in PermissionCard.ids { for raw in ["ok", "todo", "denied", "off", "approval", "unneeded"] {
    let c = PermissionCard.card(id: id, raw: raw)
    for k in ["name", "why", "line"] { check((c[k] as? String)?.first?.isUppercase == true, "\(id) \(raw) \(k) starts with a capital") }
    if let a = c["action"] as? [String: String] { check(a["label"]?.first?.isUppercase == true, "\(id) \(raw) label starts with a capital") }
  } }
}

// ---- Node download ----
do {
  let sums = """
  aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  node-v22.12.0-aix-ppc64.tar.gz
  1111111111111111111111111111111111111111111111111111111111111111  node-v22.12.0-darwin-arm64.tar.gz
  2222222222222222222222222222222222222222222222222222222222222222  node-v22.12.0-darwin-x64.tar.gz
  3333333333333333333333333333333333333333333333333333333333333333  node-v22.12.0-darwin-x64.tar.xz
  """
  eq(NodeDist.pick(shasums: sums, arch: "arm64")?.file, "node-v22.12.0-darwin-arm64.tar.gz", "node file for arm64")
  eq(NodeDist.pick(shasums: sums, arch: "x64")?.sha256, String(repeating: "2", count: 64), "node hash for x64")
  check(NodeDist.pick(shasums: "", arch: "x64") == nil, "no list, no file")
  check(NodeDist.pick(shasums: "abc  node-v22.1.0-darwin-x64.tar.gz", arch: "x64") == nil, "a short hash is refused")
  eq(NodeDist.arch("arm64"), "arm64", "arch arm")
  eq(NodeDist.arch("x86_64"), "x64", "arch intel")
  eq(NodeDist.major("v22.11.0\n"), 22, "major with v")
  eq(NodeDist.major("junk"), 0, "major unreadable")
  check(NodeDist.isNewEnough("v22.5.0") && NodeDist.isNewEnough("v24.1.0"), "22.5 and up are enough")
  check(!NodeDist.isNewEnough("v22.4.1"), "22.4 is too old for the engine")
  check(!NodeDist.isNewEnough("v20.18.0") && !NodeDist.isNewEnough(""), "20 and empty are not")
}

// ---- Health ----
do {
  func d(_ code: Int32?, _ log: String, waited: Double = 30, running: Bool = false, err: String? = nil) -> Problem? {
    Health.diagnose(exitCode: code, log: log, waited: waited, running: running, startError: err, port: 7420)
  }
  check(d(nil, "", waited: 3, running: true) == nil, "starting and young: no problem yet")
  eq(d(1, "Error: listen EADDRINUSE: address already in use 127.0.0.1:7420")?.kind, "port", "port in use")
  check(d(1, "listen EADDRINUSE")?.actions.contains("usePort") == true, "port offers another port")
  eq(d(127, "zsh:1: command not found: outcome-factory")?.kind, "missing", "engine not found")
  eq(d(1, "Error [ERR_UNKNOWN_BUILTIN_MODULE]: No such built-in module: node:sqlite")?.kind, "node", "old node")
  eq(d(nil, "", err: "Outcome Factory could not get Node.js ready.")?.actions.first, "installNode", "node error offers install")
  let crash = d(1, "a\nb\nTypeError: x is undefined")
  eq(crash?.kind, "crash", "a crash")
  eq(crash?.lines.last, "TypeError: x is undefined", "a crash quotes the log")
  eq(d(nil, "", waited: 25, running: true)?.kind, "slow", "runs but does not answer after 20 s")
  check(d(nil, "", waited: 25, running: false) == nil, "not run yet: nothing to say")
  eq(Health.tail("1\n\n2\n3", 2), ["2", "3"], "tail skips blank lines")
  eq([0, 1, 4, 9].map(Health.backoff), [2, 4, 32, 60], "backoff doubles up to a minute")
  let now = Date()
  check(Health.shouldRestart(crashes: Array(repeating: now.addingTimeInterval(-10), count: 4), now: now), "four crashes: try again")
  check(!Health.shouldRestart(crashes: Array(repeating: now.addingTimeInterval(-10), count: 5), now: now), "five in five minutes: stop and show it")
  check(Health.shouldRestart(crashes: Array(repeating: now.addingTimeInterval(-400), count: 9), now: now), "old crashes do not count")
  check(Health.shouldRevive(up: false, downFor: 3, running: false, lastExit: nil, startError: nil, startEngine: true), "an adopted engine that exited is started again")
  check(!Health.shouldRevive(up: false, downFor: 4, running: false, lastExit: nil, startError: nil, startEngine: true), "once per outage, not on every read")
  check(!Health.shouldRevive(up: false, downFor: 3, running: true, lastExit: nil, startError: nil, startEngine: true), "a process the app owns restarts through its own exit handler")
  check(!Health.shouldRevive(up: false, downFor: 3, running: false, lastExit: 1, startError: nil, startEngine: true), "a crash wait owns it")
  check(!Health.shouldStartOnConnect(processAlive: true, handingOver: false, lastExit: nil, startError: nil, startEngine: true), "connect starts no engine while a taken-over engine is alive but slow to answer")
  check(Health.shouldStartOnConnect(processAlive: false, handingOver: false, lastExit: nil, startError: nil, startEngine: true), "connect starts an engine when no engine process is alive")
  check(Health.leavesEngineOnQuit(startEngine: true), "a quit with Keep running on leaves the engine for the next app")
  check(!Health.leavesEngineOnQuit(startEngine: false), "a quit with Keep running off stops the engine")
  check(!Health.shouldStartOnConnect(processAlive: false, handingOver: true, lastExit: nil, startError: nil, startEngine: true), "connect waits while a hand-over owns it")
  check(!Health.shouldRevive(up: false, downFor: 3, running: false, lastExit: nil, startError: "x", startEngine: true), "a problem screen owns it")
  check(!Health.shouldRevive(up: false, downFor: 3, running: false, lastExit: nil, startError: nil, startEngine: false), "the person runs the engine themselves")
  check(!Health.shouldRevive(up: true, downFor: 0, running: false, lastExit: nil, startError: nil, startEngine: true), "an engine that answers is left alone")
  do { // no engine process runs: started again within 30 seconds, with a growing gap; a user stop stays
    var r = Health.Revival(); let t0 = Date(timeIntervalSince1970: 1_000_000)
    func read(_ dt: Double, alive: Bool = false, stopped: Bool = false, up: Bool = false, busy: Bool = false) -> Bool {
      r.read(up: up, processAlive: alive, ownerStopped: stopped, busy: busy, now: t0.addingTimeInterval(dt)) }
    check(!read(0), "the outage begins: nothing yet")
    check(!read(10), "not before 15 seconds")
    check(read(16), "no engine process: started within 30 seconds")
    check(!read(20), "one start per gap")
    check(!read(40), "the next gap is 30 seconds")
    check(read(47), "started again after the 30 second gap")
    check(Health.Revival.gap(1) == 30 && Health.Revival.gap(2) == 60 && Health.Revival.gap(9) == 300, "the gap grows to 300 seconds")
    check(!read(48, up: true) && r.attempts == 0, "an answering engine resets it")
    var o = Health.Revival()
    check(!o.read(up: false, processAlive: false, ownerStopped: true, busy: false, now: t0) && !o.read(up: false, processAlive: false, ownerStopped: true, busy: false, now: t0.addingTimeInterval(600)), "an engine the user stopped stays stopped")
    var a = Health.Revival()
    check(!a.read(up: false, processAlive: true, ownerStopped: false, busy: false, now: t0) && !a.read(up: false, processAlive: true, ownerStopped: false, busy: false, now: t0.addingTimeInterval(600)), "a running process is left to Unanswered")
    var b = Health.Revival()
    check(!b.read(up: false, processAlive: false, ownerStopped: false, busy: true, now: t0) && !b.read(up: false, processAlive: false, ownerStopped: false, busy: true, now: t0.addingTimeInterval(60)), "a hand-over owns the engine")
  }
  do { // an engine that ends after SIGTERM with a slow stop, or a stale "busy", never holds the start for more than 90 seconds
    let t0 = Date(timeIntervalSince1970: 1_000_000)
    // adopted engine: its lock still says stopping after it ended, no process, nothing answers
    var r = Health.Revival()
    func read(_ dt: Double, busy: Bool = true) -> Bool { r.read(up: false, processAlive: false, ownerStopped: false, busy: busy, now: t0.addingTimeInterval(dt)) }
    check(!read(0) && !read(30) && !read(89), "a busy state with no process holds the start for a while")
    check(read(91), "after 90 seconds a busy state with no process no longer blocks the start")
    check(!read(95), "one start per gap after that")
    var live = Health.Revival()
    check(!live.read(up: false, processAlive: true, ownerStopped: false, busy: true, now: t0) && !live.read(up: false, processAlive: true, ownerStopped: false, busy: true, now: t0.addingTimeInterval(600)), "a live process keeps it held however long")
    var gone = Health.Revival()
    check(!gone.read(up: false, processAlive: false, ownerStopped: true, busy: true, now: t0) && !gone.read(up: false, processAlive: false, ownerStopped: true, busy: true, now: t0.addingTimeInterval(600)), "a user stop is never overridden by the bound")
    // a start that hangs does not block the next try for more than 90 seconds
    check(Health.startBlocked(starting: true, since: t0, now: t0.addingTimeInterval(15)), "a start in its first 20 seconds blocks another")
    check(!Health.startBlocked(starting: true, since: t0, now: t0.addingTimeInterval(21)), "a start that hangs for 21 seconds does not block the next try")
    check(Health.startBlocked(starting: true, since: t0, fetching: true, now: t0.addingTimeInterval(60)), "a start that fetches the engine has 90 seconds")
    check(!Health.startBlocked(starting: true, since: t0, fetching: true, now: t0.addingTimeInterval(91)), "and no more")
    check(!Health.startBlocked(starting: false, since: nil, now: t0), "no start under way blocks nothing")
    // the engine ends after SIGTERM (adopted or started by the app): started again within 30 seconds, one log line for each end
    let term = Health.endDecision(code: 15, signal: true, stopping: false, leaveRunning: false, crashes: [], now: t0)
    check(term.action == .start(after: 1) && !term.crash && term.line.contains("signal 15") && term.line.contains("starting one in 1 s"), "SIGTERM: started again in a second, the line names code and reason")
    let slow = Health.endDecision(code: 0, signal: false, stopping: false, leaveRunning: false, crashes: [], now: t0)
    check(slow.action == .start(after: 1) && slow.line.contains("exit code 0"), "a slow stop that ends with exit 0 is started again")
    check(Health.endDecision(code: 75, signal: false, stopping: false, leaveRunning: false, crashes: [], now: t0).action == .start(after: 0), "exit 75 starts at once")
    let crash = Health.endDecision(code: 1, signal: false, stopping: false, leaveRunning: false, crashes: [], now: t0)
    check(crash.action == .start(after: 2) && crash.crash && crash.line.contains("a crash"), "a crash starts after a wait and is named")
    let five = Health.endDecision(code: 1, signal: false, stopping: false, leaveRunning: false, crashes: Array(repeating: t0, count: 4), now: t0)
    check(five.action == .none && five.line.contains("no start"), "the fifth crash in five minutes decides not to start, and says why")
    let asked = Health.endDecision(code: 15, signal: true, stopping: true, leaveRunning: false, crashes: [], now: t0)
    check(asked.action == .none && asked.line.contains("asked for the stop"), "an end the app asked for says it starts nothing")
    let upd = Health.endDecision(code: 0, signal: false, stopping: false, leaveRunning: true, crashes: [], now: t0)
    check(upd.action == .none && upd.line.contains("updating"), "an end during an app update says it starts nothing")
    // an engine that ends because another one runs is taken over, not started again; a late answer costs one start at most
    let again = Health.endDecision(code: Health.alreadyRunningCode, signal: false, stopping: false, leaveRunning: false, crashes: [], now: t0, shortRun: 1)
    check(again.action == .adopt && !again.crash && again.line.contains("already runs") && again.line.contains("exit code 73"), "exit 73: the app takes the running engine over and says so in one line")
    var adopted = Health.Adoption(), starts = 1 // the one start that ended with 73
    adopted.begin(now: t0)
    for tick in 1...30 where !adopted.holds(now: t0.addingTimeInterval(Double(tick) * 3)) { starts += 1 } // the app tries every 3 s; the engine answers at 60 s
    check(starts == 1, "an engine that answers late: one start, none while the app waits on it")
    check(adopted.holds(now: t0.addingTimeInterval(119)) && !adopted.holds(now: t0.addingTimeInterval(121)), "the wait on a taken-over engine is bounded, so a hung one is still handled")
    adopted.answered()
    check(!adopted.holds(now: t0.addingTimeInterval(61)), "once the engine answers the wait ends")
    // a normal stop of the app's own engine, after a run that was not short, still starts again in 1 second
    // An engine that ends with 0 seconds after its start because another one holds the lock: the app takes the running one.
    let zeroOther = Health.endDecision(code: 0, signal: false, stopping: false, leaveRunning: false, crashes: [], now: t0, shortRun: 1, otherRuns: true)
    check(zeroOther.action == .adopt && !zeroOther.crash, "a short exit 0 with another engine alive: adopt, start none")
    check(Health.endDecision(code: 0, signal: false, stopping: false, leaveRunning: false, crashes: [], now: t0, shortRun: 1, otherRuns: false).action == .start(after: 1), "a short exit 0 with no other engine: start again")
    check(Health.endDecision(code: 0, signal: false, stopping: false, leaveRunning: false, crashes: [], now: t0, shortRun: 0, otherRuns: true).action == .start(after: 1), "a long-lived engine that stops is not adopted")
    // The app restarts within a second of starting an engine, before it answers: it takes that engine, no second start.
    let young = EngineFile(pid: 4242, port: 7436)
    eq(EngineChoice.choose(file: young, pidAlive: true, answering: [], saved: 7420, config: nil, fresh: true), .use(port: 7436), "a fresh live engine that does not answer yet is taken")
    eq(EngineChoice.choose(file: young, pidAlive: true, answering: [], saved: 7420, config: nil, fresh: false), .start, "an old live engine that does not answer is left to the unanswered check")
    eq(EngineChoice.choose(file: young, pidAlive: false, answering: [], saved: 7420, config: nil, fresh: true), .start, "a fresh file whose process is dead starts one")
    check(Health.nextShortRun(previous: 3, lived: 600) == 0, "a start that lived long ends the row of short starts")
    let normal = Health.endDecision(code: 0, signal: false, stopping: false, leaveRunning: false, crashes: [], now: t0, shortRun: 0)
    check(normal.action == .start(after: 1) && !normal.crash, "a normal stop after a long run starts again in 1 second")
    check(Health.endDecision(code: 15, signal: true, stopping: false, leaveRunning: false, crashes: [], now: t0, shortRun: 1).action == .start(after: 1), "the first short start still waits 1 second")
    // short starts in a row wait longer each time, whatever the exit code
    var row = 0, waits: [Double] = []
    for _ in 1...8 {
      row = Health.nextShortRun(previous: row, lived: 2)
      if case .start(let w) = Health.endDecision(code: 0, signal: false, stopping: false, leaveRunning: false, crashes: [], now: t0, shortRun: row).action { waits.append(w) }
    }
    check(waits == [1, 2, 4, 8, 16, 32, 60, 60], "short normal stops wait 1, 2, 4, 8, 16, 32, then 60 seconds")
    if case .start(let w) = Health.endDecision(code: 75, signal: false, stopping: false, leaveRunning: false, crashes: [], now: t0, shortRun: 4).action {
      check(w == 8, "exit 75 in a short row waits too")
    } else { check(false, "exit 75 starts") }
    if case .start(let w) = Health.endDecision(code: 1, signal: false, stopping: false, leaveRunning: false, crashes: [], now: t0, shortRun: 4).action {
      check(w == 8, "a crash in a short row waits the longer of the two")
    } else { check(false, "a crash starts") }
    // each decision not to start has its reason, written once per change
    check(Health.Revival.hold(up: false, processAlive: false, ownerStopped: true, busy: false)?.contains("owner") == true, "user stop is named")
    check(Health.Revival.hold(up: false, processAlive: false, ownerStopped: false, busy: true)?.contains("hand-over") == true, "busy is named")
    check(Health.Revival.hold(up: false, processAlive: true, ownerStopped: false, busy: false)?.contains("does not answer") == true, "a live process is named")
    check(Health.Revival.hold(up: false, processAlive: false, ownerStopped: false, busy: false) == nil && Health.Revival.hold(up: true, processAlive: true, ownerStopped: true, busy: true) == nil, "no hold, no line")
  }
  let lockHome = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("of-lock-\(getpid())")
  try? FileManager.default.createDirectory(at: lockHome, withIntermediateDirectories: true)
  try? "123\nabc\n".write(to: lockHome.appendingPathComponent("engine.lock"), atomically: true, encoding: .utf8)
  check(!Health.engineStopping(home: lockHome), "an engine that holds its lock is not stopping")
  try? "123\nabc\nstopping\n".write(to: lockHome.appendingPathComponent("engine.lock"), atomically: true, encoding: .utf8)
  check(Health.engineStopping(home: lockHome), "the engine's own stop marks its lock")
  try? FileManager.default.removeItem(at: lockHome)
  let at = ["a", "b"].joined(separator: "@") + ".com"
  let fake = ["gh" + "p_abcdefghij1234567890", "lin_" + "api_abcdefghijklmnop", "token=abc123", at, "s" + "k-abcdefghijkl"].joined(separator: " ")
  let r = Health.redact("\(UD)/pat/x " + fake, home: "\(UD)/pat")
  check(r.hasPrefix("~/x"), "home becomes ~")
  check(!r.contains("ghp_") && !r.contains("lin_api_") && !r.contains("abc123") && !r.contains(at) && !r.contains("sk-abc"), "keys, tokens and emails are taken out")
  let rep = Health.report(app: "0.3.0", engine: "0.2.0", os: "15.1", problem: crash, log: "\(UD)/pat/a\nboom", home: "\(UD)/pat")
  check(rep.contains("App: 0.3.0") && rep.contains("Engine: 0.2.0") && rep.contains("macOS: 15.1"), "report has versions")
  check(rep.contains("~/a") && !rep.contains("\(UD)/pat"), "report is redacted")
  let u = Health.issueURL(repo: "o/r", title: "T", body: String(repeating: "x", count: 9000))?.absoluteString ?? ""
  check(u.hasPrefix("https://github.com/o/r/issues/new?title=T&body=") && u.count < 6200, "issue link is prefilled and short")
}

// ---- Unanswered: the engine runs but does not answer ----
do {
  let t0 = Date(timeIntervalSince1970: 1_765_000_000), started = t0.addingTimeInterval(-600)
  /// Feeds failed reads every 5 seconds from `from` for `seconds`, and returns each step that was not a wait, with its second.
  func feed(_ u: inout Unanswered, from: Double, seconds: Double, startedAt: Date? = started, handingOver: Bool = false) -> [(Double, Unanswered.Step)] {
    var out: [(Double, Unanswered.Step)] = []
    for s in stride(from: from, through: from + seconds, by: 5) {
      let step = u.read(up: false, alive: true, startedAt: startedAt, handingOver: handingOver, now: t0.addingTimeInterval(s))
      if step != .wait { out.append((s, step)) }
    }
    return out
  }
  // A running engine that fails its health call for 60 seconds: normal priority first, a restart 15 seconds later.
  var u = Unanswered()
  let steps = feed(&u, from: 0, seconds: 80)
  eq(steps.map(\.1), [.normalPriority, .restart], "60 s unanswered: normal priority, then a restart")
  eq(steps.map(\.0), [60, 75], "the priority at 60 s, the restart 15 s after it")
  var helped = Unanswered()
  _ = feed(&helped, from: 0, seconds: 60)
  eq(helped.read(up: true, alive: true, startedAt: started, handingOver: false, now: t0.addingTimeInterval(65)), .wait, "it answers after the priority")
  eq(feed(&helped, from: 70, seconds: 10).map(\.1), [], "an engine that answered again starts a new count")
  var short = Unanswered()
  _ = feed(&short, from: 0, seconds: 50)
  _ = short.read(up: true, alive: true, startedAt: started, handingOver: false, now: t0.addingTimeInterval(55))
  eq(feed(&short, from: 60, seconds: 50).map(\.1), [], "one answer between failed reads: never 60 s in a row")
  var gone = Unanswered()
  _ = feed(&gone, from: 0, seconds: 55)
  eq(gone.read(up: false, alive: false, startedAt: started, handingOver: false, now: t0.addingTimeInterval(60)), .wait, "an engine that ended is the crash path's")

  // A slow start and an update hand-over cause no restart.
  var slow = Unanswered()
  let fresh = t0
  eq(feed(&slow, from: 0, seconds: 85, startedAt: fresh).map(\.1), [], "no restart, nor a priority change, in the first 90 s after a start")
  var late = Unanswered()
  _ = feed(&late, from: 0, seconds: 50) // the old engine had failed 50 s when the new one started
  eq(feed(&late, from: 55, seconds: 85, startedAt: t0.addingTimeInterval(55)).map(\.1), [], "a new start begins a new count")
  var hand = Unanswered()
  eq(feed(&hand, from: 0, seconds: 300, handingOver: true).map(\.1), [], "no restart while an update hands over")
  eq(feed(&hand, from: 305, seconds: 55).map(\.1), [], "after the hand-over the count starts again")

  // A slow engine whose log still moves is not stopped; a stuck one is.
  func feedMoving(_ u: inout Unanswered, from: Double, seconds: Double, moving: Bool) -> [(Double, Unanswered.Step)] {
    var out: [(Double, Unanswered.Step)] = []
    for s in stride(from: from, through: from + seconds, by: 5) {
      let step = u.read(up: false, alive: true, startedAt: started, handingOver: false, moving: moving, now: t0.addingTimeInterval(s))
      if step != .wait { out.append((s, step)) }
    }
    return out
  }
  var busyEngine = Unanswered()
  eq(feedMoving(&busyEngine, from: 0, seconds: 900, moving: true).map(\.1), [], "an engine that answers late but still writes is not stopped")
  eq(busyEngine.menuLine, "The engine is busy and slow to answer. It is still working.", "the status says the engine is busy")
  var stuck = Unanswered()
  eq(feedMoving(&stuck, from: 0, seconds: 80, moving: false).map(\.1), [.normalPriority, .restart], "an engine whose log is silent is still replaced")
  // A start has its own, longer limit.
  var longStart = Unanswered()
  eq(feed(&longStart, from: 0, seconds: 280, startedAt: t0).map(\.1), [], "no restart in the first 300 s of a start")
  // Two forced stops in a row are further apart than the first two starts.
  var spaced = Unanswered()
  let firsts = feedMoving(&spaced, from: 0, seconds: 1200, moving: false).filter { $0.1 == .restart }.map(\.0)
  check(firsts.count >= 2 && firsts[1] - firsts[0] > firsts[0], "the second forced stop waits longer than the first")

  // The fourth restart in an hour does not happen, and the menu bar line shows.
  var many = Unanswered()
  var restarts: [Double] = [], at = 0.0
  while at < 3000 {
    let s = feed(&many, from: at, seconds: 75, startedAt: nil)
    restarts += s.filter { $0.1 == .restart }.map(\.0)
    at += 80
  }
  eq(restarts.count, 3, "at most 3 restarts in an hour")
  check(many.gaveUp, "after the third it gives up")
  eq(many.menuLine, "The engine runs but does not answer. 3 restarts this hour did not help.", "the menu bar says so in one line")
  eq(Unanswered().menuLine, nil, "no line before that")
  eq(feed(&many, from: 3700, seconds: 0, startedAt: nil).map(\.1), [.restart], "an hour after the first, a restart is free again")
  check(!many.gaveUp && many.menuLine == nil, "and the line goes")
  _ = many.read(up: true, alive: true, startedAt: nil, handingOver: false, now: t0.addingTimeInterval(3800))
  check(many.menuLine == nil, "an engine that answers clears the line")

  // The two process steps on real processes. A heat tool puts the engine in the background band (priority 4).
  func priority(_ pid: pid_t) -> Int32 {
    var info = proc_taskinfo()
    return proc_pidinfo(pid, PROC_PIDTASKINFO, 0, &info, Int32(MemoryLayout<proc_taskinfo>.size)) > 0 ? info.pti_priority : -1
  }
  let slept = Process(); slept.executableURL = URL(fileURLWithPath: "/bin/sleep"); slept.arguments = ["30"]
  try? slept.run()
  let before = priority(slept.processIdentifier) // 31 on a Mac; lower on a runner that starts its jobs niced
  _ = setpriority(PRIO_DARWIN_PROCESS, id_t(slept.processIdentifier), PRIO_DARWIN_BG)
  eq(priority(slept.processIdentifier), 4, "a background engine runs at priority 4")
  Unanswered.normalPriority(slept.processIdentifier)
  eq(priority(slept.processIdentifier), before, "normal priority puts it back where it started")
  slept.terminate(); slept.waitUntilExit()

  // A build that runs during the restart is still running after it: the engine process ends, its job does not.
  let engine = Process(), out = Pipe()
  engine.executableURL = URL(fileURLWithPath: "/bin/sh")
  engine.arguments = ["-c", "sleep 30 & echo $!; wait"] // the engine, and a job it started
  engine.standardOutput = out
  try? engine.run()
  var line = Data()
  while !line.contains(UInt8(ascii: "\n")) { let d = out.fileHandleForReading.availableData; if d.isEmpty { break }; line += d }
  let job = pid_t(String(decoding: line, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)) ?? 0
  check(job > 0 && kill(job, 0) == 0, "the job runs before the restart")
  check(Unanswered.end(engine.processIdentifier), "the engine is ended")
  engine.waitUntilExit()
  eq(engine.terminationReason, .uncaughtSignal, "the engine process ended")
  check(job > 0 && kill(job, 0) == 0, "the job still runs after the engine ended")
  if job > 0 { kill(job, SIGKILL) }
}

// ---- EngineDist ----
do {
  eq(EngineDist.version(asset: "outcome-factory-0.2.0.tgz"), "0.2.0", "engine file version")
  check(EngineDist.version(asset: "OutcomeFactory.dmg") == nil && EngineDist.version(asset: "outcome-factory-x.tgz") == nil, "other files are not the engine")
  let picked = EngineDist.pick(assets: [["name": "OutcomeFactory.dmg", "browser_download_url": "https://x/d"], ["name": "outcome-factory-0.3.1.tgz", "browser_download_url": "https://x/e.tgz"]])
  eq(picked?.version, "0.3.1", "picks the engine file")
  eq(picked?.url.absoluteString, "https://x/e.tgz", "and its address")
  check(EngineDist.pick(assets: []) == nil, "no files, no engine")
}

// ---- PageDist ----
do {
  check(PageDist.isNewer("20260102000000", than: "20260101235959"), "later commit time is newer")
  check(!PageDist.isNewer("2", than: "2") && !PageDist.isNewer("x", than: "1"), "equal or unreadable is not newer")
  check(PageDist.engine("0.10.0", meets: "0.9.1") && PageDist.engine("0.2.0", meets: "0.2.0"), "engine meets by number")
  check(!PageDist.engine("0.2.0", meets: "0.3.0"), "older engine")
  check(PageDist.engine(nil, meets: "0.0.0") && !PageDist.engine(nil, meets: "0.1.0"), "unknown engine")
  func rel(_ tag: String, _ names: [String]) -> [String: Any] { ["tag_name": tag, "assets": names.map { ["name": $0, "browser_download_url": "https://x/\($0)"] }] }
  let list = [rel("v0.2.0", ["OutcomeFactory.dmg"]), rel("page-9", ["page.json", "page-9.tar.gz"]), rel("page-11", ["page.json", "page-11.tar.gz"]),
              rel("page-12", ["page.json"]), rel("page-../x", ["page.json"])]
  eq(PageDist.newest(list)?.build, "11", "newest complete front-end release")
  check(PageDist.newest([]) == nil, "no releases")
  let info = PageInfo(Data(#"{"version":"0.4.2","build":"20261212045519","minEngineApi":"0.2.0"}"#.utf8))
  eq(info?.version, "0.4.2", "page.json holds a release number")
  eq(info?.build, "20261212045519", "and the build that orders downloads")
  eq(info?.minEngineApi, "0.2.0", "and the oldest engine")
  let old = PageInfo(Data(#"{"version":"20261209101500","minEngineApi":"0.2.0"}"#.utf8))
  check(old?.build == "20261209101500" && old?.version == nil, "an older page.json: its date stamp is the build, never a version")
  check(PageInfo(Data(#"{"version":"../5"}"#.utf8)) == nil, "a build is digits only")
  check(PageInfo(Data(#"{"version":"0.4.2"}"#.utf8)) == nil, "a release number with no build is not read")
  let b = PageInfo(build: "10"), d = PageInfo(build: "11", minEngineApi: "0.2.0")
  check(PageDist.useDownloaded(d, bundled: b, engine: "0.2.0", failed: nil), "newer download wins")
  check(!PageDist.useDownloaded(nil, bundled: b, engine: "0.2.0", failed: nil), "none downloaded")
  check(!PageDist.useDownloaded(d, bundled: b, engine: "0.2.0", failed: "11"), "failed to load")
  check(!PageDist.useDownloaded(d, bundled: b, engine: "0.1.0", failed: nil), "engine too old")
  check(!PageDist.useDownloaded(d, bundled: PageInfo(build: "12"), engine: "0.2.0", failed: nil), "app update overtook it")
  // A dev link whose source folder is gone is dropped, and the released page shows again.
  do {
    let fm = FileManager.default
    let root = NSTemporaryDirectory() + "dev-page-\(UUID().uuidString)", home = root + "/web", src = root + "/src"
    defer { try? fm.removeItem(atPath: root) }
    for dir in [home + "/20260101000000", home + "/20260202000000", home + "/dev", src] { try? fm.createDirectory(atPath: dir, withIntermediateDirectories: true) }
    for dir in [home + "/20260101000000", home + "/20260202000000", home + "/dev", src] { fm.createFile(atPath: dir + "/index.html", contents: Data()) }
    fm.createFile(atPath: home + "/20260202000000/page.json", contents: Data(#"{"version":"20260202000000"}"#.utf8))
    fm.createFile(atPath: home + "/dev/page.json", contents: Data(#"{"version":"99999999999999","minEngineApi":"0.0.0","dev":"\#(src)"}"#.utf8))
    try? fm.createSymbolicLink(atPath: home + "/current", withDestinationPath: home + "/dev")
    eq(PageInfo(fm.contents(atPath: home + "/dev/page.json")!)?.dev, src, "page.json names the dev source folder")
    check(!PageDist.dropGoneDev(home: home), "a dev link whose folder is there stays")
    eq(try? fm.destinationOfSymbolicLink(atPath: home + "/current"), home + "/dev", "and the app still shows it")
    try? fm.removeItem(atPath: src)
    check(PageDist.dropGoneDev(home: home), "a dev link whose folder is gone is dropped")
    eq(try? fm.destinationOfSymbolicLink(atPath: home + "/current"), "20260202000000", "the newest downloaded release shows again")
    check(!fm.fileExists(atPath: home + "/dev"), "the dev copy is removed")
    check(!PageDist.dropGoneDev(home: home), "a release is never dropped")
    // No release downloaded yet: current goes away, so the page inside the app shows and the updater installs the release.
    for dir in [home + "/20260101000000", home + "/20260202000000"] { try? fm.removeItem(atPath: dir) }
    try? fm.createDirectory(atPath: home + "/dev", withIntermediateDirectories: true)
    fm.createFile(atPath: home + "/dev/index.html", contents: Data())
    fm.createFile(atPath: home + "/dev/page.json", contents: Data(#"{"version":"99999999999999","dev":"\#(src)"}"#.utf8))
    try? fm.removeItem(atPath: home + "/current")
    try? fm.createSymbolicLink(atPath: home + "/current", withDestinationPath: home + "/dev")
    check(PageDist.dropGoneDev(home: home), "a gone dev link with no release beside it is dropped")
    check((try? fm.destinationOfSymbolicLink(atPath: home + "/current")) == nil, "and nothing is linked, so the app's own page shows")
  }
  eq(Version.newest(["0.3.9", nil, "0.10.0", "20261212045519", "0.4.2"]), "0.10.0", "the newest release number, compared as numbers")
  check(Version.newest([nil, "20261212045519", "x.y.z"]) == nil, "a date stamp is no release number")
}

// ---- One engine ----
do {
  let f = EngineFile(pid: 4242, port: 7436)
  eq(EngineFile(Data(#"{"pid":4242,"port":7436,"url":"http://127.0.0.1:7436","version":"0.9.0","startedAt":"x"}"#.utf8)), f, "engine.json is read")
  eq(EngineFile(Data(#"{"pid":1,"port":7436,"token":"abc"}"#.utf8))?.token, "abc", "the token is read")
  check(EngineFile(Data(#"{"pid":1,"port":7436,"token":""}"#.utf8))?.token == nil, "an empty token is no token")
  let claim = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("of-engine-\(getpid()).json")
  try? Data(#"{"pid":1,"port":7436,"token":"t0k"}"#.utf8).write(to: claim)
  var r = URLRequest(url: URL(string: "http://127.0.0.1:7436/api/lanes")!); r.engineAuth(file: claim)
  eq(r.value(forHTTPHeaderField: "Authorization"), "Bearer t0k", "a call to the engine carries its token")
  try? Data(#"{"pid":1,"port":7436}"#.utf8).write(to: claim)
  var r2 = URLRequest(url: URL(string: "http://127.0.0.1:7436/api/lanes")!); r2.engineAuth(file: claim)
  check(r2.value(forHTTPHeaderField: "Authorization") == nil, "an engine without a token gets no header")
  try? FileManager.default.removeItem(at: claim)
  // Writes carry the owner credential, reads the file token, as the engine's command line does.
  do {
    let fm = FileManager.default
    let home = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("of-owner-\(getpid())")
    try? fm.createDirectory(at: home, withIntermediateDirectories: true)
    defer { try? fm.removeItem(at: home) }
    let file = home.appendingPathComponent("engine.json"), owner = home.appendingPathComponent("owner.token")
    func claimIs(_ json: String) { try? Data(json.utf8).write(to: file) }
    func sent(_ method: String = "POST", url: String = "http://127.0.0.1:7436/api/tickets/T-1/answer", env: [String: String] = [:]) -> String? {
      var q = URLRequest(url: URL(string: url)!); q.httpMethod = method; q.engineAuth(file: file, env: env)
      return q.value(forHTTPHeaderField: "Authorization")
    }
    claimIs(#"{"pid":\#(getpid()),"port":7436,"token":"filetok"}"#)
    eq(sent(), "Bearer filetok", "no owner file (an older engine): a write carries engine.json's token")
    try? Data(" \n".utf8).write(to: owner)
    eq(sent(), "Bearer filetok", "an empty owner file: the same")
    try? Data("ownertok\n".utf8).write(to: owner)
    eq(sent(), "Bearer ownertok", "a write carries the owner credential, without its line end")
    eq(sent("GET"), "Bearer filetok", "a read carries the file token")
    try? Data("newtok\n".utf8).write(to: owner)
    eq(sent(), "Bearer newtok", "the owner file is read at every call")
    eq(sent(env: ["OF_TOKEN": "envtok"]), "Bearer envtok", "OF_TOKEN wins, as for the engine")
    eq(sent(env: ["OF_TOKEN": ""]), "Bearer newtok", "an empty OF_TOKEN is none")
    eq(sent(url: "http://127.0.0.1:7420/api/tickets/T-1/answer"), "Bearer filetok", "another port than engine.json's never gets the owner credential")
    eq(sent(url: "http://example.com:7436/api/tickets/T-1/answer"), "Bearer filetok", "nor does another host")
    claimIs(#"{"pid":99999999,"port":7436,"token":"filetok"}"#)
    eq(sent(), "Bearer filetok", "nor a claim whose process is gone")
    claimIs(#"{"pid":\#(getpid()),"port":7436}"#)
    eq(sent(), "Bearer newtok", "an engine.json without a token: a write still carries the owner file, as the command line does")
    check(sent("GET") == nil, "and a read gets no header")
    try? fm.removeItem(at: file)
    check(sent() == nil, "no engine.json: no token leaves the app")
  }
  check(PageAnswer.headers.contains("content-security-policy"), "the page gets a stored file's sandbox, so its script cannot call the engine")
  check(EngineFile(Data(#"{"pid":4242}"#.utf8)) == nil && EngineFile(Data("nope".utf8)) == nil && EngineFile(Data(#"{"pid":1,"port":0}"#.utf8)) == nil, "a broken file is no file")
  eq(EngineChoice.configPort(Data(#"{"port":7436,"x":1}"#.utf8)), 7436, "config port")
  check(EngineChoice.configPort(Data("{}".utf8)) == nil && EngineChoice.configPort(nil) == nil, "no config port")
  eq(EngineChoice.candidates(file: f, saved: 7420, config: 7420), [7436, 7420], "candidates are unique, file first")
  // file live: use it, whatever the saved port says
  eq(EngineChoice.choose(file: f, pidAlive: true, answering: [7436], saved: 7420, config: nil), .use(port: 7436), "live file wins over the saved port")
  eq(EngineChoice.choose(file: f, pidAlive: true, answering: [7436, 7420], saved: 7420, config: nil), .use(port: 7436), "live file wins when the saved port answers too")
  // file stale: dead pid, or its port does not answer
  eq(EngineChoice.choose(file: f, pidAlive: false, answering: [], saved: 7420, config: nil), .start, "stale file (dead pid), nothing answers: start")
  eq(EngineChoice.choose(file: f, pidAlive: true, answering: [], saved: 7420, config: nil), .start, "stale file (no answer), nothing answers: start")
  eq(EngineChoice.choose(file: f, pidAlive: false, answering: [7420], saved: 7420, config: nil), .use(port: 7420), "stale file but the saved port answers: use it, never a second engine")
  // no file (old engine)
  eq(EngineChoice.choose(file: nil, pidAlive: false, answering: [7420], saved: 7420, config: nil), .use(port: 7420), "no file, saved port answers: use it")
  eq(EngineChoice.choose(file: nil, pidAlive: false, answering: [7436], saved: 7420, config: 7436), .use(port: 7436), "no file, only the config port answers: use it")
  eq(EngineChoice.choose(file: nil, pidAlive: false, answering: [7420, 7436], saved: 7420, config: 7436), .use(port: 7420), "no file, both answer: the saved port")
  eq(EngineChoice.choose(file: nil, pidAlive: false, answering: [], saved: 7420, config: 7436), .start, "no file, nothing answers: start")
  eq(EngineChoice.choose(file: nil, pidAlive: false, answering: [9999], saved: 7420, config: nil), .start, "an answer on an unknown port is not looked for")
}

// ---- Updates ----
do {
  let found = UpdateFound(appVersion: "0.4.1", appBuild: "6", pageBuild: nil, pageVersion: nil, engine: "0.4.2")
  eq(found.version, "0.4.2", "one version: the newest part found")
  eq(found.body, "Outcome Factory 0.4.2 is ready. Click to see what changed.", "one product name, one number")
  let page = UpdateFound(appVersion: nil, appBuild: nil, pageBuild: "20261209101500", pageVersion: "0.4.3", engine: nil)
  eq(page.body, "Outcome Factory 0.4.3 is ready. Click to see what changed.", "a front-end update names the product and its number")
  for f in [found, page, UpdateFound(appVersion: "0.3.0", appBuild: "6", pageBuild: "20261209101500", pageVersion: nil, engine: "0.3.2")] {
    check(!f.body.lowercased().contains("page") && !f.body.contains("Dec") && !f.body.contains("engine") && !f.body.contains("app "), "no part names and no date: \(f.body)")
  }
  check(UpdateFound().isEmpty, "nothing found is empty")
  eq(found.key, "app:6|engine:0.4.2", "the notify-once key")
  check(UpdateText.shouldNotify(found, last: nil), "a first find is said")
  check(!UpdateText.shouldNotify(found, last: found.key), "the same set is not said twice")
  var next = found; next.engine = "0.4.3"
  check(UpdateText.shouldNotify(next, last: found.key), "a different set is said")
  check(!UpdateText.shouldNotify(UpdateFound(), last: nil), "nothing found says nothing")

  eq(UpdateText.appUpdated(build: "6", version: "0.3.0", stored: nil), UpdateText.Seen(note: nil, store: "6"), "the first launch only stores")
  eq(UpdateText.appUpdated(build: "6", version: "0.3.0", stored: "5"), UpdateText.Seen(note: "Outcome Factory updated to 0.3.0", store: "6"), "a bigger build is said, by its version")
  eq(UpdateText.appUpdated(build: "10", version: "0.3.0", stored: "9").note, "Outcome Factory updated to 0.3.0", "builds compare as numbers")
  eq(UpdateText.appUpdated(build: "6", version: "0.3.0", stored: "6"), UpdateText.Seen(), "the same build says nothing")
  eq(UpdateText.appUpdated(build: "5", version: "0.3.0", stored: "6"), UpdateText.Seen(note: nil, store: "5"), "an older build is stored, not said")
  eq(UpdateText.appUpdated(build: "0.3.0", version: "0.3.0", stored: "5"), UpdateText.Seen(), "a build that is no number says nothing")
  eq(UpdateText.engineChanged(seen: "0.3.1", stored: nil), UpdateText.Seen(note: nil, store: "0.3.1"), "the first engine read only stores")
  eq(UpdateText.engineChanged(seen: "0.3.2", stored: "0.3.1"), UpdateText.Seen(note: "Outcome Factory updated to 0.3.2", store: "0.3.2"), "a newer version is said by the product name")
  eq(UpdateText.engineChanged(seen: "0.3.1", stored: "0.3.1"), UpdateText.Seen(), "the same engine says nothing")
  eq(UpdateText.engineChanged(seen: "0.3.0", stored: "0.3.1"), UpdateText.Seen(note: nil, store: "0.3.0"), "an older engine is stored, not said")

  // What the update window is sent
  let avail = UpdateShow(phase: .available, version: "0.4.2", from: "0.4.1").json
  eq(avail["phase"] as? String, "available", "the phase")
  check(avail["version"] as? String == "0.4.2" && avail["from"] as? String == "0.4.1" && avail["progress"] == nil, "the version, what runs now, and no share yet")
  eq(UpdateShow(phase: .downloading, version: "0.4.2", from: nil, progress: 0.4237).json["progress"] as? Double, 0.42, "the share done, in hundredths")
  eq(UpdateShow(phase: .downloading, version: "0.4.2", from: nil, progress: 1.7).json["progress"] as? Double, 1, "never past the whole")
  eq(UpdateShow(phase: .failed, version: nil, from: nil, error: "The download failed.").json["error"] as? String, "The download failed.", "a failure says why")
  eq(Set(UpdateShow(phase: .failed, version: "1.0.0", from: "0.9.0", progress: 0.5, error: "x").json.keys), Set(["phase", "version", "from", "progress", "error"]), "the fields the bridge names")
  eq(UpdateShow.overall(step: 0, of: 2, fraction: 0.5), 0.25, "the first of two downloads half done")
  eq(UpdateShow.overall(step: 1, of: 2, fraction: 1), 1, "the second done is the whole")
  eq(UpdateShow.overall(step: 0, of: 0, fraction: 1), 0, "nothing to download")

  // The restart after an installed update: a 10-minute countdown, Later starts it again at most 3 times, then it restarts
  let t0 = Date(timeIntervalSince1970: 1_000_000)
  var cd = RestartCountdown(start: t0)
  eq(RestartCountdown.seconds, 600, "the countdown is 10 minutes")
  eq(cd.remaining(t0), 600, "it starts at 10:00")
  eq(cd.remaining(t0.addingTimeInterval(61.4)), 539, "it counts down in whole seconds")
  check(!cd.due(t0.addingTimeInterval(599)), "no restart before the countdown ends")
  eq(cd.latersLeft, 3, "3 Laters at the start")
  var at = t0
  for n in 1...3 {
    at = at.addingTimeInterval(500)
    check(cd.later(at), "Later \(n) starts the countdown again")
    eq(cd.remaining(at), 600, "Later \(n): 10:00 again")
    eq(cd.latersLeft, 3 - n, "Later \(n): one less left")
    check(!cd.due(at.addingTimeInterval(599)), "Later \(n): no restart before its countdown ends")
  }
  let last = at.addingTimeInterval(300)
  check(!cd.later(last), "a 4th Later is refused")
  eq(cd.remaining(last), 300, "the refused Later leaves the countdown as it was")
  check(cd.due(at.addingTimeInterval(600)), "after 3 Laters the restart happens when the countdown ends")
  eq(cd.remaining(at.addingTimeInterval(700)), 0, "never below zero")
  let rs = UpdateShow(phase: .restarting, version: "0.4.2", from: nil, seconds: 540, laters: 2).json
  check(rs["phase"] as? String == "restarting" && rs["seconds"] as? Int == 540 && rs["laters"] as? Int == 2, "the window is sent the seconds left and the Laters left")
  check(UpdateShow(phase: .available, version: "0.4.2", from: nil).json["seconds"] == nil, "no countdown outside the restart")
  // After a restart the kept What's new version goes back to the version that ran before it, so the new features show once.
  eq(UpdateText.seenAfterRestart(seen: "0.4.3", ranBefore: "0.4.1"), "0.4.1", "the card seen before the restart shows again after it")
  eq(UpdateText.seenAfterRestart(seen: "", ranBefore: "0.4.1"), "0.4.1", "nothing kept yet: the version that ran before")
  eq(UpdateText.seenAfterRestart(seen: nil, ranBefore: "0.4.1"), "0.4.1", "no setting yet: the version that ran before")
  eq(UpdateText.seenAfterRestart(seen: "0.4.0", ranBefore: "0.4.1"), nil, "an older kept version stays: it already shows more")
  eq(UpdateText.seenAfterRestart(seen: "0.4.1", ranBefore: "0.4.1"), nil, "the same version stays")
  eq(UpdateText.seenAfterRestart(seen: "0.4.3", ranBefore: "20261212"), nil, "a version that is no release number changes nothing")

  let st = EngineStatus(Data(#"{"version":"0.3.1","latest":"0.3.2","available":true,"auto":false}"#.utf8))
  eq(st, EngineStatus(Data(#"{"version":"0.3.1","latest":"0.3.2","available":true,"auto":false}"#.utf8)), "the status reads the same twice")
  check(st?.available == true && st?.latest == "0.3.2" && st?.auto == false, "the engine's update status is read")
  check(EngineStatus(Data(#"{"version":"0.3.1","latest":null,"available":false,"auto":true}"#.utf8))?.latest == nil, "no latest is nil")
  check(EngineStatus(Data("nope".utf8)) == nil, "a status that is no JSON is nothing")
  check(EngineRun(Data(#"{"state":"installed","version":"0.3.2"}"#.utf8))?.failure == nil, "installed is no failure")
  check(EngineRun(Data(#"{"state":"current","version":"0.3.1"}"#.utf8))?.failure == nil, "current is no failure")
  eq(EngineRun(Data(#"{"state":"failed","error":"No network."}"#.utf8))?.failure, "No network.", "failed carries its error")
  eq(EngineRun(Data(#"{"state":"failed"}"#.utf8))?.failure, "Outcome Factory could not update.", "a failure with no reason still says so")
  // Install now asks the engine to update: only a 200 answer can be a finished update.
  let ok = Data(#"{"state":"installed","version":"0.3.2"}"#.utf8)
  check(EngineRun.failure(code: 200, data: ok) == nil, "a 200 answer that installed is no failure")
  check(EngineRun.failure(code: 500, data: ok) != nil, "an engine answering 500 is a failure, whatever the body says")
  eq(EngineRun.failure(code: 500, data: Data()), "The engine answered 500, so it was not updated.", "a 500 says what the engine answered")
  check(EngineRun.failure(code: 404, data: ok) != nil, "a 404 is a failure")
  eq(EngineRun.failure(code: nil, data: Data()), "The engine did not answer.", "no answer is a failure")
  eq(EngineRun.failure(code: 200, data: Data(#"{"state":"failed","error":"No network."}"#.utf8)), "No network.", "a 200 that says failed carries its error")
  // A failed automatic update is retried every 5 minutes: one report and one notice for each cause.
  check(UpdateText.shouldReportFailure("The download failed.", last: nil), "the first failure is reported")
  check(!UpdateText.shouldReportFailure("The download failed.", last: "The download failed."), "the same failure again is not")
  check(UpdateText.shouldReportFailure("The update feed is not readable.", last: "The download failed."), "another cause is")
  eq(UpdateText.downloadFailure(status: 404, error: nil), "The download failed: the server answered 404.", "a download names the status")
  eq(UpdateText.downloadFailure(status: nil, error: "The Internet connection appears to be offline."), "The download failed: The Internet connection appears to be offline.", "a download names the network fault")
  check(UpdateText.failureReason(UpdateText.downloadFailure(status: 503, error: nil)) == .download, "a named download cause is still the download reason")
  eq(PageDist.downloadMissed, "The download failed: no answer.", "a page download with no answer says so, and is tried again at the next look")
  check(UpdateText.failureReason(PageDist.downloadMissed) == .download, "and reports the download reason")
  check(UpdateText.retriesDownload(status: nil) && UpdateText.retriesDownload(status: 503) && UpdateText.retriesDownload(status: 429), "a fault that may pass is retried")
  check(!UpdateText.retriesDownload(status: 404) && !UpdateText.retriesDownload(status: 403), "a missing file is not retried")
  check(UpdateText.skipsFailedBuild("7", failed: "7") && !UpdateText.skipsFailedBuild("8", failed: "7") && !UpdateText.skipsFailedBuild("7", failed: nil), "a failed build is skipped until a newer one is out")
}

// ---- A downloaded front end must be signed by the key built into the app ----
do {
  let signer = Curve25519.Signing.PrivateKey()
  let key = signer.publicKey.rawRepresentation.base64EncodedString()
  let archive = Data("page archive".utf8)
  func hex(_ d: Data) -> String { SHA256.hash(data: d).map { String(format: "%02x", $0) }.joined() }
  func sign(_ build: String, _ sum: String) -> String { try! signer.signature(for: Data("page-\(build):\(sum)".utf8)).base64EncodedString() }
  let good = PageInfo(build: "20261212045519", sha256: hex(archive), signature: sign("20261212045519", hex(archive)))
  check(PageDist.refusal(good, archive: archive, key: key) == nil, "a release signed by the built-in key is accepted")
  // The app holds the current key and the next one: a page signed by either is accepted, one signed by neither is refused.
  let next = Curve25519.Signing.PrivateKey().publicKey.rawRepresentation.base64EncodedString()
  let stranger = Curve25519.Signing.PrivateKey().publicKey.rawRepresentation.base64EncodedString()
  check(PageDist.refusal(good, archive: archive, key: next + "\n" + key + "\n") == nil, "a release signed by the current key is accepted when the app also holds the next one")
  check(PageDist.refusal(good, archive: archive, key: key + " " + next) == nil, "keys separated by a space are read")
  check(PageDist.refusal(good, archive: archive, key: next + "," + stranger) != nil, "a release signed by a key the app does not hold is refused, however many it holds")
  check(PageDist.refusal(PageInfo(build: good.build, sha256: good.sha256), archive: archive, key: key + "\n" + next) != nil, "an unsigned release is refused when the app holds two keys")
  check(PageDist.keys(" a,b\nc\t").count == 3, "the key text splits on spaces, commas, tabs and new lines")
  check(PageDist.refusalNotice("the release is not signed by the key this app trusts").contains("does not accept it: the release is not signed"), "a refused page reads in plain words")
  check(UpdateText.releaseProblem(Data(#"{"text":"The app release is failing"}"#.utf8)) == "The app release is failing", "a release problem notice carries its text")
  check(UpdateText.releaseProblem(Data("not json".utf8)) == nil && UpdateText.releaseProblem(Data(#"{"text":""}"#.utf8)) == nil, "an unreadable or empty release problem shows nothing")
  // Someone who can write a release swaps the archive and writes the checksum of the new one: the old signature no longer fits.
  let evil = Data("page archive that holds the engine token".utf8)
  let tampered = PageInfo(build: good.build, sha256: hex(evil), signature: good.signature)
  check(PageDist.refusal(tampered, archive: evil, key: key) != nil, "a tampered archive with a recomputed checksum is refused")
  check(PageDist.refusal(good, archive: evil, key: key) != nil, "an archive that fails its checksum is refused")
  check(PageDist.refusal(PageInfo(build: good.build, sha256: good.sha256), archive: archive, key: key) != nil, "page.json with no signature is refused")
  check(PageDist.refusal(PageInfo(build: good.build, sha256: good.sha256, signature: "not base64!"), archive: archive, key: key) != nil, "a signature that is not base64 is refused")
  let other = Curve25519.Signing.PrivateKey().publicKey.rawRepresentation.base64EncodedString()
  check(PageDist.refusal(good, archive: archive, key: other) != nil, "a signature from another key is refused")
  check(PageDist.refusal(good, archive: archive, key: "") != nil, "an app with no built-in key refuses every release")
  check(PageDist.refusal(PageInfo(build: good.build, signature: good.signature), archive: archive, key: key) != nil, "page.json with no checksum is refused")
  let moved = PageInfo(build: "20261212045520", sha256: good.sha256, signature: good.signature)
  check(PageDist.refusal(moved, archive: archive, key: key) != nil, "a signature does not carry over to another build")
  eq(PageInfo(Data(#"{"build":"20261212045519","signature":"abc"}"#.utf8))?.signature, "abc", "page.json's signature is read")
}

// ---- Page cache headers: a reload must read the page files again ----
do {
  let h = PageCache.headers(contentType: "text/css")
  eq(h["Content-Type"], "text/css", "the content type is kept")
  eq(h["Cache-Control"], "no-store", "the page is never cached by the web view")
  eq(h["Pragma"], "no-cache", "old caches are told not to keep it")
}

// ---- Dictation: on device only, and the text it sends the page ----
do {
  eq(DictationPlan.engine(analyzerReady: true, recognizerOnDevice: true), .analyzer, "SpeechAnalyzer first when its model is on the Mac")
  eq(DictationPlan.engine(analyzerReady: false, recognizerOnDevice: true), .recognizer, "else the on-device SFSpeechRecognizer")
  check(DictationPlan.engine(analyzerReady: false, recognizerOnDevice: false) == nil, "never a recognizer that would send audio off the Mac")
  var h = DictationPlan.Heard()
  eq(h.add("use three", final: false), "use three", "a volatile result shows at once")
  eq(h.add("use three retries", final: false), "use three retries", "a newer volatile result replaces it")
  eq(h.add("Use three retries.", final: true), "Use three retries.", "the final result takes its place")
  eq(h.add("with a", final: false), "Use three retries. with a", "the next volatile result rides after the final text")
  eq(h.add("With a 30 second wait.", final: true), "Use three retries. With a 30 second wait.", "final results add up")
  eq(DictationPlan.ending(heard: "Use three retries.")["state"] as? String, "end", "words heard: the session ends")
  eq(DictationPlan.ending(heard: "  ")["error"] as? String, "nospeech", "nothing heard: the page says no speech was heard")
  // A voice note: its audio, its transcript and its bars go to the page; no audio or no words keeps nothing.
  let audio = Data([0, 0, 0, 24, 102, 116, 121, 112]) // the start of an m4a file
  let end = VoiceNote.ending(heard: " Use three retries. ", audio: audio, seconds: 14.26, levels: (0..<96).map { Double($0 % 10) / 10 })
  eq(end["state"] as? String, "end", "a note with words ends")
  eq(end["text"] as? String, "Use three retries.", "its transcript, trimmed")
  eq(end["audio"] as? String, audio.base64EncodedString(), "its m4a, as base64")
  eq(end["type"] as? String, "audio/mp4", "typed as m4a audio")
  eq(end["seconds"] as? Double, 14.3, "its length, to a tenth of a second")
  eq((end["levels"] as? [Double])?.count, 48, "48 bars, however long the note")
  eq((end["levels"] as? [Double])?.first, 0.1, "each bar is the loudest level of its part")
  eq(VoiceNote.ending(heard: "", audio: audio, seconds: 3, levels: [])["error"] as? String, "nospeech", "no words: no note")
  eq(VoiceNote.ending(heard: "Hi", audio: nil, seconds: 3, levels: [])["error"] as? String, "failed", "no audio: no note")
  // Test mode: off unless a sound file is named; a file and its words stand in for the microphone.
  let sound = FileManager.default.temporaryDirectory.appendingPathComponent("of-voice-test-\(UUID().uuidString).m4a")
  try? audio.write(to: sound)
  defer { try? FileManager.default.removeItem(at: sound) }
  check(VoiceTestSource.load([:]) == nil, "test mode is off by default")
  check(VoiceTestSource.load(["OF_VOICE_TEST_AUDIO": sound.path]) == nil, "a file with no transcript leaves it off")
  check(VoiceTestSource.load(["OF_VOICE_TEST_AUDIO": sound.path + ".missing", "OF_VOICE_TEST_TRANSCRIPT": "Hi"]) == nil, "a missing file leaves it off")
  let src = VoiceTestSource.load(["OF_VOICE_TEST_AUDIO": sound.path, "OF_VOICE_TEST_TRANSCRIPT": " Fixed words. ", "OF_VOICE_TEST_SECONDS": "2.5"])
  eq(src?.transcript, "Fixed words.", "test mode: its transcript, trimmed")
  eq(src?.seconds, 2.5, "test mode: its length")
  eq(src.map { VoiceNote.ending(heard: $0.transcript, audio: $0.audio, seconds: $0.seconds, levels: $0.levels)["audio"] as? String }, audio.base64EncodedString(), "test mode: the file goes out as the note's audio")
  let ticketEnv = ["OF_VOICE_TEST_AUDIO": sound.path, "OF_VOICE_TEST_TRANSCRIPT": "Fixed words.", "OF_VOICE_TEST_TICKET": " X-1 "]
  check(VoiceTestSource.autoTicket([:]) == nil, "no click: off by default")
  check(VoiceTestSource.autoTicket(["OF_VOICE_TEST_AUDIO": sound.path, "OF_VOICE_TEST_TRANSCRIPT": "Hi"]) == nil, "a sound file with no ticket: off")
  check(VoiceTestSource.autoTicket(["OF_VOICE_TEST_TICKET": "X-1"]) == nil, "a ticket with no sound file: off")
  eq(VoiceTestSource.autoTicket(ticketEnv), "X-1", "a sound file and a ticket: starts by itself")
  if let s2 = VoiceTestSource.load(ticketEnv), let d = (try? JSONSerialization.jsonObject(with: Data(VoiceTestSource.payload(ticket: "X-1", s2).utf8))) as? [String: Any] {
    eq(d["ticket"] as? String, "X-1", "the payload names the ticket")
    eq(d["audio"] as? String, audio.base64EncodedString(), "the payload carries the sound file")
    eq(d["state"] as? String, "end", "the payload is a finished note")
  } else { check(false, "the payload reads back") }
  eq(VoiceNote.bars([0.2, 0.5], count: 48), [0.2, 0.5], "a short note keeps its levels")
  eq(VoiceNote.level(rms: 0), 0, "silence is 0")
  eq(VoiceNote.level(rms: 1), 1, "full scale is 1")
  check(abs(VoiceNote.level(rms: 0.0316) - 0.4) < 0.01, "-30 dB is 0.4")
}

// ---- Whisper: off on a fresh install, set up, then the mic uses it; off again, Apple's speech ----
do {
  let there: (String) -> Bool = { $0 == "/w/small" }
  var w = WhisperSetup()
  check(!w.on && w.model == nil && w.job == nil, "a fresh install: Whisper off, no model")
  eq(DictationPlan.engine(whisper: w.ready(folderExists: there), analyzerReady: true, recognizerOnDevice: true), .analyzer, "a fresh install: the mic uses Apple's speech")
  check(!w.canTurnOn(), "the switch cannot turn on before a model is set up")
  eq(WhisperModel.preset, .small, "Small is picked first")
  eq(WhisperModel.allCases.map(\.name), ["Small", "Large turbo"], "the setup lists both models")
  eq(WhisperModel.allCases.map(\.mb), [220, 650], "with their download sizes")
  let j = w.json
  eq((j["models"] as? [[String: Any]])?.compactMap { $0["key"] as? String }, ["small", "turbo"], "the page gets both models")
  check(j["model"] is NSNull && j["job"] is NSNull && j["on"] as? Bool == false, "and no model, no job, off")
  // The download of Small, line by line as of-whisper prints them.
  w.job = .downloading(.small, got: 0)
  for line in [#"{"got":112000000}"#, #"{"got":217352929,"phase":"checking"}"#] { if let l = WhisperSetup.line(line) { w.apply(l, for: .small) } }
  eq(w.job, .checking(.small), "the download is checked after it")
  w.job = .downloading(.small, got: 0)
  w.apply(WhisperSetup.line(#"{"got":112000000}"#)!, for: .small)
  eq(w.json["job"].flatMap { ($0 as? [String: Any])?["got"] as? Int64 }, 112_000_000, "the page sees the bytes so far")
  eq(w.json["job"].flatMap { ($0 as? [String: Any])?["total"] as? Int64 }, 217_000_000, "of the model's size")
  w.apply(WhisperSetup.line(#"{"got":999999999}"#)!, for: .small)
  eq(w.job, .downloading(.small, got: 217_000_000), "progress never passes the size")
  eq(WhisperSetup.line(#"{"ready":"\/w\/small"}"#), .ready("/w/small"), "the helper's ready line")
  w.apply(.ready("/w/small"), for: .small)
  check(w.on && w.model == .small && w.folder == "/w/small" && w.job == nil, "after the check: Small is the model and Whisper is on")
  eq(DictationPlan.engine(whisper: w.ready(folderExists: there), analyzerReady: true, recognizerOnDevice: true), .whisper, "after setup the mic uses Whisper")
  check(!w.ready(folderExists: { _ in false }), "a model folder that is gone: Apple's speech again")
  w.on = false
  eq(DictationPlan.engine(whisper: w.ready(folderExists: there), analyzerReady: true, recognizerOnDevice: true), .analyzer, "turned off: Apple's speech again")
  check(w.canTurnOn(), "and the switch turns it on again with no new download")
  var f = WhisperSetup()
  f.job = .downloading(.turbo, got: 5)
  f.apply(WhisperSetup.line(#"{"error":"The network is down."}"#)!, for: .turbo)
  eq(f.job, .failed(.turbo, why: "The network is down."), "a failed download says why")
  check(!f.on && f.model == nil, "and Whisper stays off")
  eq(WhisperSetup.line(#"{"text":"Use three retries."}"#), .text("Use three retries."), "dictation's text line")
  eq(WhisperSetup.line(#"{"end":true}"#), .end, "and its end")
  check(WhisperSetup.line("not json") == nil, "anything else is skipped")
}

// ---- Saving a file the page holds ----
do {
  eq(SaveName.free("plan.md") { _ in false }, "plan.md", "a free name is kept")
  eq(SaveName.free("plan.md") { ["plan.md", "plan 2.md"].contains($0) }, "plan 3.md", "a taken name gets the next number")
  eq(SaveName.free("../../a/plan.md") { _ in false }, "plan.md", "only the file name is used")
  eq(SaveName.free("..") { _ in false }, "file", "no name goes above Downloads")
}

// ---- Claude Code: finding it, reading its sign-in, taking a pasted key ----
do {
  eq(ClaudeSetup.lastPath("Last login: Tue\nwelcome\n\(UD)/me/.local/bin/claude\n"), "\(UD)/me/.local/bin/claude", "the last absolute path is the answer")
  eq(ClaudeSetup.lastPath("/old/claude\n/new/claude\nbye"), "/new/claude", "the last path wins over an earlier one")
  check(ClaudeSetup.lastPath("claude: aliased to x\nalias claude=foo") == nil, "an alias is not a path")
  check(ClaudeSetup.lastPath("") == nil, "no output is no path")
  eq(ClaudeSetup.knownPaths(home: "\(UD)/me")[0], "\(UD)/me/.local/bin/claude", "the native installer's folder comes first")
  eq(ClaudeSetup.newest(["2.1.9", "2.1.341", "2.0.5"]), "2.1.341", "versions compare as numbers")
  check(ClaudeSetup.newest([]) == nil, "no versions, no newest")

  eq(ClaudeSetup.account(forKey: "sk-ant-" + "oat01-" + String(repeating: "a", count: 40)), "CLAUDE_CODE_OAUTH_TOKEN", "a token goes to its account")
  eq(ClaudeSetup.account(forKey: "sk-ant-" + "api03-" + "Ab_-" + String(repeating: "9", count: 30)), "ANTHROPIC_API_KEY", "an API key goes to its account")
  check(ClaudeSetup.account(forKey: "sk-ant-" + "api03-" + "short") == nil, "a short key is refused")
  check(ClaudeSetup.account(forKey: "sk-ant-" + "api03-" + String(repeating: "a", count: 30) + "\"") == nil, "a quote is refused")
  check(ClaudeSetup.account(forKey: "sk-ant-" + "api03-" + String(repeating: "a", count: 30) + " x") == nil, "a space is refused")
  check(ClaudeSetup.account(forKey: "sk-ant-" + "api03-" + String(repeating: "a", count: 30) + "\n") == nil, "a trailing line break is refused")
  check(ClaudeSetup.account(forKey: "lin_api_" + String(repeating: "a", count: 30)) == nil, "another service's key is refused")

  let found = #"{"found":true,"path":"\#(UD)/me/.local/bin/claude","version":"2.1.341","source":"path","auth":"x","loggedIn":true,"method":"claude.ai","how":"your Claude account","logins":0,"next":null,"fix":null}"#
  let on = ClaudeSetup.fromEngine(found)
  check(on?["ok"] as? Bool == true && on?["how"] as? String == "your Claude account" && on?["path"] as? String == "\(UD)/me/.local/bin/claude", "the engine's signed-in answer is read")
  let noHow = ClaudeSetup.fromEngine(#"{"found":true,"path":"/p","loggedIn":true,"method":"api_key","how":null}"#)
  eq(noHow?["how"] as? String, "an API key", "a missing how is made from the method")
  let none = ClaudeSetup.fromEngine(#"{"found":false,"path":null,"loggedIn":false,"next":"install","fix":"Install Claude Code."}"#)
  check(none?["missing"] as? Bool == true && none?["fix"] as? String == "Install Claude Code.", "not found is missing, with its fix")
  let old = ClaudeSetup.fromEngine(#"{"found":true,"path":"/p","loggedIn":false,"next":"update"}"#)
  check(old?["old"] as? Bool == true && old?["ok"] as? Bool == false, "next update is old")
  let out = ClaudeSetup.fromEngine(#"{"found":true,"path":"/p","loggedIn":false,"next":"login"}"#)
  check(out?["ok"] as? Bool == false && out?["old"] == nil && out?["missing"] == nil, "next login is signed out")
  check(ClaudeSetup.fromEngine("error: unknown command 'claude'") == nil, "text that is no JSON falls back")
  check(ClaudeSetup.fromEngine(#"{"error":"nope"}"#) == nil, "JSON of something else falls back")
  check(ClaudeSetup.fromEngine("noise\n" + found + "\n")?["ok"] as? Bool == true, "noise around the JSON is skipped")

  let mail = ["x", "y.z"].joined(separator: "@") // built at run time, so the leak scan finds no address in the source
  let a = ClaudeSetup.fromStatus(#"{"loggedIn":true,"authMethod":"claude.ai","email":""#  + mail + #""}"#)
  check(a["ok"] as? Bool == true && a["how"] as? String == "your Claude account", "the status names the account")
  check(a["email"] == nil, "the email is never passed on")
  eq(ClaudeSetup.fromStatus(#"{"loggedIn":true,"authMethod":"oauth_token"}"#)["how"] as? String, "a Claude token", "a token is named")
  eq(ClaudeSetup.fromStatus(#"{"loggedIn":true,"authMethod":"third_party"}"#)["how"] as? String, "your cloud account", "a cloud login is named")
  check(ClaudeSetup.fromStatus(#"{"loggedIn":false,"authMethod":"none"}"#)["ok"] as? Bool == false, "logged out is not ok")
  check(ClaudeSetup.fromStatus("error: unknown command 'auth'")["old"] as? Bool == true, "a CLI with no auth command is old")
  check(ClaudeSetup.fromStatus("Not logged in")["ok"] as? Bool == false, "plain text can say not logged in")
}

// ---- Claude Code: the live check, the candidate to use, the alarm that holds a run ----
do {
  let ok = ClaudeSetup.live(#"{"found":true,"loggedIn":true,"works":true}"#)
  check(ok?.works == true && ok?.error == nil, "works true is a pass")
  let bad = ClaudeSetup.live(#"{"found":true,"loggedIn":true,"works":false,"error":"Invalid API key"}"#)
  check(bad?.works == false && bad?.error == "Invalid API key", "works false carries the first error line")
  check(ClaudeSetup.live(#"{"found":true,"loggedIn":true}"#)?.works == nil, "an engine with no works counts as a pass")
  check(ClaudeSetup.live(#"{"found":true,"works":null}"#)?.works == nil, "works null counts as a pass")
  check(ClaudeSetup.live("error: unknown option '--check'") == nil, "text that is no JSON is no answer")
  eq(ClaudeSetup.didNotAnswer("Invalid API key"), "Claude did not answer: Invalid API key", "the error is shown")
  eq(ClaudeSetup.didNotAnswer(nil), "Claude did not answer.", "no error line, still plain")

  eq(ClaudeSetup.pick(["/a", "/b", "/c"], runs: { $0 != "/a" }, hasAuth: { $0 == "/c" }), "/c", "a candidate with auth wins")
  eq(ClaudeSetup.pick(["/a", "/b", "/c"], runs: { $0 != "/a" }, hasAuth: { _ in false }), "/b", "else the first that runs")
  check(ClaudeSetup.pick(["/a"], runs: { _ in false }, hasAuth: { _ in true }) == nil, "a broken one is skipped, and none is none")
  eq(ClaudeSetup.pick(["/a", "/b"], runs: { _ in true }, hasAuth: { $0 == "/b" }), "/b", "an older first one gives way to one with auth")

  eq(Parse.alarms(["one", ["text": "two"], ["message": "three"], 5, ""] as [Any]), ["one", "two", "three"], "alarms are read from text and objects")
  check(Parse.alarms(nil).isEmpty, "no alarms is none")
  let held = "Claude is not signed in. A run is held until you sign in."
  var snap = Snapshot(up: true); snap.alarms = ["Disk is nearly full", held]
  eq(Board(snap).claudeAlarm, held, "the Claude alarm is found among others")
  snap.alarms = ["Disk is nearly full"]
  check(Board(snap).claudeAlarm == nil, "another alarm is not the Claude one")
  var down = Snapshot(up: false); down.alarms = [held]
  check(Board(down).claudeAlarm == nil, "an engine that does not answer shows no alarm")

  // Try again: only an alarm marked `retry: true` with a key offers it.
  let wire = [["key": "engine:refused:a/b", "text": "A call was refused", "retry": true], ["key": "engine:disk", "text": "Disk is nearly full"],
              ["text": "No key", "retry": true], ["key": "engine:no", "text": "Off", "retry": false], "plain"] as [Any]
  eq(Parse.retryable(wire), [RetryAlarm(key: "engine:refused:a/b", text: "A call was refused")], "only an alarm with retry true and a key offers Try again")
  check(Parse.retryable(["one", ["text": "two"]] as [Any]).isEmpty, "an engine that sends no retry field shows no button")
  check(Parse.retryable(nil).isEmpty, "no alarms, no button")
  var rs = Snapshot(up: true); rs.retryable = Parse.retryable(wire)
  eq(Board(rs).retryable.count, 1, "the board carries the retry alarms")
  var rdown = rs; rdown.up = false
  check(Board(rdown).retryable.isEmpty, "an engine that does not answer offers none")
  eq(Route.retry("engine:refused:a/b"), "api/alarms/engine%3Arefused%3Aa%2Fb/retry", "the key is URL-encoded in the route")
  var gate = RetryGate()
  check(gate.begin("k"), "the first press starts a call")
  check(!gate.begin("k"), "a second press while the call is out starts none")
  check(gate.begin("other"), "another alarm is its own call")
  gate.finish("k", error: "No permission on the repository")
  eq(gate.errors["k"], "No permission on the repository", "a failed post keeps the engine's error on that alarm")
  check(!gate.inFlight.contains("k"), "the button works again after the call")
  check(gate.begin("k") && gate.errors["k"] == nil, "a new press clears the old error")
  gate.finish("k", error: "x"); gate.keep(only: ["other"])
  check(gate.errors.isEmpty, "an alarm the engine cleared keeps no error")
}

// ---- Claude Code: every answer the engine can give leads to exactly one way forward ----
do {
  var n = 0
  for found in ["true", "false"] { for auth in ["\"ok\"", "\"none\"", "null"] { for logged in ["true", "false"] {
    for method in ["\"claude.ai\"", "\"console\"", "\"api_key\"", "\"oauth_token\"", "\"third_party\"", "\"cswap\"", "\"none\"", "null"] {
      for next in ["\"install\"", "\"update\"", "\"login\"", "null"] { for works in ["true", "false", "null"] { for err in ["\"boom\"", "null"] {
        let json = "{\"found\":\(found),\"path\":\"/p\",\"auth\":\(auth),\"loggedIn\":\(logged),\"method\":\(method),\"how\":null,\"next\":\(next),\"works\":\(works),\"error\":\(err)}"
        n += 1
        guard let r = ClaudeSetup.fromEngine(json) else { check(false, "an answer is read: \(json)"); continue }
        let ok = r["ok"] as? Bool == true, missing = r["missing"] as? Bool == true, old = r["old"] as? Bool == true
        check([ok, missing, old].filter { $0 }.count <= 1, "at most one of ok, missing, old: \(json)")
        if found == "false" { check(missing && !ok, "not found is missing: \(json)") }
        if found == "true" && logged == "true" && next != "\"install\"" { check(ok, "found and signed in is ok: \(json)") }
        if found == "true" && logged == "false" && next == "\"update\"" { check(old, "an update is asked for: \(json)") }
        if !ok && !missing && !old { check(r["ok"] as? Bool == false, "signed out says so: \(json)") } // the page offers sign in and paste
        // the live check is read apart: it never turns a read into nothing
        let live = ClaudeSetup.live(json)
        check(live != nil && (live?.works == (works == "true" ? true : works == "false" ? false : nil)), "works is read: \(json)")
      } } } } } } }
  check(n == 2 * 3 * 2 * 8 * 4 * 3 * 2, "every combination was tried")
}

// ---- Claude Code: the live check's outcomes, the shell's settings, the sign-in's address ----
do {
  func o(_ out: String, code: Int32 = 0, timedOut: Bool = false) -> ClaudeSetup.Live { ClaudeSetup.outcome(code: code, out: out, timedOut: timedOut) }
  eq(o(#"{"found":true,"works":true}"#), .answered, "works true is an answer")
  eq(o(#"{"found":true,"works":false,"kind":"credit","error":"Low balance","fix":"Add credit."}"#), .failed(kind: "credit", error: "Low balance", fix: "Add credit."), "works false keeps its kind, error and fix")
  eq(o(#"{"found":true,"works":false,"kind":"limit","error":"Rate limit"}"#), .limit("Rate limit"), "a limit is signed in")
  eq(o(#"{"found":true,"works":false,"error":"Your credit balance is too low"}"#), .failed(kind: "credit", error: "Your credit balance is too low", fix: nil), "a missing kind is read from the words")
  eq(o(#"{"found":true,"works":false,"kind":"bogus","error":"Invalid API key"}"#), .failed(kind: "auth", error: "Invalid API key", fix: nil), "an unknown kind is read from the words")
  eq(o(#"{"found":true,"loggedIn":true}"#), .noCheck, "plain JSON with no works is an engine with no --check")
  eq(o(#"{"found":true,"works":null}"#), .unknown, "works null is not known, and not a pass to remember")
  eq(o("error: unknown option '--check'", code: 1), .noCheck, "text from an engine without the flag")
  eq(o("", code: 143), .timedOut, "nothing printed is not a pass")
  eq(o("   \n", code: 15), .timedOut, "blank output is not a pass")
  eq(o(#"{"found":true,"works":true}"#, code: 143, timedOut: true), .timedOut, "an end by the timer is not a pass, whatever it printed")
  eq(o("zsh:1: command not found: outcome-factory", code: 127), .noEngine, "no engine says so")
  eq(o("something broke", code: 1), .unclear, "other text is unclear")
  eq(ClaudeSetup.kind(fromWords: "Rate limit reached"), "limit", "a limit is read")
  eq(ClaudeSetup.kind(fromWords: "model: claude-x not found"), "model", "a model problem is read")
  eq(ClaudeSetup.kind(fromWords: "OAuth token has expired"), "auth", "an expired token is a sign-in problem")
  eq(ClaudeSetup.kind(fromWords: "socket hang up"), "other", "else other")
  eq(ClaudeSetup.kind(fromWords: nil), "other", "no words is other")
  let f = ClaudeSetup.failure(kind: "model", error: "model gone", fix: "Pick another.")
  check(f["error"] as? String == "Claude did not answer: model gone" && f["kind"] as? String == "model" && f["fix"] as? String == "Pick another." && f["ok"] as? Bool == false, "a failure carries error, kind and fix")
  eq(ClaudeSetup.installDocs, "https://docs.claude.com/en/docs/claude-code/setup", "the install instructions")

  let env = "zsh noise\(ClaudeSetup.envStart)HOME=\(UD)/me\0CLAUDE_CONFIG_DIR=\(UD)/me/.cc\0HTTPS_proxy=x\0https_proxy=http://p:8\0NODE_EXTRA_CA_CERTS=/ca.pem\0AWS_REGION=us-east-1\0ANTHROPIC_API_KEY=secret\0CLAUDE_CODE_OAUTH_TOKEN=secret\0ANTHROPIC_BASE_URL=https://gw\0AWS_PROFILE=\0\(ClaudeSetup.envEnd)bye"
  let got = ClaudeSetup.parseEnv(env)
  eq(got["CLAUDE_CONFIG_DIR"], "\(UD)/me/.cc", "the settings folder passes")
  eq(got["https_proxy"], "http://p:8", "a lower-case proxy passes")
  eq(got["NODE_EXTRA_CA_CERTS"], "/ca.pem", "the certificate passes")
  eq(got["AWS_REGION"], "us-east-1", "a cloud setting passes")
  eq(got["ANTHROPIC_BASE_URL"], "https://gw", "a gateway passes")
  check(got["ANTHROPIC_API_KEY"] == nil && got["CLAUDE_CODE_OAUTH_TOKEN"] == nil, "a key or token never passes")
  check(got["HOME"] == nil && got["HTTPS_proxy"] == nil, "only the named settings pass")
  check(got["AWS_PROFILE"] == nil, "an empty value is left out")
  check(ClaudeSetup.parseEnv("no markers").isEmpty && ClaudeSetup.parseEnv(ClaudeSetup.envStart + "A=1").isEmpty, "output without both markers is nothing")
  check(!ClaudeSetup.envNames.contains { $0.uppercased().contains("KEY") || $0.uppercased().contains("TOKEN") }, "no name in the list is a key or token")
  for n in ["CLAUDE_CONFIG_DIR", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "ANTHROPIC_BASE_URL", "AWS_PROFILE", "AWS_REGION", "CLOUD_ML_REGION", "ANTHROPIC_VERTEX_PROJECT_ID"] {
    check(ClaudeSetup.envNames.contains(n), "\(n) is passed")
  }

  eq(ClaudeSetup.firstURL("Opening browser...\nIf it does not open, visit: https://claude.ai/oauth/authorize?code=1&x=2 \nWaiting"), "https://claude.ai/oauth/authorize?code=1&x=2", "the sign-in address")
  eq(ClaudeSetup.firstURL("go to https://claude.ai/a."), "https://claude.ai/a", "a full stop is not part of it")
  check(ClaudeSetup.firstURL("http://insecure.example") == nil && ClaudeSetup.firstURL("no link") == nil, "only an https address")
  eq(ClaudeSetup.loginEnded(lastLine: ""), "Sign-in ended before it finished.", "an end with nothing said")
  eq(ClaudeSetup.loginEnded(lastLine: "error: unknown command 'auth'"), "Sign-in ended before it finished. error: unknown command 'auth'", "an end keeps its last line")
}

// ---- Telemetry: the bundled allowlist, the consent file, the last sent batch ----
do {
  func ok(_ name: String, _ props: [String: Any] = [:]) -> Bool { Telemetry.event(name, props, installId: ID, appVersion: "0.3.0", osVersion: "15.1") != nil }
  // An event or a field that is not on the list refuses the whole event.
  check(!ok("made_up"), "an event not on the list is never sent")
  check(!ok("onboarding_finished", ["outcome": "own", "title": "x"]), "a field not on the list refuses the event")
  check(!ok("onboarding_finished", ["outcome": "ci"]), "a word not in its values refuses the event")
  check(!ok("daily_usage", ["setup": ["chip": "apple", "hostname": "mac"]]), "a field inside a group not on the list refuses the event")
  check(!ok("daily_usage", ["tickets": ["by_stage": ["secret": 1]]]), "a count key not on the list refuses the event")
  check(!ok("daily_usage", ["questions_open": -1]), "a negative number is refused")
  check(!ok("daily_usage", ["paused": 1]), "a number is not a yes or no")
  check(!ok("daily_usage", ["questions_open": true]), "a yes or no is not a number")
  for bad in ["Fix the login page", "\(UD)/someone/notes.txt", "someone" + "@" + "example.com", "~/x", "C:\\a"] {
    check(!ok("problem_reported", ["kind": bad]), "a path, an email or a title is refused: \(bad)")
  }
  check(Telemetry.event("app_opened", installId: "id-1", appVersion: "0.3.0", osVersion: "15.1") == nil, "an install id that is not random is refused")
  check(Telemetry.event("app_opened", installId: ID, appVersion: "/opt/of 1", osVersion: "15.1") == nil, "a version that is a path is refused")
  check(Telemetry.event("app_opened", installId: ID, appVersion: "0.3.0", osVersion: "15.1", list: nil) == nil, "no allowlist, nothing is sent")

  // The Settings page's list: the engine's copy first, the app's events and shown words added where it lacks them.
  let engineCopy = try! JSONSerialization.data(withJSONObject: ["common": [:], "events": ["a": ["kind": "usage"]]])
  let appCopy = try! JSONSerialization.data(withJSONObject: ["common": [:], "events": ["a": ["kind": "error"], "b": ["kind": "usage"]], "shown": ["never": "n"]])
  let pl = Telemetry.pageList([engineCopy, appCopy])
  eq(((pl?["events"] as? [String: Any])?["a"] as? [String: Any])?["kind"] as? String, "usage", "the engine's copy wins an event both list")
  check((pl?["events"] as? [String: Any])?["b"] != nil, "an event only the app's copy lists is added")
  eq((pl?["shown"] as? [String: Any])?["never"] as? String, "n", "the shown words come from the copy that has them")
  check(Telemetry.pageList([nil, Data("x".utf8)]) == nil, "no readable list, no page list")
  check(((Telemetry.pageList([FileManager.default.contents(atPath: "telemetry-allowlist.json")])?["shown"] as? [String: Any])?["kinds"] as? [Any])?.count == 3, "the app's own copy has the three kinds")

  // Every event the app sends, with the fields it sends, is on the list.
  let full = Snapshot(up: true, tickets: [T("O", "done"), T("A", "running", parent: "O"), T("B", "waiting"), T("C", "ready"), T("D", "stopped"), T("E", "new")],
                      runs: [Run(id: "r1", state: "done", started: ms - 1000, ended: ms), Run(id: "r2", state: "failed", started: ms - 3000, ended: ms)],
                      slotsUsed: 1, slotsTotal: 2, avgClaimToDoneMs: 1234)
  var fullT = full
  fullT.pullRequests = ["opened": 3, "merged": 2, "open": 1]
  fullT.totals = ["tickets": ["filed": 3, "done": 1, "stopped": 0], "outcomes": ["filed": 1, "completed": 1], "workstreams": 2, "alarms": 0]
  var daily = Metrics.payload(fullT, installId: ID, appVersion: "0.3.0", osVersion: "15.1", now: now, installAgeDays: 4,
                              setup: Metrics.setup(Data(#"{"adapters":{"tracker":{"kind":"linear"},"repos":{"a/b":{}}}}"#.utf8), memoryBytes: 8 * 1_073_741_824))
  for k in ["install_id", "app_version", "os_version"] { daily[k] = nil }
  eq(L.problem("daily_usage", L.trim("daily_usage", daily).merging(["app_version": "0.3.0", "os_version": "15.1", "is_test": false, "$ip": NSNull(), "$lib": "outcome-factory-mac", "$geoip_disable": true, "$process_person_profile": false]) { a, _ in a }), nil, "the usage summary is on the list")
  eq(Set(L.trim("daily_usage", daily).keys), Set(daily.keys), "the usage summary loses no field to the list")
  // The engine's lifetime counts of 0 and 1, read from its JSON, leave as numbers: an older app sent them as false and true.
  var fromJson = full
  fromJson.totals = ((try? JSONSerialization.jsonObject(with: Data(#"{"totals":{"alarms":0,"workstreams":1,"errors":{"transient":1,"conflict":2},"graph":{"depth":1,"blocker_chain":0}}}"#.utf8))) as? [String: Any])?["totals"] as? NSDictionary
  var dj = Metrics.payload(fromJson, installId: ID, appVersion: "0.3.0", osVersion: "15.1", now: now)
  for k in ["install_id", "app_version", "os_version"] { dj[k] = nil }
  let sent = Telemetry.event("daily_usage", L.trim("daily_usage", dj), installId: ID, appVersion: "0.3.0", osVersion: "15.1", list: L)
  let sentText = String(decoding: Telemetry.body([sent].compactMap { $0 }, key: "phc_x"), as: UTF8.self)
  check(sentText.contains(#""totals":{"alarms":0,"errors":{"conflict":2,"transient":1},"graph":{"blocker_chain":0,"depth":1},"workstreams":1}"#),
        "counts of 0 and 1 leave as numbers, not as true or false (sent: \(sentText.count) bytes)")
  var before = full; before.tickets[0].stage = "running"
  for m in Metrics.milestones(old: before, new: full, already: [], installAgeDays: 3) { check(ok(m.name, m.props), "\(m.name) is on the list") }
  for (name, props) in [("app_opened", [:]), ("engine_paused", [:]), ("engine_resumed", [:]), ("update_installed", [:]),
                        ("notification_opened", ["page": "question"]), ("problem_reported", ["kind": "none"]), ("tool_ready", ["tool": "github"]),
                        ("onboarding_step", ["step": "connect"]), ("onboarding_finished", ["outcome": "none"])] as [(String, [String: Any])] {
    check(ok(name, props), "\(name) is on the list")
  }
  // Every event name the app's code tracks is on the list (Swift `track(...)` lines and the setup guide's `event: '...'`).
  var named = Set<String>()
  let files = ((try? FileManager.default.contentsOfDirectory(atPath: ".")) ?? []).filter { $0.hasSuffix(".swift") }
    + ((try? FileManager.default.contentsOfDirectory(atPath: "onboarding")) ?? []).filter { $0.hasSuffix(".js") }.map { "onboarding/" + $0 }
  for f in files {
    let text = (try? String(contentsOfFile: f, encoding: .utf8)) ?? ""
    for line in text.split(separator: "\n") where line.contains("track(") || line.contains("'track'") {
      let pattern = f.hasSuffix(".js") ? #"event: '([a-z_]+)'"# : #""([a-z]+(?:_[a-z0-9]+)+)""#
      let re = try! NSRegularExpression(pattern: pattern)
      let l = String(line)
      for m in re.matches(in: l, range: NSRange(l.startIndex..., in: l)) { named.insert((l as NSString).substring(with: m.range(at: 1))) }
    }
  }
  check(named.count >= 7, "the scan finds the tracked events (found \(named.sorted()))")
  for n in named.sorted() { check(L.events[n] != nil, "the app tracks \(n), which is not on the telemetry allowlist") }

  // One consent file: the app writes it, and the install id in it is the one both the app and the engine send with.
  let home = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("of-consent-\(UUID().uuidString)")
  let file = Consent.file(home: home)
  eq(Consent.home(["OF_HOME": home.path]), home, "the engine's home follows OF_HOME, as the engine's does")
  eq(Consent.logs(["OF_HOME": home.path]), home.appendingPathComponent("logs"), "a test copy in its own home keeps its logs there")
  check(Consent.logs([:]).path.hasSuffix("Library/Logs/Outcome Factory"), "the real app logs to ~/Library/Logs/Outcome Factory")
  check(Consent.read(file) == nil, "no file: no consent")
  check(Telemetry.target(consent: Consent.read(file), key: "phc_x", host: "") == nil, "before consent nothing is sent")
  let first = Consent.write(usage: false, to: file) { ID }
  eq(first, Consent(usage: false, installId: ID), "the first write keeps the id it is given")
  check(Telemetry.target(consent: Consent.read(file), key: "phc_x", host: "") == nil, "consent off: nothing is sent")
  Consent.write(usage: true, to: file) { "00000000-0000-4000-8000-000000000000" }
  eq(Consent.read(file), Consent(usage: true, installId: ID), "turning sharing on keeps the one install id")
  check(Telemetry.target(consent: Consent.read(file), key: "phc_x", host: "") != nil, "after consent the app sends")
  let onDisk = (try? JSONSerialization.jsonObject(with: Data(contentsOf: file))) as? [String: Any] ?? [:]
  eq(onDisk["install_id"] as? String, ID, "the file holds install_id, the name the engine reads")
  eq(onDisk["usage"] as? Bool, true, "the file holds usage, the name the engine reads")
  let sentEvent = Telemetry.event("app_opened", installId: Consent.read(file)!.installId, appVersion: "0.3.0", osVersion: "15.1")
  eq(sentEvent?["distinct_id"] as? String, onDisk["install_id"] as? String, "the app sends with the id in the file the engine reads")

  // The last batch PostHog accepted is saved exactly as it was posted, and reads back the same.
  let body = Telemetry.body([sentEvent!, Telemetry.event("engine_paused", installId: ID, appVersion: "0.3.0", osVersion: "15.1")!], key: "phc_x")
  let last = LastSent.file(home: home)
  check(LastSent.read(last) == nil, "nothing sent yet, no saved batch")
  LastSent.save(body, to: last)
  eq(LastSent.read(last), body, "the saved batch is byte for byte the posted body")
  let back = (try? JSONSerialization.jsonObject(with: LastSent.read(last) ?? Data())) as? [String: Any]
  eq((back?["batch"] as? [[String: Any]])?.compactMap { $0["event"] as? String }, ["app_opened", "engine_paused"], "the saved batch reads back its events")
  check(((back?["batch"] as? [[String: Any]])?.first?["properties"] as? [String: Any])?["$ip"] is NSNull, "a stored event holds no IP address")
  try? FileManager.default.removeItem(at: home)
}

// ---- Faults: every app fault kind, checked against the allowlist; one report per kind and place per launch; none with sharing off ----
do {
  let limits = FaultLimits([Data(#"{"slow":{"seconds":120},"app_onboarding":{"minutes":20}}"#.utf8), FileManager.default.contents(atPath: "fault-thresholds.json")])
  eq(limits.value("onboarding", "minutes", 0), 20, "the engine's copy of the thresholds wins")
  eq(limits.value("slow", "seconds", 0), 5, "the app's slow is app_slow, not the engine's slow")
  eq(limits.value("crash", "count", 0), 1, "a kind only the app's copy has comes from it")
  for k in Faults.kinds { check(limits.kinds["app_" + k] != nil, "the thresholds file has app_\(k)") }

  var sharing = true
  var sent: [[String: Any]] = []
  let f = Faults(limits: limits, sharing: { sharing },
                 make: { Telemetry.event($0, $1, installId: ID, appVersion: "0.3.0", osVersion: "15.1") }, send: { sent.append($0) })
  eq(f.stuckAfter, 20 * 60, "a setup step is stuck after the onboarding minutes")
  eq(f.slowAfter, 5, "the main thread is slow after app_slow seconds")
  let here = CodePlace.swift("main/main.swift", 129, "exited(_:)", type: "Engine")
  eq(here, CodePlace(file: "mac/main.swift", line: 129, function: "Engine.exited"), "a Swift place is the file under mac/, the line and Type.function")
  let fires: [(String, CodePlace?, [String: Any])] = [
    ("crash", CodePlace(file: "mac/faults.swift", line: 157, function: "AppFaults.printLastCrash"), [:]),
    ("engine_crash", here, ["exit_code": 1]),
    ("uncaught", CodePlace.page(url: "of-app://app/views/home.js", line: 12, function: "homeHtml"), [:]),
    ("shown", CodePlace.swift("main/main.swift", 405, "showDown()", type: "AppDelegate"), ["problem": "port"]),
    ("onboarding", CodePlace.swift("main/onboarding.swift", 70, "stepOpened(_:)", type: "Onboarding"), ["step": "connect"]),
    ("slow", nil, [:]),
    ("update", CodePlace.swift("main/update.swift", 205, "autoFailed(_:)", type: "Updater"), [:]),
  ]
  eq(Set(fires.map { $0.0 }), Set(Faults.kinds), "the test fires every app fault kind")
  for (kind, place, extra) in fires {
    let e = f.report(kind, place, extra)
    let p = e?["properties"] as? [String: Any] ?? [:]
    check(e != nil, "\(kind) is sent")
    eq(p["kind"] as? String, kind, "\(kind) says its kind")
    eq(L.problem("app_fault", p), nil, "\(kind) is on the allowlist")
    if let place { eq(p["file"] as? String, place.file, "\(kind) has its file"); eq(p["line"] as? Int, place.line, "\(kind) has its line") }
  }
  eq(sent.count, fires.count, "one report for each kind")
  for (kind, place, extra) in fires { check(f.report(kind, place, extra) == nil, "\(kind) is sent once in a launch") }
  eq(sent.count, fires.count, "a second fault at the same place sends nothing")
  check(f.report("crash", CodePlace(file: "mac/core.swift", line: 9)) != nil, "the same kind at another place is a new report")
  check(f.report("engine_crash", here, ["exit_code": 2]) == nil, "another exit code at the same place is the same report")
  check(f.report("made_up", nil) == nil, "a kind outside the list is never sent")
  // A cause class: the code place and the kind, once an hour.
  eq(Faults.faultClass("slow", CodePlace(file: "mac/main.swift", line: 4, function: "run")), "mac/main.swift:slow", "a class is place and kind")
  eq(Faults.faultClass("slow", CodePlace(file: "mac/main.swift", line: 4)), "mac/main.swift:slow", "a place with no function is still a place")
  eq(Faults.faultClass("shown", nil), "unplaced:shown", "no place is unplaced")
  var clockNow = Date(timeIntervalSince1970: 1_800_000_000)
  let hourly = Faults(limits: limits, sharing: { true },
                      make: { Telemetry.event($0, $1, installId: ID, appVersion: "0.3.0", osVersion: "15.1") }, send: { _ in })
  hourly.now = { clockNow }
  let hp = CodePlace(file: "mac/page.swift", line: 5, function: "draw")
  let first = hourly.report("slow", hp)
  eq(L.problem("app_fault", (first?["properties"] as? [String: Any]) ?? [:]), nil, "a report is on the allowlist")
  eq((first?["properties"] as? [String: Any])?["file"] as? String, "mac/page.swift", "a report carries its code place")
  clockNow += 3599
  check(hourly.report("slow", hp) == nil, "the same class is not sent again within the hour")
  clockNow += 2
  check(hourly.report("slow", hp) != nil, "the same class is sent again after the hour")
  for bad in ["Cannot read x of ada", "/home/x/a.swift", "../x.swift", "mac/main.swift Fix the login"] {
    check(L.problem("app_fault", ["kind": "slow", "file": bad]) != nil, "the allowlist refuses \(bad) as a code place")
  }
  check(L.problem("app_fault", ["kind": "slow", "message": "x"]) != nil, "a field outside the list is refused")
  check(L.problem("app_fault", ["kind": "slow", "path": "/a/b"]) != nil, "a path field is refused")
  check(L.problem("daily_usage", ["diag_schema": 1]) == nil, "the daily event takes diag_schema")
  // An update failure report carries one fixed reason word and never the failure text.
  do {
    let cases: [(String, UpdateText.FailureReason)] = [
      ("The download failed.", .download), ("The update feed is not readable.", .download),
      ("The download does not match its checksum.", .verify), ("The new app's signature is not valid.", .verify),
      ("Could not open the disk image.", .install), ("Could not replace the app: denied", .install),
      ("The engine update was refused.", .engine), ("Something odd happened", .other),
    ]
    eq(Set(cases.map { $0.1 }), Set(UpdateText.FailureReason.allCases), "each of the 5 reason classes is covered")
    for (text, want) in cases {
      var got: [[String: Any]] = []
      let uf = Faults(limits: limits, sharing: { true },
                      make: { Telemetry.event($0, $1, installId: ID, appVersion: "0.3.0", osVersion: "15.1") }, send: { got.append($0) })
      let up = CodePlace.swift("main/update.swift", 205, "autoFailed(_:)", type: "Updater")
      let e = uf.report("update", up, ["reason": UpdateText.failureReason(text).rawValue])
      let p = e?["properties"] as? [String: Any] ?? [:]
      eq(p["reason"] as? String, want.rawValue, "\(want.rawValue) reaches the report as a fixed word")
      eq(L.problem("app_fault", p), nil, "the \(want.rawValue) report is on the allowlist")
      check(!"\(p)".contains(text), "the failure text never reaches the report")
      check(got.count == 1, "one report is sent for \(want.rawValue)")
    }
    check(L.problem("app_fault", ["kind": "update", "reason": "The download failed."]) != nil, "the allowlist refuses a failure text as a reason")
  }
  check(f.report("shown", nil, ["problem": "Fix the login page"]) == nil, "a field that is a title refuses the report")

  sharing = false
  let before = sent.count
  for (kind, _, extra) in fires { check(f.report(kind, CodePlace(file: "mac/page.swift", line: 1), extra) == nil, "\(kind) is not sent with sharing off") }
  eq(sent.count, before, "nothing is sent with usage sharing off")
  sharing = true
  check(f.report("crash", CodePlace(file: "mac/page.swift", line: 1)) != nil, "a fault met with sharing off is sent once sharing is on")

  // A count above 1: reported at the count-th time in one launch.
  let twice = Faults(limits: FaultLimits([Data(#"{"app_engine_crash":{"count":2}}"#.utf8)]), sharing: { true },
                     make: { Telemetry.event($0, $1, installId: ID, appVersion: "0.3.0", osVersion: "15.1") }, send: { _ in })
  check(twice.report("engine_crash", here) == nil, "the first of two is not reported yet")
  check(twice.report("engine_crash", here) != nil, "the second is")

  // Code places: only our own files and plain names.
  eq(CodePlace.page(url: "of-guide://app/setup.js", line: 3, function: "draw")?.file, "mac/onboarding/setup.js", "the guide's files are mac/onboarding/")
  check(CodePlace.page(url: "https://example.com/a.js", line: 3, function: nil) == nil, "a page that is not ours has no place")
  check(CodePlace.page(url: "of-app://app/../etc/a.js", line: 3, function: nil) == nil, "a path out of the source has no place")
  check(CodePlace(file: "\(UD)/someone/mac/main.swift", line: 3) == nil, "an absolute path is no place")
  eq(CodePlace(file: "mac/main.swift", line: 3, function: "closure #1 in x")?.function, nil, "a name that is not plain is left out")
  check(L.problem("app_fault", ["kind": "crash", "file": "/tmp/x.swift", "line": 1]) != nil, "the allowlist refuses a file that is a path")
  check(L.problem("app_fault", ["kind": "uncaught", "cause": "uncaught", "error_name": "typeerror", "origin": "ours"]) == nil, "the allowlist takes a class and an origin")
  check(L.problem("app_fault", ["kind": "uncaught", "error_name": "typeerror", "origin": "ours"]) != nil, "the allowlist refuses a fault with no cause")
  eq(f.report("slow", CodePlace(file: "mac/cause.swift", line: 79))?["properties"].flatMap { ($0 as? [String: Any])?["cause"] as? String }, "slow", "a report carries its kind's cause")
  check(L.problem("app_fault", ["kind": "uncaught", "error_name": "Cannot read x of ada"]) != nil, "the allowlist refuses a message as a class")
  eq(f.report("uncaught", CodePlace(file: "mac/page.swift", line: 77), ["error_name": "rangeerror", "origin": "ours"])?["properties"].flatMap { ($0 as? [String: Any])?["error_name"] as? String }, "rangeerror", "an uncaught report keeps its class")
  eq(f.report("slow", CodePlace(file: "mac/page.swift", line: 78))?["properties"].flatMap { ($0 as? [String: Any])?["origin"] as? String }, "ours", "a report with a place and no error object names its origin")
  check(L.problem("app_fault", ["kind": "crash", "function": "a b"]) != nil, "the allowlist refuses a function that is not a name")
  let page = [(file: "web/views/home.js", text: "import x from 'y';\nexport function homeHtml(a) {\n  const msg = a;\n  return `<div class=\"hmsg\" role=\"alert\">${msg}</div>`;\n}")]
  eq(CodePlace.alert(class: "hmsg", in: page), CodePlace(file: "web/views/home.js", line: 4, function: "homeHtml"), "an alert's place is the line that draws it and its function")
  check(CodePlace.alert(class: "other", in: page) == nil, "an alert drawn nowhere has no place")
  check(CodePlace.alert(class: "<b>", in: page) == nil, "a class that is not a word is not looked for")
  // Alerts the app ships that are not template markup: one built with DOM calls, and one in the vendored chat bundle.
  let dom = [(file: "web/graph/render.js", text: "export function drawGraph(root) {\n  if (e) { const m = document.createElement('div'); m.className = 'gfloat glinkerr'; m.setAttribute('role', 'alert'); box.append(m); }\n}")]
  eq(CodePlace.alert(class: "gfloat glinkerr", in: dom), CodePlace(file: "web/graph/render.js", line: 2, function: "drawGraph"), "an alert built with DOM calls has its place")
  let jsx = [(file: "web/vendor/chat/chat.js", text: "const K0=1;\nl&&(0,Ot.jsxs)(\"div\",{role:\"alert\",className:\"flex border-destructive/40\",children:x})")]
  eq(CodePlace.alert(class: "flex border-destructive/40", in: jsx), CodePlace(file: "web/vendor/chat/chat.js", line: 2), "an alert in the vendored chat has its place, with no minified name")
  // Every alert the shipped pages draw has a place, so none is reported as unknown.
  func shipped(_ dir: String, _ prefix: String) -> [(file: String, text: String)] {
    let fm = FileManager.default
    return (fm.enumerator(atPath: dir)?.compactMap { $0 as? String } ?? []).filter { $0.hasSuffix(".js") }.sorted()
      .compactMap { rel in (try? String(contentsOfFile: dir + "/" + rel, encoding: .utf8)).map { (prefix + "/" + rel, $0) } }
  }
  let web = shipped("../web", "web")
  for cls in ["gfloat glinkerr", "flex items-center gap-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive", "center paused down", "chat-wait"] {
    check(CodePlace.alert(class: cls, in: web) != nil, "the shipped alert \(cls) has a place")
  }

  // The symbol map: a trap after the epilogue is the line before it; the epilogue's own line is its own; not ours is no place.
  let map = SymbolMap(text: """
    # OFSYMBOLS 1
    F mac/faults.swift
    N AppFaults.printLastCrash
    N other
    R 1000 0 155
    R 1010 0 157
    R 1020 -1 0
    R 1028 0 -158
    R 1030 -1 0
    R 2000 -1 0
    S 1000 0
    S 2000 1
    """)!
  eq(map.place(0x1014), CodePlace(file: "mac/faults.swift", line: 157, function: "AppFaults.printLastCrash"), "an address on a line")
  eq(map.place(0x1034)?.line, 157, "a trap after the epilogue is the line before the epilogue")
  eq(map.place(0x1028)?.line, 158, "an address in the epilogue is the epilogue's line")
  check(map.place(0x2004) == nil, "code that is not ours has no place")
  check(map.place(0x10) == nil, "an address before the map has no place")
  eq(map.first([0x2004, 0x1014, 0x1000])?.line, 157, "the innermost address in our code wins")

  let marker = CrashMarker.parse("OFCRASH 1 arm64\n1034\n2004\n")
  eq(marker?.arch, "arm64", "the marker says its arch")
  eq(marker?.addresses, [0x1034, 0x2004], "the marker's addresses")
  check(CrashMarker.parse("OFCRASH 2 arm64\n1") == nil, "a marker of another shape is not read")
  eq(map.first(marker!.addresses)?.function, "AppFaults.printLastCrash", "a marker becomes its code place")
}

// ---- What the person is told: once per launch, about a fault they saw; with sharing off, one tap sends that one ----
do {
  var sharing = true
  var told: [FaultNotice] = [], sent: [[String: Any]] = [], asked: [[String: Any]] = []
  func launch() -> Faults {
    let f = Faults(limits: FaultLimits([FileManager.default.contents(atPath: "fault-thresholds.json")]), sharing: { sharing },
                   make: { Telemetry.event($0, $1, installId: ID, appVersion: "0.3.0", osVersion: "15.1") }, send: { sent.append($0) })
    f.tell = { told.append($0) }
    f.sendAsked = { asked.append($0) }
    return f
  }
  let a = CodePlace(file: "mac/main.swift", line: 354), b = CodePlace(file: "mac/statusitem.swift", line: 117)

  // Once per launch.
  var f = launch()
  f.report("slow", nil); f.report("uncaught", a); f.report("onboarding", a, ["step": "connect"])
  eq(told, [], "a fault the person did not see tells nothing")
  f.report("shown", a)
  eq(told, [.reported(FaultNotice.reported)], "an error on screen tells: we've reported it")
  f.report("shown", b); f.report("engine_crash", a, ["exit_code": 1])
  eq(told.count, 1, "the notice shows at most once per launch")

  // The next launch after a hard crash: the crash the marker held is reported at start, and the notice shows.
  told = []
  f = launch()
  f.report("crash", CodePlace(file: "mac/faults.swift", line: 157))
  eq(told, [.reported(FaultNotice.reported)], "the launch after a hard crash shows the notice")
  f.report("crash", b)
  eq(told.count, 1, "and only once")

  // One text for every fault, and no promise of a fix.
  eq(FaultNotice.reported, "Something went wrong. We've reported it.", "the notice text")
  check(!FaultNotice.reported.lowercased().contains("working on a fix"), "the notice never promises a fix")
  for k in FaultNotice.seen { told = []; launch().report(k, a); eq(told, [.reported(FaultNotice.reported)], "\(k) shows the one text") }

  // Sharing off: ask; one tap sends exactly that one error, a second tap nothing; sharing stays off.
  sharing = false; told = []; sent = []
  f = launch()
  check(f.sendHeld() == nil, "a tap with nothing held sends nothing")
  f.report("shown", a, ["problem": "port"]); f.report("shown", b)
  eq(told, [.ask(FaultNotice.ask)], "sharing off asks to send a report, once")
  eq(FaultNotice.ask, "Send a report so it gets fixed?", "the notice ask")
  let one = f.sendHeld()
  eq(asked.count, 1, "one tap sends one report")
  eq((one?["properties"] as? [String: Any])?["line"] as? Int, 354, "the report is the error the person saw")
  eq((one?["properties"] as? [String: Any])?["problem"] as? String, "port", "with its own fields")
  check(f.sendHeld() == nil, "a second tap sends nothing")
  eq(asked.count, 1, "still one report")
  eq(sent.count, 0, "the shared path sent nothing")
  check(!sharing, "a tap does not turn sharing on")
  check(f.report("shown", b) == nil, "a later error is still not sent with sharing off")
  eq(asked.count, 1, "and is not sent by the tap")
}

// ---- The engine the app starts gets the build's PostHog key and host, so its own fault reports reach PostHog ----
do {
  eq(Telemetry.engineEnv(key: "phc_k", host: "https://eu.i.posthog.com", appVersion: "0.3.1"),
     ["OF_POSTHOG_KEY": "phc_k", "OF_POSTHOG_HOST": "https://eu.i.posthog.com", "OF_APP_VERSION": "0.3.1"], "the key, host and app version")
  eq(Telemetry.engineEnv(key: " ", host: "", appVersion: "0.3.1"), ["OF_APP_VERSION": "0.3.1"], "a build with no key gives the engine none")
}

// ---- After an app update, an adopted engine is restarted only when the settings this app gives it at start changed ----
do {
  let wanted = Telemetry.engineEnv(key: "phc_k", host: "", appVersion: "0.4.0").merging(["OF_ENGINE_HOME": "/e"]) { a, _ in a }
  let old: [String: String] = ["OF_SUPERVISED": "1", "OF_APP_VERSION": "0.3.9", "OF_ENGINE_HOME": "/e", "PATH": "/bin"]
  check(EngineStart.needsRestart(running: old, wanted: wanted), "an engine the old app started with no PostHog key is restarted")
  let same = old.merging(["OF_POSTHOG_KEY": "phc_k", "OF_POSTHOG_HOST": Telemetry.defaultHost]) { _, b in b }
  check(!EngineStart.needsRestart(running: same, wanted: wanted), "the same settings (only the app version differs) keep the engine")
  check(!EngineStart.needsRestart(running: same.merging(["OF_UPDATE_AUTO": "0"]) { _, b in b }, wanted: wanted.merging(["OF_UPDATE_AUTO": "1"]) { _, b in b }),
        "the update switch is set while the engine runs, so it never restarts it")
  check(EngineStart.needsRestart(running: same.merging(["OF_ENGINE_HOME": "/other"]) { _, b in b }, wanted: wanted), "another engine home restarts it")
  check(!EngineStart.needsRestart(running: old.filter { $0.key != "OF_SUPERVISED" }, wanted: wanted), "an engine started outside the app is never restarted")
  check(!EngineStart.needsRestart(running: nil, wanted: wanted), "an engine whose settings cannot be read is kept")
  // The settings of a running process are read from the system: this test process's own.
  let mine = EngineStart.environment(pid: getpid())
  eq(mine?["PATH"], ProcessInfo.processInfo.environment["PATH"], "a process's start settings are read by its pid")
  check(EngineStart.environment(pid: 0) == nil, "no process, no settings")
}

// ---- The + menu's Grab a screen region: the system grab, and the PNG back to the page as an image ----
do {
  eq(Grab.args(to: "/tmp/g.png"), ["-i", "-x", "-o", "-t", "png", "/tmp/g.png"], "the grab is the system's interactive region grab, as a PNG, with no sound")
  let png = Data([0x89, 0x50, 0x4E, 0x47])
  let js = Grab.payload(key: "OSS-1", png: png, at: now)
  check(js.hasPrefix("{") && js.hasSuffix("}"), "the page gets the region as one object: \(js)")
  check(js.contains("\"data\":\"iVBORw==\""), "the PNG goes as base64")
  check(js.contains("\"type\":\"image/png\"") && js.contains("\"key\":\"OSS-1\""), "as an image, for the box that asked")
  check(js.contains("\"name\":\"screen-region-2025-12-06-05-46-40.png\""), "named by the time of the grab: \(js)")
  eq(Grab.payload(key: "OSS-1", png: nil, at: now), "{\"key\":\"OSS-1\"}", "Esc grabs nothing, and the page is told so")
}

// ---- Grab test mode: off unless OF_TEST_GRAB names a ticket and a region ----
do {
  check(Grab.testRegion(nil) == nil && Grab.testRegion("") == nil, "unset or empty: off")
  check(Grab.testRegion("OSS-1,0,0,0,10") == nil && Grab.testRegion("OSS-1,a,0,5,5") == nil && Grab.testRegion("OSS-1,1,2,3") == nil, "a malformed region: off")
  let t = Grab.testRegion("OSS-1, 10,20,300,200")
  check(t?.ticket == "OSS-1" && t?.x == 10 && t?.y == 20 && t?.w == 300 && t?.h == 200, "a ticket and a region are read")
  let js = Grab.testPayload(ticket: "OSS-1", png: Data([0x89, 0x50, 0x4E, 0x47]), at: now)
  check(js.contains("\"ticket\":\"OSS-1\"") && js.contains("\"data\":\"iVBORw==\""), "the real grab's object plus the ticket: \(js)")
}

// ---- Cmd plus, minus and zero: the size of the whole window, in steps, kept between launches ----
do {
  eq(PageZoom.step(1, by: 1), 1.1, "Cmd plus goes one step up from normal")
  eq(PageZoom.step(1, by: -1), 0.9, "Cmd minus goes one step down from normal")
  eq(PageZoom.step(PageZoom.largest, by: 1), PageZoom.largest, "the largest size stays the largest")
  eq(PageZoom.step(PageZoom.smallest, by: -1), PageZoom.smallest, "the smallest size stays the smallest")
  eq(PageZoom.step(1.05, by: 1), 1.1, "a size between steps goes to the next step up")
  eq(PageZoom.step(1.05, by: -1), 1, "and to the next step down")
  eq(PageZoom.saved(nil), 1, "no saved size is normal")
  eq(PageZoom.saved(0), 1, "a zero saved size is normal")
  eq(PageZoom.saved(9), PageZoom.largest, "a saved size too large is the largest")
  eq(PageZoom.saved(0.1), PageZoom.smallest, "a saved size too small is the smallest")
  eq(PageZoom.saved(1.25), 1.25, "a saved size is kept")
  check(PageZoom.smallest >= 0.5 && PageZoom.largest <= 2, "the sizes stay sensible: \(PageZoom.smallest) to \(PageZoom.largest)")
}

// ---- The setup guide plays its film once: after Set up, a later open starts at Connect your tools ----
do {
  eq(GuideStart.step(asked: nil, replay: false, setupReached: false, dryRun: false), nil, "the first open plays the film")
  eq(GuideStart.step(asked: nil, replay: false, setupReached: true, dryRun: false), "connect", "a relaunch after Set up skips the film")
  eq(GuideStart.step(asked: nil, replay: true, setupReached: true, dryRun: false), nil, "Replay the introduction still plays the film")
  eq(GuideStart.step(asked: nil, replay: false, setupReached: true, dryRun: true), nil, "a dry run plays the film")
  eq(GuideStart.step(asked: "connect", replay: false, setupReached: false, dryRun: false), "connect", "an asked step wins")
}

// ---- GitHub Issues as the tickets: the label, the tracker settings, and the token at start ----
do {
  let t = IssuesSetup.tracker("sample-user/habit-app")
  eq(t["kind"] as? String, "github-issues", "the engine's tracker kind")
  eq(t["repo"] as? String, "sample-user/habit-app", "the one repository")
  eq(t["readyLabel"] as? String, "for-of", "the label that admits an issue")
  eq(Set(t.keys), ["kind", "repo", "readyLabel"], "only fields the engine's schema takes")
  let a = IssuesSetup.labelArgs("sample-user/habit-app")
  eq(Array(a.prefix(4)), ["gh", "label", "create", "for-of"], "makes the for-of label")
  check(a.contains("--force") && a[a.firstIndex(of: "--repo")! + 1] == "sample-user/habit-app", "on that repository, again without an error")
  let cfg: [String: Any] = ["adapters": ["tracker": t]]
  eq(IssuesSetup.repo(cfg), "sample-user/habit-app", "the settings read back")
}

// ---- The GitHub Issues list offers a private repository under an organization ----
do {
  let own = "sample-user/habit-app\ttrue\t2026-12-01T10:00:00Z\nsample-user/blog\tfalse\t2026-12-03T10:00:00Z\n"
  let org = "sample-org/payments\ttrue\t2026-12-05T10:00:00Z\nsample-org/site\tfalse\t2026-11-01T10:00:00Z\n"
  let l = IssuesSetup.listing([own, org, "sample-org/payments\ttrue\t2026-12-05T10:00:00Z\n"])
  check(l.priv.contains("sample-org/payments"), "a private organization repository is offered")
  eq(l.priv, ["sample-org/payments", "sample-user/habit-app"], "only the private ones, the last pushed first")
  eq(l.repos, ["sample-org/payments", "sample-user/blog", "sample-user/habit-app", "sample-org/site"], "each one once, the last pushed first")
  eq(Array(IssuesSetup.listArgs("sample-org").prefix(4)), ["gh", "repo", "list", "sample-org"], "an organization's list names it")
  eq(Array(IssuesSetup.listArgs(nil).prefix(4)), ["gh", "repo", "list", "--limit"], "the account's own list names no organization")
  eq(IssuesSetup.orgsArgs.prefix(3).joined(separator: " "), "gh api user/orgs", "the organizations come from gh api user/orgs")
}

// ---- Turn off puts back the tracker GitHub Issues replaced; a Linear team never goes into a GitHub block ----
do {
  let linear: [String: Any] = ["kind": "linear", "team": "SAM", "parentJob": "review"]
  let kept = IssuesSetup.toKeep(["adapters": ["tracker": linear]])
  eq(kept?["kind"] as? String, "linear", "Turn on keeps the Linear block")
  let back = IssuesSetup.restored(kept)
  eq(back["kind"] as? String, "linear", "Turn off restores Linear")
  eq(back["team"] as? String, "SAM", "with its team")
  eq(back["parentJob"] as? String, "review", "and the rest of the block")
  let on: [String: Any] = ["adapters": ["tracker": IssuesSetup.tracker("sample-user/habit-app")]]
  check(IssuesSetup.toKeep(on) == nil, "changing the repository keeps the first block, not the GitHub one")
  eq(IssuesSetup.restored(nil)["kind"] as? String, "local", "nothing kept: the board on this Mac")
  check(IssuesSetup.teamGoesToKept(on), "with GitHub Issues on, a Linear team goes to the kept block")
  check(!IssuesSetup.teamGoesToKept(["adapters": ["tracker": linear]]), "with Linear on, into the tracker block")
}

// ---- Engine log: kept across starts, capped, read from the current start ----
do {
  let dir = FileManager.default.temporaryDirectory.appendingPathComponent("of-enginelog-\(UUID().uuidString)")
  let log = dir.appendingPathComponent("engine.log")
  func start(_ out: String, pid: Int32) -> UInt64 { // one engine start: open, note where the file ends, write the start line and the engine's output
    let h = EngineLog.open(log)!
    let from = EngineLog.size(log)
    try? h.write(contentsOf: Data(EngineLog.startLine(at: now, version: "9.9.9", pid: pid).utf8))
    try? h.write(contentsOf: Data(out.utf8)); try? h.close()
    return from
  }
  _ = start("Error: listen EADDRINUSE: address already in use\n", pid: 11)
  let second = start("api on http://127.0.0.1:7420\n", pid: 12)
  let all = EngineLog.read(log, from: nil)
  check(all.contains("EADDRINUSE"), "after a second start the log still holds the first start's error")
  check(all.contains("process 11") && all.contains("process 12") && all.contains("app 9.9.9"), "each start writes a line with the app version and process id")
  let current = EngineLog.read(log, from: second)
  check(!current.contains("EADDRINUSE"), "a problem line of an earlier start is not read for the current one")
  check(current.contains("api on http"), "the current start's own lines are read")
  check(Health.diagnose(exitCode: nil, log: current, waited: 30, running: true, startError: nil, port: 7420) == nil
        || Health.diagnose(exitCode: nil, log: current, waited: 30, running: true, startError: nil, port: 7420)?.kind != "port",
        "the old port line does not name the current problem")
  check(Health.diagnose(exitCode: nil, log: all, waited: 30, running: true, startError: nil, port: 7420)?.kind == "port", "read whole, the old line would name it (the bug)")
  // Rotation: over the limit moves to .1, the log starts small, no third file.
  check(!EngineLog.rotate(log, limit: 1_000_000), "a small log is not rotated")
  let big = Data(repeating: 65, count: 10_000_001)
  let h = EngineLog.open(log)!; try? h.write(contentsOf: big)
  check(EngineLog.rotate(log), "a log over 10 MB rotates")
  check(EngineLog.size(log) == 0, "engine.log starts empty")
  check(EngineLog.size(URL(fileURLWithPath: log.path + ".1")) > 10_000_000, "engine.log.1 holds the old content")
  try? h.write(contentsOf: Data("after\n".utf8)); try? h.close() // a running engine's open handle keeps writing to the same file
  eq(EngineLog.size(log), 6, "a running engine writes at the start of the emptied file, no hole")
  eq(((try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? []).sorted(), ["engine.log", "engine.log.1"], "no third file")
  check(EngineLog.read(log, from: second).contains("after"), "an offset past the end after rotation reads the whole file")
  check(!EngineLog.rotate(URL(fileURLWithPath: "/nonexistent/engine.log")), "a log that cannot be rotated is not an error")
  try? FileManager.default.removeItem(at: dir)
}


// ---- The menu bar's held tickets: one full read, then each change applied; a gap reads in full again ----------------------
do {
  func row(_ id: String, _ stage: String = "ready") -> [String: Any] { ["id": id, "stage": stage] }
  func ids(_ r: [[String: Any]]?) -> [String] { (r ?? []).compactMap { $0["id"] as? String } }
  check(HeldRows.canHold(api: "0.13.0") && HeldRows.canHold(api: "0.14.1") && HeldRows.canHold(api: "1.0.0"), "an engine of API 0.13.0 or newer sends moved rows")
  check(!HeldRows.canHold(api: "0.12.9") && !HeldRows.canHold(api: nil), "an older engine, or none known, is read in full")
  let h = HeldRows()
  check(h.whole == nil, "nothing is held before the first full read")
  h.apply(row("A-1")); check(h.whole == nil, "a row before the first read holds nothing")
  h.full([row("A-1"), row("A-2")], began: h.begin(), hold: true)
  eq(ids(h.whole), ["A-1", "A-2"], "the first full read is held")
  h.apply(row("A-2", "done")); h.apply(row("A-3"))
  eq(ids(h.whole), ["A-1", "A-2", "A-3"], "a moved row replaces its ticket, a new one is added")
  eq(h.whole?[1]["stage"] as? String, "done", "the moved row shows")
  eq(h.changes, 2, "the changes applied are counted")
  h.apply(["id": 5]); eq(ids(h.whole).count, 3, "a message that is no ticket row changes nothing")
  h.gap(); check(h.whole == nil, "a gap makes the next read take the tickets in full")
  let began = h.begin()
  h.apply(row("A-9")) // a row comes while the read runs
  h.full([row("A-1")], began: began, hold: true)
  check(h.whole == nil, "a read that a row overtook is shown but not held")
  h.full([row("A-1")], began: h.begin(), hold: false)
  check(h.whole == nil, "a read made while the stream is down is not held")
  var p = SSEParser()
  check(p.feed("event: ticket") == nil && p.feed("data: {\"id\":\"A-1\"}") == nil, "an event is built line by line")
  let e = p.feed("")
  eq(e?.event ?? "", "ticket", "the event name"); eq(e?.data ?? "", "{\"id\":\"A-1\"}", "the event data")
  check(p.feed(": keep-alive") == nil && p.feed("") == nil, "a comment line and an empty event give nothing")
  _ = p.feed("data: x"); eq(p.feed("")?.event ?? "", "message", "an event with no name is a message")
}

// ---- Chat probe test mode ----
do {
  let script = FileManager.default.temporaryDirectory.appendingPathComponent("chat-probe-\(UUID().uuidString).js")
  try? "return '[]'".write(to: script, atomically: true, encoding: .utf8)
  check(ChatProbe.load([:]) == nil, "chat probe mode is off by default")
  check(ChatProbe.load(["OF_CHAT_PROBE": script.path]) == nil, "a script with no out file leaves it off")
  check(ChatProbe.load(["OF_CHAT_PROBE": script.path + ".missing", "OF_CHAT_PROBE_OUT": "/tmp/x"]) == nil, "a missing script leaves it off")
  let on = ChatProbe.load(["OF_CHAT_PROBE": script.path, "OF_CHAT_PROBE_OUT": "/tmp/x"])
  eq(on?.out ?? "", "/tmp/x", "the out file is the one named"); check(on?.script.contains("return") == true, "the script is read")
  check(ChatProbe.failure("it threw").contains("\"attempt\":\"fail\""), "a thrown script is a failed case with its reason")
  try? FileManager.default.removeItem(at: script)
}

// ---- Page memory recycle ----
check(PageMemory.due(age: 4000, footprint: nil, keyWindow: false, idle: 0), "an hour-old page nobody has focused is reloaded")
check(!PageMemory.due(age: 4000, footprint: 10 << 20, keyWindow: true, idle: 10), "a small page in use is left")
check(PageMemory.due(age: 600, footprint: 400 << 20, keyWindow: true, idle: 400), "a big page the person left alone is reloaded")
check(!PageMemory.due(age: 600, footprint: 400 << 20, keyWindow: true, idle: 5), "a big page in use is left")
check(PageMemory.due(age: 600, footprint: 700 << 20, keyWindow: true, idle: 5), "a page past the hard ceiling is reloaded in use")
check(!PageMemory.due(age: 60, footprint: 400 << 20, keyWindow: false, idle: 0), "a page just loaded is left")
check(!PageMemory.due(age: 600, footprint: nil, keyWindow: false, idle: 0), "no reading, no reload before the hour")

// ---- Commands ----
// Foundation's own wait for a program missed its end once in a few hundred commands and then never returned (2026-12-30).
do {
  final class Tally: @unchecked Sendable { let lock = NSLock(); var good = 0; func add() { lock.lock(); good += 1; lock.unlock() } }
  let tally = Tally(), group = DispatchGroup()
  for _ in 0..<4 { group.enter(); Task.detached { for _ in 0..<500 { let r = await Command.run("/bin/echo", ["hi"], in: "/", timeout: 20); if r.code == 0 && r.out == "hi\n" { tally.add() } }; group.leave() } }
  check(group.wait(timeout: .now() + 90) == .success, "2,000 short commands all answer"); eq(tally.good, 2000, "each with its output")
  func one(_ args: [String], timeout: Double) -> (r: (code: Int32, out: String, timedOut: Bool)?, took: Double) {
    let sem = DispatchSemaphore(value: 0), t0 = Date(); nonisolated(unsafe) var r: (code: Int32, out: String, timedOut: Bool)?
    Task.detached { r = await Command.run("/bin/sh", args, in: "/", timeout: timeout, grace: 1); sem.signal() }
    _ = sem.wait(timeout: .now() + 12); return (r, Date().timeIntervalSince(t0))
  }
  let left = one(["-c", "sleep 15 & exit 0"], timeout: 1)
  check(left.r?.timedOut == true && left.took < 4, "a program left behind that holds the output open delays no answer past the limit")
  let deaf = one(["-c", "trap '' TERM; while :; do sleep 0.2; done"], timeout: 1)
  check(deaf.r?.timedOut == true && deaf.took < 4, "a command that ignores the end signal is killed")
  eq(one(["-c", "exit 7"], timeout: 5).r?.code ?? -1, 7, "the exit code is the command's own")
}

print("\(passed) passed, \(failed) failed")
exit(failed == 0 ? 0 : 1)
