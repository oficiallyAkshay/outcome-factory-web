// The menu bar's reader for scripts/window-compare.mjs, compiled with mac/core.swift so the number, the lines and the notices
// come from the app's own code. It reads { now, before, after } on standard input, each a read as the app's monitor makes it
// ({ up, paused, tickets, questions, runs, slotsUsed, slotsTotal, alarms }), and prints { number, ember, stateLine, countsLine,
// questions, notices }: the board of `after`, and the notices of the step from `before` to `after` (every kind turned on).
import Foundation

let input = (try? JSONSerialization.jsonObject(with: FileHandle.standardInput.readDataToEndOfFile())) as? [String: Any] ?? [:]
func snapshot(_ v: Any?) -> Snapshot {
  let j = v as? [String: Any] ?? [:]
  var s = Snapshot(up: j["up"] as? Bool ?? true, paused: j["paused"] as? Bool ?? false)
  s.tickets = Parse.tickets(j["tickets"])
  s.runs = Parse.runs(j["runs"])
  s.questions = (j["questions"] as? [[String: Any]] ?? []).compactMap { q in
    guard let id = q["ticket"] as? String, let t = s.tickets.first(where: { $0.id == id }) else { return nil }
    return Parse.openQuestion(ticket: t, entries: q["entries"])
  }
  s.slotsUsed = Int(Parse.num(j["slotsUsed"]) ?? 0); s.slotsTotal = Int(Parse.num(j["slotsTotal"]) ?? 0)
  s.alarms = Parse.alarms(j["alarms"])
  return s
}
let now = Date(timeIntervalSince1970: (Parse.num(input["now"]) ?? 0) / 1000)
let before = snapshot(input["before"]), after = snapshot(input["after"])
let b = Board(after, now: now)
// The number beside the mark (mac/statusitem.swift show): the questions in ember when any wait, else the running outcomes, else none.
let number = b.questions.count > 0 ? b.questions.count : b.runningOutcomes
let notes = Notes.diff(old: before, new: after, downFor: 0, wasUpOnce: true) { _ in true }
let out: [String: Any] = [
  "number": number, "ember": b.questions.count > 0, "state": b.state.rawValue, "stateLine": b.stateLine, "countsLine": b.countsLine,
  "questions": b.questions.map { "\($0.ticket)#\($0.round)" },
  "notices": notes.map { ["kind": $0.kind.rawValue, "id": $0.id, "title": $0.title, "body": $0.body, "route": $0.route ?? ""] },
]
FileHandle.standardOutput.write(try! JSONSerialization.data(withJSONObject: out, options: [.sortedKeys]))
