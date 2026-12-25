// "Bring your setup": start from a config repository the person already has (their outcome-factory.json, runbooks
// and dotfiles), from a git link or a folder, instead of a fresh one. It runs the engine's own `install --no-service`,
// which clones it, links each dotfile and checks each tool, and points the app at that folder.
import Cocoa

extension Onboarding {
  /// The setup-import ops, or nil for any other op.
  func importOp(_ op: String, _ a: [String: Any]) async -> [String: Any]? {
    switch op {
    case "chooseSetupFolder":
      guard let u = await choose("Choose the folder that holds your Outcome Factory setup (outcome-factory.json).") else { return [:] }
      guard FileManager.default.fileExists(atPath: u.appendingPathComponent("outcome-factory.json").path) else {
        return ["error": "\(u.lastPathComponent) has no outcome-factory.json. Pick the folder of your setup."]
      }
      return ["source": u.path]
    case "importSetup":
      return await importSetup(a["source"] as? String ?? "")
    default:
      return nil
    }
  }

  /// A git link (https or ssh) or a folder on this Mac.
  static func setupSource(_ s: String) -> String? {
    let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
    if t.hasPrefix("https://") || t.hasPrefix("git@") || t.hasPrefix("ssh://") { return t.contains(" ") ? nil : t }
    var dir: ObjCBool = false
    let path = (t as NSString).expandingTildeInPath
    return FileManager.default.fileExists(atPath: path, isDirectory: &dir) && dir.boolValue ? path : nil
  }

  func importSetup(_ raw: String) async -> [String: Any] {
    guard let src = Self.setupSource(raw) else { return ["error": "Paste a git link to your setup, or choose its folder."] }
    let isFolder = src.hasPrefix("/")
    var dir = src
    if !isFolder {
      let base = (NSHomeDirectory() as NSString).appendingPathComponent(".outcome-factory")
      try? FileManager.default.createDirectory(atPath: base, withIntermediateDirectories: true)
      dir = (base as NSString).appendingPathComponent("setup")
      if FileManager.default.fileExists(atPath: dir) {
        let stamp = ISO8601DateFormatter().string(from: Date()).replacingOccurrences(of: ":", with: "-")
        try? FileManager.default.moveItem(atPath: dir, toPath: dir + ".before-" + stamp) // keep, never delete, an older copy
      }
    }
    let cli = await Runtime.cli() ?? Doctor.cliPrefix(Settings.engineCommand)
    let cmd = "\(cli) install \(Shell.quote(src))" + (isFolder ? "" : " --dir \(Shell.quote(dir))") + " --no-service"
    let r = await Shell.line(cmd, in: NSHomeDirectory())
    let up = await MainActor.run { app?.monitor.last?.up ?? false }
    // Our own engine holding the port is not a problem (the same rule as Doctor.parse).
    let lines = SetupImport.parse(r.out).filter { !(up && ($0["name"] as? String) == "port") }
    guard FileManager.default.fileExists(atPath: (dir as NSString).appendingPathComponent("outcome-factory.json")) else {
      return ["error": "The setup did not import. " + Self.lastLine(r.out), "lines": lines]
    }
    Settings.d.set(dir, forKey: "engineFolder")
    await MainActor.run { app?.settingsChanged() }
    return ["ok": true, "folder": dir, "lines": lines]
  }
}
