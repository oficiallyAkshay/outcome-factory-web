// The setup guide: a window that shows mac/onboarding/index.html and runs its checks for it.
// The page asks with webkit.messageHandlers.onb.postMessage({id, op, args}); the answer comes back through window.onbReply.
// It opens on the first start, and again from Settings › Engine › Open the Setup Guide.
import Cocoa
@preconcurrency import Dispatch
import WebKit

final class Onboarding: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
  var window: NSWindow?
  var web: WKWebView?
  weak var app: AppDelegate?
  static let keychainService = "outcome-factory", trackerKeyName = "LINEAR_API_KEY"
  /// The claude found last, and the last line of a sign-in that ended badly (from another thread, so behind a lock).
  static let claudeBox = ClaudeBox()

  /// `replay`: Settings › Replay the introduction. The film only, then the last screen; no setup step, and the
  /// onboarded flag is left as it is. The guide itself shows on first launch until it is finished (the `onboarded` setting).
  /// `step`: "connect" opens straight at Connect your tools, with no film (the menu's Sign in to Claude, and every
  /// open after the person pressed Set up once: `GuideStart`).
  func open(replay: Bool = false, step asked: String? = nil) {
    let step = GuideStart.step(asked: asked, replay: replay, setupReached: Settings.d.bool(forKey: GuideStart.reachedKey), dryRun: Self.dryRun)
    var q = [URLQueryItem]()
    if replay { q.append(URLQueryItem(name: "replay", value: nil)) }
    if let step { q.append(URLQueryItem(name: "step", value: step)) }
    if Self.dryRun, let g = Self.autoGoal { q.append(URLQueryItem(name: "auto", value: g)) } // debug: plays through with this goal, no keys ("" holds on the goal screen)
    var c = URLComponents(string: "of-guide://app/index.html")!; c.queryItems = q.isEmpty ? nil : q
    let url = c.url!
    if let window, window.isVisible {
      if asked != nil, let web { web.load(URLRequest(url: url)) } // asked to go to a step: the page starts again there
      window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true); return
    }
    if let window, let web { web.load(URLRequest(url: url)); window.center(); window.makeKeyAndOrderFront(nil); window.makeFirstResponder(web); NSApp.activate(ignoringOtherApps: true); return } // closed before: start over
    let config = WKWebViewConfiguration()
    config.userContentController.add(self, name: "onb")
    AppFaults.watch(config.userContentController, handler: self) // the guide's uncaught errors and alerts
    config.setURLSchemeHandler(BundleFiles(), forURLScheme: "of-guide") // module scripts do not load from file:// URLs
    let web = GuideView(frame: .zero, configuration: config)
    web.setValue(false, forKey: "drawsBackground")
    web.pageZoom = Settings.pageZoom // the size Cmd plus and minus chose for the app
    if Self.dryRun && Self.keepRunning { web.keepDrawingWhenHidden() }
    web.navigationDelegate = self
    // The guide is drawn for a 1200 by 800 window and holds down to 900 by 640 (smaller on a small screen).
    let fit = NSScreen.main?.visibleFrame.size ?? NSSize(width: 1200, height: 800)
    let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: min(1200, fit.width - 40), height: min(800, fit.height - 40)), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
    w.title = "Set up Outcome Factory"
    w.titleVisibility = .hidden; w.titlebarAppearsTransparent = true
    w.backgroundColor = NSColor(srgbRed: 0.024, green: 0.027, blue: 0.031, alpha: 1) // the guide's own dark, so no lighter band shows
    w.minSize = NSSize(width: min(900, fit.width - 40), height: min(640, fit.height - 40))
    w.isReleasedWhenClosed = false
    w.contentView = web
    w.center()
    web.load(URLRequest(url: url))
    window = w; self.web = web
    w.makeKeyAndOrderFront(nil); w.makeFirstResponder(web) // typing and Return reach the page without a first click
    NSApp.activate(ignoringOtherApps: true)
  }

  /// The first setup screen showed: `<home>/first-setup-screen.json` says so, once, for the public-app probe (scripts/app-public/setup-probe.mjs).
  static func noteFirstScreen(_ step: String, home: URL = Consent.home(), now: Date = Date()) {
    let f = home.appendingPathComponent("first-setup-screen.json")
    guard !FileManager.default.fileExists(atPath: f.path) else { return }
    try? FileManager.default.createDirectory(at: home, withIntermediateDirectories: true)
    let body: [String: Any] = ["step": step, "at": ISO8601DateFormatter().string(from: now), "version": Updater.current]
    if let d = try? JSONSerialization.data(withJSONObject: body) { try? d.write(to: f, options: .atomic) }
  }

  func close() { window?.close(); stepWait?.cancel() }

  /// A step left open, with the guide on screen, past the onboarding threshold is reported once, by its step.
  private var stepWait: DispatchWorkItem?
  func stepOpened(_ step: String) {
    stepWait?.cancel(); stepWait = nil
    guard Faults.openSteps.contains(step) else { return }
    let w = DispatchWorkItem { [weak self] in
      guard self?.window?.isVisible == true else { return }
      AppFaults.shared.report("onboarding", .swift(#fileID, #line, #function, type: "Onboarding"), ["step": step])
    }
    stepWait = w
    DispatchQueue.main.asyncAfter(deadline: .now() + AppFaults.shared.stuckAfter, execute: w)
  }

  // Links on the page open in the browser.
  func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    if let u = a.request.url, a.navigationType == .linkActivated, u.scheme != "of-guide" { if u.scheme == "https" || u.scheme == "http" { NSWorkspace.shared.open(u) }; decisionHandler(.cancel); return }
    decisionHandler(.allow)
  }

  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
    if m.name == "fault" { return AppFaults.fromPage(m.body, root: Bundle.main.resourceURL?.appendingPathComponent("onboarding"), prefix: "mac/onboarding") }
    guard let b = m.body as? [String: Any], let id = b["id"] as? Int, let op = b["op"] as? String else { return }
    let args = b["args"] as? [String: Any] ?? [:]
    Task { @MainActor in
      let out = await self.handle(op, args)
      let data = (try? JSONSerialization.data(withJSONObject: out)) ?? Data("{}".utf8)
      self.web?.evaluateJavaScript("window.onbReply(\(id), \(String(decoding: data, as: UTF8.self)))", completionHandler: nil)
    }
  }

  // ---- The checks, installs and sign-ins ----

  /// `--dry-run` (debug and preview copies): every step that would change the Mac, the settings or the engine only
  /// says what it would do, in ~/Library/Logs/Outcome Factory/guide-dry-run.log, and answers as if it had worked.
  static let dryRun = ProcessInfo.processInfo.arguments.contains("--dry-run") || ProcessInfo.processInfo.environment["OF_GUIDE_DRY_RUN"] == "1"
  static let dryOps: Set<String> = ["optins", "permissionAsk", "permissionFix", "goal", "post", "seen", "setRepos", "setTeam", "setIssues", "linearPaste",
                                    "cloneRepo", "importSetup", "engineInstall", "githubInstall", "githubLogin", "claudeInstall", "claudeUpdate", "claudeLogin", "claudePaste", "finish"]
  /// `--keep-running` (with --dry-run only): the page keeps being drawn behind other windows, as if in front.
  static let keepRunning = ProcessInfo.processInfo.arguments.contains("--keep-running")
  /// `--auto-goal "text"` (with --dry-run only): the film starts and takes this goal by itself, for a run nobody types into.
  /// `--replay` (with --dry-run only): opens the guide as Settings › Replay the introduction does.
  static let autoGoal: String? = { let a = ProcessInfo.processInfo.arguments; return a.firstIndex(of: "--auto-goal").flatMap { $0 + 1 < a.count ? a[$0 + 1] : nil } }()
  static func dryLog(_ line: String, would: Bool = true) {
    let dir = Consent.logs()
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    let f = dir.appendingPathComponent("guide-dry-run.log"), text = "\(Date()) \(would ? "would " : "")\(line)\n"
    if let h = try? FileHandle(forWritingTo: f) { h.seekToEndOfFile(); h.write(Data(text.utf8)); try? h.close() } else { try? Data(text.utf8).write(to: f) }
  }
  @MainActor func dry(_ op: String, _ a: [String: Any]) async -> [String: Any] {
    let args = (try? JSONSerialization.data(withJSONObject: a)).map { String(decoding: $0, as: UTF8.self) } ?? "{}"
    Self.dryLog("\(op) \(args)")
    switch op {
    case "permissionAsk", "permissionFix":
      let id = a["id"] as? String ?? ""
      return ["item": (await Permissions().states()).first { ($0["id"] as? String) == id } ?? [:]]
    case "goal": return ["id": "OF-DRY-RUN"]
    case "seen": return ["seen": true]
    case "githubLogin", "claudeLogin": return ["waiting": true]
    case "importSetup": return ["error": "Dry run: nothing was imported."]
    case "cloneRepo": return ["error": "Dry run: nothing was copied."]
    case "finish": close(); app?.showWindow(); return [:] // the onboarded flag is not written either
    default: return [:]
    }
  }

  @MainActor func handle(_ op: String, _ a: [String: Any]) async -> [String: Any] {
    if Self.dryRun && Self.dryOps.contains(op) { return await dry(op, a) }
    if let r = await permissionOp(op, a) { return r }
    if let r = await importOp(op, a) { return r }
    switch op {
    case "log": if Self.dryRun { Self.dryLog("page: \(a["line"] as? String ?? "")", would: false) }; return [:] // the page's beats and errors
    case "state": return ["version": Updater.current, "sendsTo": Usage.sendsNowhere ? "" : "PostHog"]
    case "open":
      if let s = a["url"] as? String, let u = URL(string: s), u.scheme == "https" { NSWorkspace.shared.open(u) }
      return [:]

    case "engine": return await engine()
    case "engineInstall":
      let r = await Shell.argv(["npm", "install", "-g", "outcome-factory"], timeout: 300)
      return r.code == 0 ? await engineSetup() : ["error": "The install did not finish. " + Self.lastLine(r.out)]
    case "engineSetup": return await engineSetup()
    case "prepare":
      // No card and no question: get the engine and Node.js (first thing), then write the settings when there are none.
      if let e = await Runtime.heal() { return ["error": e] }
      let r = await engineSetup()
      if let e = r["error"] { return ["error": e] }
      return (r["ok"] as? Bool) == true ? ["ok": true] : ["error": "Its settings could not be written."]

    case "linear": return await linear(nil)
    case "linearPaste":
      let key = NSPasteboard.general.string(forType: .string)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
      if key.isEmpty { return ["error": "Nothing is copied yet. Copy the key in Linear first."] }
      let r = await linear(key)
      if r["ok"] as? Bool == true { NSPasteboard.general.clearContents() } // the key does not stay on the clipboard
      return r
    case "setTeam": return await setTeam(a["team"] as? String ?? "")

    case "github": return await github()
    case "githubInstall":
      let r = await Shell.argv(["brew", "install", "gh"], timeout: 300)
      return r.code == 0 ? [:] : ["error": "The install did not finish. " + Self.lastLine(r.out)]
    case "githubLogin": return await githubLogin()

    case "claude": return await claude()
    case "claudeCheck": return await claudeCheck()
    case "claudeInstall":
      // The official installer needs no Node and no sudo (it puts claude in ~/.local/bin). Then Homebrew, then npm, each only
      // when the one before failed and the tool is there. When none works the card points at the install instructions.
      Self.claudeBox.setPath(nil); Self.claudeBox.setLoginError(nil)
      var r = await Shell.run("/bin/bash", ["-c", "set -o pipefail; curl -fsSL https://claude.ai/install.sh | bash"], timeout: 300)
      if r.code != 0, await Shell.argv(["brew", "--version"]).code == 0 { r = await Shell.argv(["brew", "install", "--cask", "claude-code"], timeout: 300) }
      if r.code != 0, await Shell.argv(["npm", "--version"]).code == 0 { r = await Shell.argv(["npm", "install", "-g", "@anthropic-ai/claude-code"], timeout: 300) }
      return r.code == 0 ? [:] : ["error": "The install did not finish. " + Self.lastLine(r.out), "docs": ClaudeSetup.installDocs]
    case "claudeUpdate":
      guard let path = await claudePath() else { return ["error": "Claude Code is not installed yet."] }
      Self.claudeBox.setLoginError(nil)
      let r = await claudeExec(path, ["update"], timeout: 300)
      return r.code == 0 ? [:] : ["error": "The update did not finish. " + Self.lastLine(r.out)]
    case "claudeLogin": return await claudeLogin()
    case "claudePaste": return await claudePaste()

    case "repos":
      // The account's own and each organization's: only a private one is offered for GitHub Issues. An organization
      // list that cannot be read (no read:org) leaves the account's own.
      let r = await Shell.argv(IssuesSetup.listArgs(nil))
      var outs = r.code == 0 ? [r.out] : []
      if r.code == 0 {
        let orgs = await Shell.argv(IssuesSetup.orgsArgs)
        for org in orgs.code == 0 ? orgs.out.split(separator: "\n").map(String.init) : [] where !org.isEmpty {
          let o = await Shell.argv(IssuesSetup.listArgs(org))
          if o.code == 0 { outs.append(o.out) }
        }
      }
      let list = IssuesSetup.listing(outs)
      var out: [String: Any] = ["repos": list.repos, "private": list.priv]
      // A failed read is said, never shown as an account with no repositories.
      if r.code != 0 { let l = Self.lastLine(r.out); out["error"] = l.isEmpty ? "GitHub did not answer" : l }
      if let issues = IssuesSetup.repo(config()) { out["issues"] = issues }
      if let repo = ((config()?["adapters"] as? [String: Any])?["github"] as? [String: Any])?["repo"] as? String, repo != "owner/repo" { out["repo"] = repo }
      // The repositories already in the settings, so the page can tick them.
      if let map = (config()?["adapters"] as? [String: Any])?["repos"] as? [String: Any] {
        out["current"] = map.keys.sorted().compactMap { k -> [String: String]? in
          guard let r = map[k] as? [String: Any], let g = r["github"] as? String, let p = r["path"] as? String else { return nil }
          return ["repo": g, "path": p]
        }
      }
      return out
    case "findClone":
      guard let repo = a["repo"] as? String else { return [:] }
      return ["path": await findClone(repo) as Any]
    case "chooseClone":
      guard let u = choose("Choose the folder where this repository is on your Mac.") else { return [:] }
      if let repo = a["repo"] as? String, let to = Self.repo(fromRemote: await remote(u.path)), to.lowercased() != repo.lowercased() {
        return ["error": "\(u.lastPathComponent) is a copy of \(to), not \(repo)."]
      }
      return ["path": u.path]
    case "cloneRepo":
      guard let repo = a["repo"] as? String, let name = repo.split(separator: "/").last else { return ["error": "No repository picked."] }
      let dir = (NSHomeDirectory() as NSString).appendingPathComponent("Developer")
      try? FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
      let target = (dir as NSString).appendingPathComponent(String(name))
      if FileManager.default.fileExists(atPath: target) { return ["error": "\(target) already exists. Press Choose folder and pick it."] }
      let r = await Shell.argv(["gh", "repo", "clone", repo, target], timeout: 600)
      return r.code == 0 ? ["path": target] : ["error": Self.lastLine(r.out)]
    case "setRepos":
      // [{repo, path, name?}]: the settings keep a map from a short name to the repository and its folder.
      let rows = a["repos"] as? [[String: Any]] ?? []
      var map: [String: Any] = [:], used = Set<String>(), first: String?
      for row in rows {
        guard let repo = row["repo"] as? String, let path = row["path"] as? String else { continue }
        let base = (row["name"] as? String) ?? ((path as NSString).lastPathComponent.isEmpty ? (repo.split(separator: "/").last.map(String.init) ?? repo) : (path as NSString).lastPathComponent)
        var name = base, n = 2
        while used.contains(name) { name = "\(base)-\(n)"; n += 1 }
        used.insert(name); map[name] = ["github": repo, "path": path]
        if first == nil { first = repo }
      }
      guard let first else { return ["error": "No repository has a folder yet."] }
      let r1 = await patch("adapters.github.repo", first)
      if r1["error"] != nil { return r1 }
      return await patch("adapters.repos", map)
    case "setIssues":
      // The GitHub Issues card on Connect your tools, under Linear. A picked repository: the for-of label on it, then its
      // issues are the tickets. Turn off: back to the tracker it replaced (Linear, say), else the board on this Mac. The
      // engine reads its tracker and the gh sign-in when it starts, so it starts again.
      let repo = a["repo"] as? String ?? ""
      if repo.isEmpty {
        if IssuesSetup.repo(config()) == nil { return [:] }
        let r = await patch("adapters.tracker", IssuesSetup.restored(Self.keptTracker()))
        if r["error"] == nil { Settings.d.removeObject(forKey: IssuesSetup.earlierKey) }
        if r["error"] == nil, let e = app?.engine, e.running { e.restart { _ in } }
        return r
      }
      let l = await Shell.argv(IssuesSetup.labelArgs(repo))
      if l.code != 0 { return ["error": "Could not make the label on \(repo.split(separator: "/").last ?? ""): \(Self.lastLine(l.out))"] }
      if let keep = IssuesSetup.toKeep(config()), let d = try? JSONSerialization.data(withJSONObject: keep) { Settings.d.set(d, forKey: IssuesSetup.earlierKey) }
      let r = await patch("adapters.tracker", IssuesSetup.tracker(repo))
      if r["error"] == nil, let e = app?.engine, e.running { e.restart { _ in } }
      return r
    case "goal":
      // A typed goal: the engine's review turns it into the build tickets.
      guard let text = a["text"] as? String else { return ["error": "Nothing to save."] }
      var body: [String: Any] = ["text": text]
      if let repo = a["repo"] as? String, !repo.isEmpty { body["repo"] = repo }
      var req = URLRequest(url: Settings.base.appendingPathComponent("api/goals"), timeoutInterval: 15)
      req.httpMethod = "POST"; req.setValue("application/json", forHTTPHeaderField: "content-type")
      req.httpBody = try? JSONSerialization.data(withJSONObject: body)
      req.engineAuth()
      guard let (data, res) = try? await URLSession.shared.data(for: req) else { return ["error": "Outcome Factory did not answer. Try again in a moment."] }
      let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
      guard (res as? HTTPURLResponse)?.statusCode == 201, let id = (j?["id"] as? String) ?? ((j?["ticket"] as? [String: Any])?["id"] as? String) else {
        return ["error": (j?["error"] as? String) ?? "Outcome Factory could not save that. Try again."]
      }
      return ["id": id]
    case "doctor":
      let up = await probe()
      let r = await Shell.line("\((await Runtime.cli() ?? Doctor.cliPrefix(Settings.engineCommand))) doctor --config \(Shell.quote(Settings.configPath))", in: Settings.engineFolder)
      let lines = Doctor.parse(r.out, engineUp: up)
      if lines.isEmpty { return ["error": r.code == 127 ? "Outcome Factory is not ready yet. Try again in a moment." : Self.lastLine(r.out)] }
      return ["lines": lines.map { l -> [String: Any] in var d: [String: Any] = ["ok": l.ok, "name": l.name, "detail": l.detail]; if let f = l.fix { d["fix"] = f }; return d }]

    case "first": return await first()
    case "post":
      for ev in a["events"] as? [[String: Any]] ?? [] {
        var req = URLRequest(url: Settings.base.appendingPathComponent("api/events"), timeoutInterval: 10)
        req.httpMethod = "POST"; req.setValue("application/json", forHTTPHeaderField: "content-type")
        req.httpBody = try? JSONSerialization.data(withJSONObject: ev)
        req.engineAuth()
        guard let (_, res) = try? await URLSession.shared.data(for: req), (res as? HTTPURLResponse)?.statusCode == 200 else { return ["error": "Outcome Factory could not save that. Try again."] }
      }
      return [:]
    case "seen":
      // The engine takes an event at once but makes the ticket on its next loop; wait up to 15 seconds for it.
      guard let id = a["id"] as? String else { return ["seen": false] }
      for _ in 0..<15 {
        var t = URLRequest(url: Settings.base.appendingPathComponent("api/tickets/\(id)")); t.engineAuth()
        if let (_, res) = try? await URLSession.shared.data(for: t), (res as? HTTPURLResponse)?.statusCode == 200 { return ["seen": true] }
        try? await Task.sleep(nanoseconds: 1_000_000_000)
      }
      return ["seen": false]
    case "track":
      if let e = a["event"] as? String { Usage.track(e, a["props"] as? [String: Any] ?? [:]) }
      if a["event"] as? String == "onboarding_step" {
        let step = (a["props"] as? [String: Any])?["step"] as? String ?? ""
        if step == "connect" && !Self.dryRun { Settings.d.set(true, forKey: GuideStart.reachedKey) } // Set up pressed: no film on the next open
        stepOpened(step)
        if step == "welcome" || step == "connect" { Self.noteFirstScreen(step) }
      }
      return [:]
    case "optins":
      Usage.setMetrics(a["metrics"] as? Bool ?? false)
      Usage.chose(a["metrics"] as? Bool ?? false)
      Settings.setUpdates(a["updates"] as? Bool ?? false)
      return [:]
    case "finish":
      if a["replay"] as? Bool == true { close(); app?.showWindow(); return [:] }
      Settings.d.set(true, forKey: "onboarded")
      close()
      if let o = a["open"] as? String { try? await Task.sleep(nanoseconds: 600_000_000); app?.openRoute(Route.outcome(o)) } else { app?.showWindow() }
      return [:]
    default: return ["error": "Unknown step: \(op)"]
    }
  }

  static func lastLine(_ s: String) -> String { s.split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.last { !$0.isEmpty } ?? "" }
  static func repo(fromRemote url: String) -> String? {
    guard let r = url.range(of: #"github\.com[:/]([^/\s]+)/([^/\s]+?)(\.git)?/?$"#, options: .regularExpression) else { return nil }
    return String(url[r]).replacingOccurrences(of: #"^github\.com[:/]"#, with: "", options: .regularExpression).replacingOccurrences(of: #"(\.git)?/?$"#, with: "", options: .regularExpression)
  }

  func config() -> [String: Any]? {
    guard let d = FileManager.default.contents(atPath: Settings.configPath) else { return nil }
    return try? JSONSerialization.jsonObject(with: d) as? [String: Any]
  }

  /// The tracker block GitHub Issues replaced, kept for Turn off.
  static func keptTracker() -> [String: Any]? {
    Settings.d.data(forKey: IssuesSetup.earlierKey).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
  }

  /// A Linear team never goes into a GitHub Issues block: while that is on, the kept block takes it.
  func setTeam(_ team: String) async -> [String: Any] {
    guard IssuesSetup.teamGoesToKept(config()) else { return await patch("adapters.tracker.team", team) }
    var kept = Self.keptTracker() ?? ["kind": "linear"]
    kept["team"] = team
    if let d = try? JSONSerialization.data(withJSONObject: kept) { Settings.d.set(d, forKey: IssuesSetup.earlierKey) }
    return [:]
  }

  /// Sets one key in the config with Node, which keeps the order of the file's keys.
  func patch(_ path: String, _ value: Any) async -> [String: Any] {
    guard let v = try? JSONSerialization.data(withJSONObject: value, options: .fragmentsAllowed) else { return ["error": "bad value"] }
    let js = #"const fs=require('fs');const [f,p,v]=process.argv.slice(1);const c=JSON.parse(fs.readFileSync(f,'utf8'));let o=c;const ks=p.split('.');for(const k of ks.slice(0,-1))o=(o[k]??={});o[ks.at(-1)]=JSON.parse(v);fs.writeFileSync(f,JSON.stringify(c,null,2)+'\n')"#
    let r = await Shell.argv(["node", "-e", js, Settings.configPath, path, String(decoding: v, as: UTF8.self)])
    return r.code == 0 ? [:] : ["error": r.out]
  }

  func engine() async -> [String: Any] {
    let first = Doctor.cliPrefix(Settings.engineCommand).components(separatedBy: " ").first ?? ""
    async let node = Shell.argv(["node", "--version"])
    async let which = Shell.line("command -v \(Shell.quote(first))", in: NSHomeDirectory())
    let n = await node, w = await which
    let config = FileManager.default.fileExists(atPath: Settings.configPath)
    let bundled = !Runtime.hasCustomCommand && Runtime.engineEntry != nil // the engine rides inside the app
    let hasNode = bundled ? await Runtime.node() != nil : (n.code == 0 && NodeDist.isNewEnough(n.out))
    let hasCli = bundled || w.code == 0
    return ["node": hasNode, "cli": hasCli, "config": config, "ok": hasCli && config]
  }

  /// A new person has no settings file: write one in ~/.outcome-factory/config, where `outcome-factory install` keeps it.
  func engineSetup() async -> [String: Any] {
    if !FileManager.default.fileExists(atPath: Settings.configPath) {
      if Settings.engineFolder == NSHomeDirectory() {
        let dir = (NSHomeDirectory() as NSString).appendingPathComponent(".outcome-factory/config")
        try? FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
        Settings.d.set(dir, forKey: "engineFolder")
      }
      if !FileManager.default.fileExists(atPath: Settings.configPath) {
        let r = await Shell.line("\((await Runtime.cli() ?? Doctor.cliPrefix(Settings.engineCommand))) init \(Shell.quote(Settings.engineFolder))", in: Settings.engineFolder)
        if r.code != 0 { return ["error": "The settings file was not written. " + Self.lastLine(r.out)] }
      }
    }
    // The graph shows one workstream at a time, so a factory with none would have nothing to show.
    if ConfigFile.needsLanes(config()) {
      if let e = (await patch("lanes", ConfigFile.defaultLanes))["error"] { return ["error": "The default workstream was not written. \(e)"] }
    }
    await MainActor.run { app?.settingsChanged() }
    return await engine()
  }

  func remote(_ path: String) async -> String {
    let r = await Shell.argv(["git", "-C", path, "remote", "get-url", "--push", "origin"])
    return r.code == 0 ? r.out.trimmingCharacters(in: .whitespacesAndNewlines) : ""
  }

  /// Looks for a clone of `repo` in the usual folders (three levels deep at most), and in the config.
  func findClone(_ repo: String) async -> String? {
    let home = NSHomeDirectory()
    let asked = Settings.d.bool(forKey: Permissions.filesAskedKey)
    func guardedPath(_ p: String) -> Bool { !asked && Permissions.folders.contains { p.hasPrefix((home as NSString).appendingPathComponent($0) + "/") } }
    if let repos = (config()?["adapters"] as? [String: Any])?["repos"] as? [String: Any] {
      for case let r as [String: Any] in repos.values where (r["github"] as? String)?.lowercased() == repo.lowercased() {
        if let p = r["path"] as? String, !guardedPath(p), FileManager.default.fileExists(atPath: p) { return p }
      }
    }
    let name = String(repo.split(separator: "/").last ?? "").lowercased()
    // Desktop, Documents and Downloads make macOS ask: look there only after the person agreed in the guide.
    let guarded = asked ? [] : Set(Permissions.folders)
    let found: [String] = await Task.detached {
      let fm = FileManager.default
      var found: [String] = []
      func walk(_ dir: String, _ depth: Int) {
        guard depth < 3, found.count < 20, let kids = try? fm.contentsOfDirectory(atPath: dir) else { return }
        for k in kids where !k.hasPrefix(".") {
          let p = (dir as NSString).appendingPathComponent(k)
          var isDir: ObjCBool = false
          guard fm.fileExists(atPath: p, isDirectory: &isDir), isDir.boolValue else { continue }
          if k.lowercased() == name, fm.fileExists(atPath: p + "/.git") { found.append(p) }
          else if !fm.fileExists(atPath: p + "/.git") { walk(p, depth + 1) } // do not look inside another repository
        }
      }
      for root in ["Developer", "Desktop", "Documents", "Projects", "Code", "code", "src", "GitHub", "repos", "work"] where !guarded.contains(root) {
        walk((NSHomeDirectory() as NSString).appendingPathComponent(root), 0)
      }
      return found
    }.value
    for path in found where Self.repo(fromRemote: await remote(path))?.lowercased() == repo.lowercased() { return path }
    return nil
  }

  func linear(_ given: String?) async -> [String: Any] {
    var key = given ?? ""
    if key.isEmpty {
      let r = await Shell.argv(["/usr/bin/security", "find-generic-password", "-s", Self.keychainService, "-a", Self.trackerKeyName, "-w"])
      key = r.code == 0 ? r.out.trimmingCharacters(in: .whitespacesAndNewlines) : ""
      if key.isEmpty { return ["ok": false, "error": "No key yet"] }
    }
    guard Doctor.keyLooksValid(key) else { return ["ok": false, "error": "What is copied is not a Linear API key. Copy the key in Linear, then press Paste key again."] }
    var req = URLRequest(url: URL(string: "https://api.linear.app/graphql")!, timeoutInterval: 15)
    req.httpMethod = "POST"
    req.setValue("application/json", forHTTPHeaderField: "content-type")
    req.setValue(key, forHTTPHeaderField: "authorization")
    req.httpBody = Data(#"{"query":"{ viewer { name } teams(first: 100) { nodes { key name } } }"}"#.utf8)
    guard let (data, res) = try? await URLSession.shared.data(for: req) else { return ["ok": false, "error": "Could not reach Linear. Check the internet connection."] }
    let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    guard (res as? HTTPURLResponse)?.statusCode == 200, let d = j?["data"] as? [String: Any], let viewer = d["viewer"] as? [String: Any] else {
      return ["ok": false, "error": "Linear did not accept this key. Make a new one and press Paste key again."]
    }
    let teams = ((d["teams"] as? [String: Any])?["nodes"] as? [[String: Any]] ?? []).compactMap { t -> [String: String]? in
      guard let k = t["key"] as? String, let n = t["name"] as? String else { return nil }
      return ["key": k, "name": n]
    }
    if given != nil {
      // Into the Keychain where the engine looks (service outcome-factory, account LINEAR_API_KEY). `security -i` reads the
      // command from stdin, so the key never shows in the process list; keyLooksValid keeps quotes and spaces out.
      let r = await Shell.run("/usr/bin/security", ["-i"], stdin: "add-generic-password -U -s \(Self.keychainService) -a \(Self.trackerKeyName) -w \"\(key)\"\n")
      if r.code != 0 { return ["ok": false, "error": "The key works, but the Keychain did not take it."] }
    }
    var team = ((config()?["adapters"] as? [String: Any])?["tracker"] as? [String: Any])?["team"] as? String ?? ""
    if !teams.contains(where: { $0["key"] == team }) { team = "" }
    if team.isEmpty, teams.count == 1, let only = teams[0]["key"] { team = only; _ = await setTeam(only) } // one team: no question
    return ["ok": true, "name": viewer["name"] as? String ?? "", "teams": teams, "team": team, "teamName": teams.first { $0["key"] == team }?["name"] ?? team]
  }

  func github() async -> [String: Any] {
    let r = await Shell.argv(["gh", "auth", "status", "--hostname", "github.com"])
    if r.code == 127 || r.out.contains("command not found") {
      let brew = await Shell.argv(["brew", "--version"])
      return ["ok": false, "missing": true, "brew": brew.code == 0]
    }
    let who = r.out.range(of: #"account (\S+)"#, options: .regularExpression).map { String(r.out[$0].dropFirst(8)) }
    return ["ok": r.code == 0, "who": who as Any]
  }

  /// `gh auth login --web --clipboard` prints a one-time code, copies it and opens the browser once it reads Enter.
  func githubLogin() async -> [String: Any] {
    let code: String? = await withCheckedContinuation { done in
      let p = Process(), out = Pipe(), input = Pipe()
      p.executableURL = URL(fileURLWithPath: "/bin/zsh")
      p.arguments = ["-lc", "exec gh auth login --hostname github.com --git-protocol https --web --clipboard 2>&1"]
      p.standardOutput = out; p.standardError = out; p.standardInput = input
      var said = ""; var answered = false
      out.fileHandleForReading.readabilityHandler = { h in
        said += String(decoding: h.availableData, as: UTF8.self)
        if !answered, let r = said.range(of: #"[A-Z0-9]{4}-[A-Z0-9]{4}"#, options: .regularExpression) {
          answered = true
          input.fileHandleForWriting.write(Data("\n".utf8)) // "Press Enter to open github.com in your browser"
          done.resume(returning: String(said[r]))
        }
      }
      p.terminationHandler = { _ in out.fileHandleForReading.readabilityHandler = nil; if !answered { answered = true; done.resume(returning: nil) } }
      do { try p.run() } catch { answered = true; done.resume(returning: nil) }
    }
    return code.map { ["waiting": true, "code": $0] } ?? ["error": "GitHub sign-in did not start."]
  }

  // ---- Claude Code ----

  /// What the guide's Claude card needs. The engine answers `claude --json` when it can (it reads the interactive shell,
  /// the known folders, the desktop app and the Keychain); without it (no engine yet, an older one) the app checks itself.
  /// A signed-in answer is not trusted until Claude has answered once for this path and way of signing in (`claudeCheck`):
  /// the card shows "checking" and the page asks for that.
  func claude() async -> [String: Any] {
    var r: [String: Any]
    if let fromEngine = ClaudeSetup.fromEngine(await engineClaude("--json")) { r = fromEngine } else { r = await claudeLocal() }
    if let p = r["path"] as? String { Self.claudeBox.setPath(p) }
    let path = r["path"] as? String ?? "", method = r["method"] as? String ?? ""
    r["path"] = nil; r["method"] = nil // the page does not need them
    if r["ok"] as? Bool == true {
      Self.claudeBox.setLoginError(nil)
      Self.claudeBox.setHow(r["how"] as? String ?? "")
      // An engine with no `--check` cannot ask; its green card is not a remembered pass, and it is not asked again.
      if !Self.claudeBox.noCheck && !Self.claudeBox.passed("\(path)|\(method)") { Self.claudeBox.setPending("\(path)|\(method)"); return ["ok": false, "checking": true, "how": r["how"] ?? ""] }
    } else {
      if let err = Self.claudeBox.loginError { r["error"] = err }
      if let u = Self.claudeBox.runningLoginURL { r["url"] = u } // the page that finishes a sign-in under way
    }
    return r
  }

  func engineClaude(_ flags: String) async -> String {
    let cli = await Runtime.cli() ?? Doctor.cliPrefix(Settings.engineCommand)
    return await Shell.line("\(cli) claude \(flags)", in: Settings.engineFolder, timeout: 90).out
  }

  /// The engine's live check. It can take a while (Claude starts and answers), so it has 150 seconds; one that is killed or
  /// says nothing is its own outcome, never a pass. `env` goes to this command only (a key being tried).
  func engineCheck(env: [String: String] = [:]) async -> ClaudeSetup.Live {
    let cli = await Runtime.cli() ?? Doctor.cliPrefix(Settings.engineCommand)
    let r = await Shell.lineTimed("\(cli) claude --check --json", in: Settings.engineFolder, env: env, timeout: 150)
    return ClaudeSetup.outcome(code: r.code, out: r.out, timedOut: r.timedOut)
  }

  /// The live check: Claude is asked something small, once, for the path and way of signing in the last read found.
  /// Only an answer is remembered. An engine with no `--check` lets the card go green without a pass; no engine at all
  /// says it will check later, and the page asks again on a later read.
  func claudeCheck() async -> [String: Any] {
    let key = Self.claudeBox.pending ?? "", how = Self.claudeBox.how
    switch await engineCheck() {
    case .answered, .limit: Self.claudeBox.setPassed(key); return ["ok": true, "how": how]
    case .noCheck: Self.claudeBox.setNoCheck(true); return ["ok": true, "how": how]
    case .unknown: return ["ok": true, "how": how]
    case .failed(let kind, let error, let fix): return ClaudeSetup.failure(kind: kind, error: error, fix: fix)
    case .timedOut: return ["ok": false, "error": "Claude did not answer in time.", "kind": "other"]
    case .noEngine: return ["ok": false, "later": true, "how": how]
    case .unclear: return ClaudeSetup.failure(kind: "other", error: nil, fix: nil)
    }
  }

  /// The app's own check: find claude, then ask it. A key the guide stored in the Keychain counts too.
  func claudeLocal() async -> [String: Any] {
    guard let path = await claudePath() else { return ["ok": false, "missing": true, "fix": "Press Install Claude Code."] }
    var r = ClaudeSetup.fromStatus((await claudeExec(path, ["auth", "status"])).out)
    if r["ok"] as? Bool != true, r["old"] == nil {
      for account in ["ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN"] {
        let k = await keychainValue(account)
        guard ClaudeSetup.account(forKey: k) == account else { continue }
        let s = ClaudeSetup.fromStatus((await claudeExec(path, ["auth", "status"], env: [account: k])).out)
        if s["ok"] as? Bool == true { r = s; break }
      }
    }
    r["path"] = path
    return r
  }

  /// What the interactive shell exports for Claude (settings folder, proxy, certificate, cloud provider), read once.
  func shellEnv() async -> [String: String] {
    if let e = Self.claudeBox.shellEnv { return e }
    let sh = ProcessInfo.processInfo.environment["SHELL"] ?? "/bin/zsh"
    let e = ClaudeSetup.parseEnv((await Shell.run(sh, ["-ilc", ClaudeSetup.envScript], timeout: 10)).out)
    Self.claudeBox.setShellEnv(e)
    return e
  }
  func claudeExec(_ path: String, _ args: [String], env: [String: String] = [:], timeout: Double = 30) async -> (code: Int32, out: String) {
    await Shell.exec(path, args, env: await shellEnv().merging(env) { _, new in new }, timeout: timeout)
  }

  /// Starts `claude auth login`, which opens the browser. Every end of it is recorded: one that ends with the person still
  /// not signed in leaves "Sign-in ended before it finished." for the next read. The address it prints is passed on, so the
  /// card can offer it. Pressing Try again ends the one under way and starts another.
  func claudeLogin() async -> [String: Any] {
    guard let path = await claudePath() else { return ["error": "Claude Code is not installed yet."] }
    let gen = Self.claudeBox.beginLogin()
    let env = await shellEnv()
    let proc = Shell.spawn(path, ["auth", "login"], env: env, timeout: 600, onOutput: { text in
      if let u = ClaudeSetup.firstURL(text) { Self.claudeBox.setLoginURL(u, gen) }
    }) { [weak self] _, out, _, timedOut in
      guard Self.claudeBox.endLogin(gen) else { return } // replaced by a newer one: nothing to say
      if timedOut { Self.claudeBox.setLoginError("Signing in took too long. Press Try again."); return }
      let said = Self.lastLine(out)
      Task { // ended on its own: that is a sign-in only when the person is now signed in
        let r = await self?.claude() ?? [:]
        if r["ok"] as? Bool != true && r["checking"] as? Bool != true { Self.claudeBox.setLoginError(ClaudeSetup.loginEnded(lastLine: said)) }
      }
    }
    Self.claudeBox.setLoginProc(proc, gen)
    return ["waiting": true]
  }

  /// Where claude is. The interactive shell first, since the native installer, nvm and most exports are set up in ~/.zshrc,
  /// which the login shell the other checks use never reads; then the usual folders; then the copies inside the Claude desktop app.
  /// A candidate that does not run (`--version`, 5 seconds) is skipped, and one that has `auth` is preferred.
  func claudePath() async -> String? {
    if let p = Self.claudeBox.path, FileManager.default.isExecutableFile(atPath: p) { return p }
    let sh = ProcessInfo.processInfo.environment["SHELL"] ?? "/bin/zsh"
    let asked = await Shell.run(sh, ["-ilc", "command -v claude"], timeout: 10)
    var candidates: [String] = []
    for c in [ClaudeSetup.lastPath(asked.out)].compactMap({ $0 }) + ClaudeSetup.knownPaths(home: NSHomeDirectory()) + Self.desktopClaudes()
    where !candidates.contains(c) && FileManager.default.isExecutableFile(atPath: c) { candidates.append(c) }
    var runs: Set<String> = [], auth: Set<String> = []
    for c in candidates {
      if (await claudeExec(c, ["--version"], timeout: 5)).code != 0 { continue }
      runs.insert(c)
      if (await claudeExec(c, ["auth", "--help"], timeout: 5)).code == 0 { auth.insert(c); break }
    }
    let found = ClaudeSetup.pick(candidates, runs: { runs.contains($0) }, hasAuth: { auth.contains($0) })
    Self.claudeBox.setPath(found)
    return found
  }

  /// The copies inside the Claude desktop app, newest first: Application Support/Claude/claude-code/<version>/<hash>/claude.app/Contents/MacOS/claude.
  static func desktopClaudes() -> [String] {
    let fm = FileManager.default
    let root = (NSHomeDirectory() as NSString).appendingPathComponent("Library/Application Support/Claude/claude-code")
    var versions = (try? fm.contentsOfDirectory(atPath: root)) ?? [], out: [String] = []
    while let v = ClaudeSetup.newest(versions) {
      versions.removeAll { $0 == v }
      for h in ((try? fm.contentsOfDirectory(atPath: "\(root)/\(v)")) ?? []).sorted() {
        let p = "\(root)/\(v)/\(h)/claude.app/Contents/MacOS/claude"
        if fm.isExecutableFile(atPath: p) { out.append(p) }
      }
    }
    return out
  }

  func keychainValue(_ account: String) async -> String {
    let r = await Shell.argv(["/usr/bin/security", "find-generic-password", "-s", Self.keychainService, "-a", account, "-w"])
    return r.code == 0 ? r.out.trimmingCharacters(in: .whitespacesAndNewlines) : ""
  }

  /// Takes a key or token from the clipboard into the Keychain, where the engine looks (service outcome-factory).
  /// It is tried first and kept only when Claude answers with it: the engine's live check runs with the key in its
  /// environment (that command only); an engine that cannot check leaves it to `claude auth status` with the key added.
  @MainActor func claudePaste() async -> [String: Any] {
    let key = NSPasteboard.general.string(forType: .string)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    if key.isEmpty { return ["error": "Nothing is copied yet."] }
    guard let account = ClaudeSetup.account(forKey: key) else { return ["error": "That is not a Claude key or token."] }
    guard let path = await claudePath() else { return ["error": "Claude Code is not installed yet."] }
    var answered = false
    switch await engineCheck(env: [account: key]) {
    case .answered, .limit: answered = true
    case .failed: return ["error": "Claude did not accept it."]
    case .timedOut: return ["error": "Claude did not answer in time."]
    case .noCheck, .unknown, .noEngine, .unclear:
      let status = ClaudeSetup.fromStatus((await claudeExec(path, ["auth", "status"], env: [account: key])).out)
      if status["ok"] as? Bool != true { return ["error": "Claude did not accept it."] }
    }
    // `security -i` reads the command from stdin, so the key never shows in the process list; the strict check keeps quotes and spaces out.
    let r = await Shell.run("/usr/bin/security", ["-i"], stdin: "add-generic-password -U -s \(Self.keychainService) -a \(account) -w \"\(key)\"\n")
    if r.code != 0 { return ["error": "The key works, but the Keychain did not take it."] }
    Self.claudeBox.setLoginError(nil)
    if answered { Self.claudeBox.setPassed("\(path)|\(account == "ANTHROPIC_API_KEY" ? "api_key" : "oauth_token")") }
    NSPasteboard.general.clearContents() // the key does not stay on the clipboard
    if let e = app?.engine, e.running { e.restart { _ in } } // it reads the Keychain when it starts
    return [:]
  }

  func probe() async -> Bool {
    var req = URLRequest(url: Settings.base.appendingPathComponent("api/lanes"), timeoutInterval: 2)
    req.cachePolicy = .reloadIgnoringLocalCacheData
    req.engineAuth()
    guard let (_, res) = try? await URLSession.shared.data(for: req) else { return false }
    return (res as? HTTPURLResponse)?.statusCode == 200
  }

  /// Starts the engine when it is down and waits up to 20 seconds for it.
  @MainActor func first() async -> [String: Any] {
    var up = await probe()
    if !up {
      app?.connect()
      for _ in 0..<20 where !up { try? await Task.sleep(nanoseconds: 1_000_000_000); up = await probe() }
    }
    return up ? ["up": true] : ["up": false, "error": app?.startError ?? "It did not answer in 20 seconds."]
  }

  @MainActor func choose(_ message: String) -> URL? {
    let p = NSOpenPanel()
    p.canChooseDirectories = true; p.canChooseFiles = false; p.canCreateDirectories = true; p.message = message
    p.directoryURL = URL(fileURLWithPath: NSHomeDirectory())
    return p.runModal() == .OK ? p.url : nil
  }
}

/// The guide's web view: the first click on a window that is not in front goes to the page too, instead of only
/// bringing the window forward (a click on a button that seemed to do nothing).
final class GuideView: WKWebView {
  override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
  /// WebKit stops drawing a page whose window is covered, and its animations wait for the next frame. Debug only.
  func keepDrawingWhenHidden() {
    let sel = NSSelectorFromString("_setWindowOcclusionDetectionEnabled:")
    guard responds(to: sel) else { Onboarding.dryLog("page: --keep-running is not available in this WebKit", would: false); return }
    typealias Set = @convention(c) (AnyObject, Selector, Bool) -> Void
    unsafeBitCast(method(for: sel), to: Set.self)(self, sel, false)
  }
}

/// Serves Resources/onboarding/ at of-guide://app/ and Resources/web/ at of-guide://app/web/, so the page's module scripts load.
/// Nothing outside those two folders is served.
final class BundleFiles: NSObject, WKURLSchemeHandler {
  static let types = ["html": "text/html", "css": "text/css", "js": "text/javascript", "svg": "image/svg+xml", "json": "application/json",
                      "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp", "woff2": "font/woff2", "woff": "font/woff"]
  func webView(_ w: WKWebView, start task: WKURLSchemeTask) {
    guard let url = task.request.url, let res = Bundle.main.resourceURL else { return }
    let web = url.path.hasPrefix("/web/")
    let dir = res.appendingPathComponent(web ? "web" : "onboarding").standardizedFileURL
    let file = dir.appendingPathComponent(web ? String(url.path.dropFirst(4)) : url.path).standardizedFileURL
    guard file.path.hasPrefix(dir.path + "/"), let data = FileManager.default.contents(atPath: file.path) else {
      task.didFailWithError(URLError(.fileDoesNotExist)); return
    }
    task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type": Self.types[file.pathExtension] ?? "application/octet-stream"])!)
    task.didReceive(data); task.didFinish()
  }
  func webView(_ w: WKWebView, stop task: WKURLSchemeTask) {}
}

// ---- Running commands for the checks: in a login shell, so the person's PATH applies ----------------------------

enum Shell {
  static func quote(_ s: String) -> String { "'" + s.replacingOccurrences(of: "'", with: "'\\''") + "'" }

  /// A program and its arguments, found on the login PATH. No shell parsing of the arguments.
  static func argv(_ a: [String], in dir: String = NSHomeDirectory(), timeout: Double = 60) async -> (code: Int32, out: String) {
    await run("/bin/zsh", ["-lc", "exec \"$@\" 2>&1", "of"] + a, in: dir, timeout: timeout)
  }
  /// Starts a program and does not wait for it (a sign-in that finishes in the browser).
  static func detach(_ a: [String]) {
    let p = Process(); p.executableURL = URL(fileURLWithPath: "/bin/zsh"); p.arguments = ["-lc", "exec \"$@\"", "of"] + a
    p.standardOutput = FileHandle.nullDevice; p.standardError = FileHandle.nullDevice; p.standardInput = FileHandle.nullDevice
    try? p.run()
  }
  /// A program at a known path, no shell. Its folder is put first on PATH (an npm install of claude finds its `node` there),
  /// and `env` is added to what the app has.
  static func exec(_ path: String, _ args: [String], env: [String: String] = [:], timeout: Double = 30) async -> (code: Int32, out: String) {
    await run(path, args, env: environment(for: path, env), timeout: timeout)
  }
  /// Starts a program at a known path and tells what became of it: its exit code, its output, the seconds it ran and whether
  /// it was ended for running past `timeout`. `onOutput` hears everything printed so far each time more comes in.
  /// The process comes back so the caller can end it.
  static func spawn(_ path: String, _ args: [String], env: [String: String] = [:], timeout: Double, onOutput: @escaping @Sendable (String) -> Void = { _ in },
                    done: @escaping @Sendable (Int32, String, Double, Bool) -> Void) -> Process? {
    let p = Process(), out = Pipe(), t0 = Date(), flag = TimedOut(), said = Buffer()
    p.executableURL = URL(fileURLWithPath: path); p.arguments = args
    p.environment = environment(for: path, env)
    p.standardOutput = out; p.standardError = out; p.standardInput = FileHandle.nullDevice
    out.fileHandleForReading.readabilityHandler = { h in
      let d = h.availableData
      if !d.isEmpty { onOutput(said.add(String(decoding: d, as: UTF8.self))) }
    }
    p.terminationHandler = { p in
      out.fileHandleForReading.readabilityHandler = nil
      let rest = String(decoding: out.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
      if !rest.isEmpty { onOutput(said.add(rest)) }
      done(p.terminationStatus, said.text, Date().timeIntervalSince(t0), flag.on)
    }
    do { try p.run() } catch { out.fileHandleForReading.readabilityHandler = nil; done(127, error.localizedDescription, 0, false); return nil }
    let kill = DispatchWorkItem { if p.isRunning { flag.on = true; p.terminate() } }
    DispatchQueue.global().asyncAfter(deadline: .now() + timeout, execute: kill)
    return p
  }
  static func environment(for path: String, _ extra: [String: String]) -> [String: String] {
    var e = ProcessInfo.processInfo.environment
    let dir = (path as NSString).deletingLastPathComponent
    e["PATH"] = ([dir] + (e["PATH"] ?? "").split(separator: ":").map(String.init) + ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"]).joined(separator: ":")
    return e.merging(extra) { _, new in new }
  }
  /// A command line the person wrote (the engine command in Settings).
  static func line(_ cmd: String, in dir: String, timeout: Double = 60) async -> (code: Int32, out: String) {
    await run("/bin/zsh", ["-lc", "\(cmd) 2>&1"], in: dir, timeout: timeout)
  }
  /// `line`, with `env` added for this command only, and whether it was ended for running past `timeout`.
  static func lineTimed(_ cmd: String, in dir: String, env: [String: String] = [:], timeout: Double) async -> (code: Int32, out: String, timedOut: Bool) {
    await runTimed("/bin/zsh", ["-lc", "\(cmd) 2>&1"], in: dir, env: env.isEmpty ? nil : ProcessInfo.processInfo.environment.merging(env) { _, new in new }, timeout: timeout)
  }

  static func run(_ tool: String, _ args: [String], in dir: String = NSHomeDirectory(), stdin: String? = nil, env: [String: String]? = nil, timeout: Double = 60) async -> (code: Int32, out: String) {
    let r = await runTimed(tool, args, in: dir, stdin: stdin, env: env, timeout: timeout)
    return (r.code, r.out)
  }

  static func runTimed(_ tool: String, _ args: [String], in dir: String = NSHomeDirectory(), stdin: String? = nil, env: [String: String]? = nil, timeout: Double = 60) async -> (code: Int32, out: String, timedOut: Bool) {
    await withCheckedContinuation { done in
      let p = Process(), out = Pipe(), flag = TimedOut()
      p.executableURL = URL(fileURLWithPath: tool); p.arguments = args
      if let env { p.environment = env }
      p.currentDirectoryURL = URL(fileURLWithPath: (dir as NSString).expandingTildeInPath)
      p.standardOutput = out; p.standardError = out
      let input = Pipe(); p.standardInput = stdin == nil ? FileHandle.nullDevice : input
      do { try p.run() } catch { done.resume(returning: (127, error.localizedDescription, false)); return }
      if let stdin { input.fileHandleForWriting.write(Data(stdin.utf8)); try? input.fileHandleForWriting.close() }
      let kill = DispatchWorkItem { if p.isRunning { flag.on = true; p.terminate() } }
      DispatchQueue.global().asyncAfter(deadline: .now() + timeout, execute: kill)
      DispatchQueue.global().async {
        let data = out.fileHandleForReading.readDataToEndOfFile()
        p.waitUntilExit(); kill.cancel()
        done.resume(returning: (p.terminationStatus, String(decoding: data, as: UTF8.self), flag.on))
      }
    }
  }
}

/// What the Claude card remembers between reads. The sign-in's exit comes on another thread, so it sits behind a lock.
final class ClaudeBox: @unchecked Sendable {
  private let lock = NSLock()
  private var _path: String?, _error: String?, _how = "", _pending: String?, _passed = Set<String>(), _noCheck = false
  private var _env: [String: String]?, _proc: Process?, _gen = 0, _running = false, _url: String?
  var path: String? { lock.lock(); defer { lock.unlock() }; return _path }
  var loginError: String? { lock.lock(); defer { lock.unlock() }; return _error }
  var how: String { lock.lock(); defer { lock.unlock() }; return _how }
  var pending: String? { lock.lock(); defer { lock.unlock() }; return _pending }
  var noCheck: Bool { lock.lock(); defer { lock.unlock() }; return _noCheck }
  var shellEnv: [String: String]? { lock.lock(); defer { lock.unlock() }; return _env }
  /// The address `auth login` printed, while it is still running.
  var runningLoginURL: String? { lock.lock(); defer { lock.unlock() }; return _running ? _url : nil }
  func passed(_ key: String) -> Bool { lock.lock(); defer { lock.unlock() }; return _passed.contains(key) }
  func setPath(_ p: String?) { lock.lock(); defer { lock.unlock() }; _path = p }
  func setLoginError(_ e: String?) { lock.lock(); defer { lock.unlock() }; _error = e }
  func setHow(_ h: String) { lock.lock(); defer { lock.unlock() }; _how = h }
  func setPending(_ k: String) { lock.lock(); defer { lock.unlock() }; _pending = k }
  func setNoCheck(_ v: Bool) { lock.lock(); defer { lock.unlock() }; _noCheck = v }
  func setShellEnv(_ e: [String: String]) { lock.lock(); defer { lock.unlock() }; _env = e }
  /// A pass lasts for the app session: the same path and way of signing in is not asked again.
  func setPassed(_ k: String) { lock.lock(); defer { lock.unlock() }; _passed.insert(k) }
  /// The menu says Claude is not signed in: no green card from before may stand.
  func clearPassed() { lock.lock(); defer { lock.unlock() }; _passed = [] }
  /// A new sign-in begins: the one under way ends (its end is not reported), and what the last one left is forgotten.
  func beginLogin() -> Int {
    lock.lock(); defer { lock.unlock() }
    _gen += 1; _error = nil; _url = nil; _running = true
    if let p = _proc, p.isRunning { p.terminate() }
    _proc = nil
    return _gen
  }
  func setLoginProc(_ p: Process?, _ gen: Int) { lock.lock(); defer { lock.unlock() }; if gen == _gen { _proc = p } else { p?.terminate() } }
  func setLoginURL(_ u: String, _ gen: Int) { lock.lock(); defer { lock.unlock() }; if gen == _gen, _url == nil { _url = u } }
  /// This sign-in ended. False when a newer one has taken its place.
  func endLogin(_ gen: Int) -> Bool { lock.lock(); defer { lock.unlock() }; guard gen == _gen else { return false }; _running = false; _proc = nil; return true }
}

/// Output gathered from another thread.
final class Buffer: @unchecked Sendable {
  private let lock = NSLock(); private var s = ""
  func add(_ t: String) -> String { lock.lock(); defer { lock.unlock() }; s += t; return s }
  var text: String { lock.lock(); defer { lock.unlock() }; return s }
}

/// Set by the timer that ends a program, read after the program has exited.
final class TimedOut: @unchecked Sendable { var on = false }
