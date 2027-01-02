// The engine the app carries, and the Node it runs on. The engine is bundled in Resources/engine; Node is the person's own
// (version 22 or newer) or a private copy the app downloads into its Application Support folder. Nothing needs sudo.
import Foundation
import CryptoKit

enum Runtime {
  /// The folder the app keeps its own Node in.
  static var nodeHome: String {
    (NSHomeDirectory() as NSString).appendingPathComponent("Library/Application Support/Outcome Factory/node")
  }
  static var ownNode: String { (nodeHome as NSString).appendingPathComponent("bin/node") }

  /// The shell's Node, once found: a restart of the engine asks no command for it again while the file is there.
  private final class Found: @unchecked Sendable {
    private let lock = NSLock(); private var p: String?
    var path: String? { get { lock.lock(); defer { lock.unlock() }; return p } set { lock.lock(); p = newValue; lock.unlock() } }
  }
  private static let found = Found()

  /// A usable Node: the app's own copy, else the login shell's node when it is version 22 or newer. Nil when there is none.
  static func node() async -> String? {
    if FileManager.default.isExecutableFile(atPath: ownNode) { return ownNode }
    if let f = found.path, FileManager.default.isExecutableFile(atPath: f) { return f }
    let r = await Shell.argv(["node", "-p", "process.version + ' ' + process.execPath"])
    guard r.code == 0 else { return nil }
    let parts = r.out.trimmingCharacters(in: .whitespacesAndNewlines).split(separator: " ", maxSplits: 1).map(String.init)
    guard parts.count == 2, NodeDist.isNewEnough(parts[0]) else { return nil }
    found.path = parts[1]
    return parts[1]
  }

  /// Downloads Node 22 for this Mac into the app's folder. Returns an error message, or nil when it worked.
  static func installNode(progress: @escaping (String) -> Void) async -> String? {
    var u = utsname(); uname(&u)
    let machine = withUnsafeBytes(of: &u.machine) { String(decoding: $0.prefix(while: { $0 != 0 }), as: UTF8.self) }
    let arch = NodeDist.arch(machine)
    let base = URL(string: NodeDist.indexURL)!
    do {
      progress("Looking for the right download…")
      let (sumData, _) = try await URLSession.shared.data(from: base.appendingPathComponent("SHASUMS256.txt"))
      guard let pick = NodeDist.pick(shasums: String(decoding: sumData, as: UTF8.self), arch: arch) else {
        return "No download was found for this Mac."
      }
      progress("Downloading Node…")
      let (tmp, res) = try await URLSession.shared.download(from: base.appendingPathComponent(pick.file))
      defer { try? FileManager.default.removeItem(at: tmp) }
      if let code = (res as? HTTPURLResponse)?.statusCode, code != 200 { return "The download failed (\(code))." }
      progress("Checking the download…")
      let data = try Data(contentsOf: tmp, options: .mappedIfSafe)
      let hash = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
      guard hash == pick.sha256 else { return "The download did not match its checksum, so it was not used." }
      progress("Unpacking…")
      let fm = FileManager.default
      let staging = nodeHome + ".new"
      try? fm.removeItem(atPath: staging)
      try fm.createDirectory(atPath: staging, withIntermediateDirectories: true)
      let t = await Shell.run("/usr/bin/tar", ["-xzf", tmp.path, "-C", staging, "--strip-components", "1"], timeout: 300)
      guard t.code == 0, fm.isExecutableFile(atPath: (staging as NSString).appendingPathComponent("bin/node")) else {
        try? fm.removeItem(atPath: staging)
        return "The download could not be unpacked."
      }
      try? fm.removeItem(atPath: nodeHome)
      try fm.moveItem(atPath: staging, toPath: nodeHome)
      return nil
    } catch {
      return "Node could not be downloaded: \(error.localizedDescription)"
    }
  }

  /// Where the app keeps the engine: <home>/<version> folders, and <home>/current pointing at the one that runs.
  /// The engine is started with OF_ENGINE_HOME set to this folder, so it updates itself in place (it unpacks a newer
  /// version beside the old one, moves `current`, hands its jobs over and exits 75; the app then starts it again).
  static var engineHome: String {
    (NSHomeDirectory() as NSString).appendingPathComponent("Library/Application Support/Outcome Factory/engine")
  }
  static var bundledEngine: String? {
    guard let b = Bundle.main.resourceURL?.appendingPathComponent("engine").path, FileManager.default.fileExists(atPath: b + "/bin/of.mjs") else { return nil }
    return b
  }
  /// The engine that runs: <home>/current, else (before the first install finished) the copy inside the app.
  static var engineDir: String? {
    let cur = engineHome + "/current"
    if FileManager.default.fileExists(atPath: cur + "/bin/of.mjs") { return cur }
    return bundledEngine
  }
  /// The engine's entry file, if there is an engine.
  static var engineEntry: String? { engineDir.map { $0 + "/bin/of.mjs" } }
  /// True once the app's own managed engine is in place.
  static var hasManagedEngine: Bool { FileManager.default.fileExists(atPath: engineHome + "/current/bin/of.mjs") }

  /// The API version the running engine reports at GET /api/version, kept from the last read. The page gate uses it
  /// before the package version on disk, which can differ from the engine that runs.
  static var engineApi: String? {
    get { Settings.d.string(forKey: "engine.api") }
    set { Settings.d.set(newValue, forKey: "engine.api") }
  }
  /// The version the page gate compares against: the running engine's API version, else the package on disk.
  static var gateVersion: String? { engineApi ?? engineVersion }

  /// The engine version, for About and problem reports.
  static var engineVersion: String? {
    guard let d = engineDir else { return nil }
    if let s = try? String(contentsOfFile: d + "/VERSION", encoding: .utf8) { return s.trimmingCharacters(in: .whitespacesAndNewlines) }
    let pkg = (try? Data(contentsOf: URL(fileURLWithPath: d + "/package.json"))).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    return pkg?["version"] as? String
  }

