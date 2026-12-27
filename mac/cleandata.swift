// `--clean-data <folder>`: the app starts as a stranger's first launch. Its data (settings, logs, engine, downloaded page) lives in
// <folder> and its saved settings start empty, so the first setup screen is the one a new person sees. The real data is not read or changed.
// Once the launch has chosen what to show, the app writes <folder>/first-screen.json ({"setupShown": true|false}) and prints the same line.
// With `--quit-after-report` it then quits: exit code 0 when the setup screen shows, 1 when it does not.
import Cocoa

enum CleanData {
  /// The folder after `--clean-data`, or nil when the option is not given (or has no folder).
  static func folder(_ args: [String] = CommandLine.arguments) -> String? {
    guard let i = args.firstIndex(of: "--clean-data"), i + 1 < args.count, !args[i + 1].hasPrefix("--") else { return nil }
    return (args[i + 1] as NSString).expandingTildeInPath
  }
  static let active = folder() != nil
  /// Called first in main.swift: points the home and the app's own home at the folder.
  static func enter() {
    guard let f = folder() else { return }
    try? FileManager.default.createDirectory(atPath: f, withIntermediateDirectories: true)
    setenv("HOME", f, 1); setenv("OF_HOME", f, 1)
  }
  /// Saved settings in a store of their own, emptied at every start.
  static let defaults: UserDefaults? = {
    guard let f = folder() else { return nil }
    let name = "outcome-factory.clean-data.\(abs(f.hashValue))"
    UserDefaults.standard.removePersistentDomain(forName: name)
    return UserDefaults(suiteName: name)
  }()
  static func line(shown: Bool) -> String { "{\"setupShown\": \(shown)}" }
  /// Writes and prints the answer; quits with its code when asked.
  static func report(shown: Bool) {
    guard let f = folder() else { return }
    let text = line(shown: shown)
    try? (text + "\n").write(toFile: (f as NSString).appendingPathComponent("first-screen.json"), atomically: true, encoding: .utf8)
    print(text)
    if CommandLine.arguments.contains("--quit-after-report") { exit(shown ? 0 : 1) }
  }
}