  /// The public key (base64, 32 bytes) a front-end release must be signed with; built in as OFPageKey. Empty refuses every download.
  static var pageKey: String { Bundle.main.object(forInfoDictionaryKey: "OFPageKey") as? String ?? "" }
  /// The engine's GitHub repository (owner/name), built in from OF_ENGINE_REPO or this checkout's remote.
  static var engineRepo: String { Bundle.main.object(forInfoDictionaryKey: "OFEngineRepo") as? String ?? "" }

  /// Puts the engine in place, first thing: the latest release's outcome-factory-<version>.tgz unpacked into
  /// <home>/<version>, then `current` moved to it in one rename. Offline, the copy inside the app is used instead.
  /// Returns an error message, or nil when it worked.
  static func installEngine() async -> String? {
    let fm = FileManager.default
    try? fm.createDirectory(atPath: engineHome, withIntermediateDirectories: true)
    var downloadError: String?
    do {
      guard !engineRepo.isEmpty else { throw URLError(.badURL) }
      var req = URLRequest(url: URL(string: "https://api.github.com/repos/\(engineRepo)/releases/latest")!, timeoutInterval: 20)
      req.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
      let (data, _) = try await URLSession.shared.data(for: req)
      let assets = ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])?["assets"] as? [[String: Any]] ?? []
      if let (v, u) = EngineDist.pick(assets: assets) {
        let (tmp, res) = try await URLSession.shared.download(from: u)
        defer { try? fm.removeItem(at: tmp) }
        if let code = (res as? HTTPURLResponse)?.statusCode, code != 200 { throw URLError(.badServerResponse) }
        let dest = (engineHome as NSString).appendingPathComponent(v), staging = dest + ".new"
        try? fm.removeItem(atPath: staging)
        try fm.createDirectory(atPath: staging, withIntermediateDirectories: true)
        let t = await Shell.run("/usr/bin/tar", ["-xzf", tmp.path, "-C", staging, "--strip-components", "1"], timeout: 120)
        if t.code == 0, fm.fileExists(atPath: staging + "/bin/of.mjs") {
          try? fm.removeItem(atPath: dest)
          try fm.moveItem(atPath: staging, toPath: dest)
          return point(at: v)
        }
        try? fm.removeItem(atPath: staging)
        downloadError = "The engine file could not be unpacked."
      } else { downloadError = "The latest release has no engine file." }
    } catch {
      downloadError = "The engine could not be downloaded: \(error.localizedDescription)"
    }
    // Offline or no release: start from the copy inside the app; the engine updates itself once it can reach GitHub.
    guard let b = bundledEngine else { return downloadError }
    let v = (try? String(contentsOfFile: b + "/VERSION", encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "bundled"
    let dest = (engineHome as NSString).appendingPathComponent(v)
    if !fm.fileExists(atPath: dest + "/bin/of.mjs") {
      try? fm.removeItem(atPath: dest)
      do { try fm.copyItem(atPath: b, toPath: dest) } catch { return downloadError ?? error.localizedDescription }
    }
    return point(at: v)
  }

  /// Moves <home>/current to <home>/<version> in one rename, so a running engine never sees a half-made link.
  private static func point(at v: String) -> String? {
    let fm = FileManager.default
    let link = (engineHome as NSString).appendingPathComponent("current"), tmp = link + ".new"
    try? fm.removeItem(atPath: tmp)
    do {
      try fm.createSymbolicLink(atPath: tmp, withDestinationPath: v)
      guard rename(tmp, link) == 0 else { return "Outcome Factory could not start the new engine." }
      return nil
    } catch { return error.localizedDescription }
  }

  /// True when Settings holds a command the person wrote. Empty, or the old default, means the bundled engine.
  static var hasCustomCommand: Bool {
    let c = Settings.engineCommand.trimmingCharacters(in: .whitespaces)
    return !c.isEmpty && c != "outcome-factory serve"
  }

  /// The bundled engine with a verb and arguments, e.g. `"<node>" "<engine>/bin/of.mjs" serve`. Nil when Node or the engine is missing.
  static func command(_ args: String) async -> String? {
    guard let entry = engineEntry, let node = await node() else { return nil }
    return "\(Shell.quote(node)) \(Shell.quote(entry))" + (args.isEmpty ? "" : " " + args)
  }

  /// The command prefix for init, doctor and install (no verb): the custom command's prefix when Settings has one,
  /// else the bundled engine, else the global `outcome-factory` as a last resort.
  static func cli() async -> String? {
    if hasCustomCommand { return Doctor.cliPrefix(Settings.engineCommand) }
    if let c = await command("") { return c }
    return Doctor.cliPrefix("outcome-factory serve")
  }

  /// The full line that starts the engine's server.
  static func serveCommand() async -> String {
    if hasCustomCommand { return Settings.engineCommand.trimmingCharacters(in: .whitespaces) }
    if let c = await command("serve") { return c }
    return "outcome-factory serve"
  }

  /// Why the engine cannot start without help: "engine" when there is none, "node" when no Node 22.5 is, else nil.
  static func missing() async -> String? {
    if hasCustomCommand { return nil }
    if !hasManagedEngine { return "engine" }
    return await node() == nil ? "node" : nil
  }

  /// Fetches whatever is missing (the engine, then Node), with no question. Returns an error message, or nil.
  static func heal() async -> String? {
    if await missing() == "engine", let e = await installEngine() { return e }
    if await missing() == "node", let e = await installNode(progress: { _ in }) { return "Outcome Factory could not get Node.js ready: \(e)" }
    return nil
  }
}
