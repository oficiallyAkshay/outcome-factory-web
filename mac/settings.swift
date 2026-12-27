// Settings: what is stored, and the Settings window (Engine, Notifications, Privacy and updates).
import Cocoa

enum Settings {
  static let d = CleanData.defaults ?? UserDefaults.standard
  static func register() {
    var defaults: [String: Any] = [
      "port": Int(ProcessInfo.processInfo.environment["OF_PORT"] ?? "") ?? 7420,
      "startEngine": true,
      "engineCommand": "", // empty: use the engine inside the app
      "engineFolder": NSHomeDirectory(),
      "onboarded": false,
      // Both opt-ins start off: onboarding pre-selects them, and the person confirms there.
      "metrics.enabled": false,
      "updates.enabled": true, // owner: the app keeps itself and the engine updated; the person can turn it off
      // Turned on once the PostHog watcher outcome is live: the fault notice then says a fix is under way.
      "faults.watcherLive": false,
      // The hidden window sleeps: the page stops reading and drawing while the window is minimized, covered or on another Space.
      // Ships off; `defaults write <bundle id> window.sleeps -bool true` turns it on.
      "window.sleeps": false,
      // Ships off: the menu bar and the notices read closed tickets as short rows (GET /api/tickets?closed=short).
      "window.shortClosed": false,
    ]
    for k in NoteKind.allCases { defaults[k.setting] = true }
    d.register(defaults: defaults)
  }
  static var port: Int { d.integer(forKey: "port") }
  static var startEngine: Bool { d.bool(forKey: "startEngine") }
  static var engineCommand: String { d.string(forKey: "engineCommand") ?? "" }
  static var engineFolder: String { d.string(forKey: "engineFolder") ?? NSHomeDirectory() }
  static var configPath: String { ((engineFolder as NSString).expandingTildeInPath as NSString).appendingPathComponent("outcome-factory.json") }
  static var base: URL { URL(string: "http://127.0.0.1:\(port)/")! }
  static var onboarded: Bool { d.bool(forKey: "onboarded") }
  static func notify(_ k: NoteKind) -> Bool { d.bool(forKey: k.setting) }
  static var shortClosed: Bool { d.bool(forKey: "window.shortClosed") }
  static var metrics: Bool { d.bool(forKey: "metrics.enabled") }
  static var updates: Bool { d.bool(forKey: "updates.enabled") }
  static var windowSleeps: Bool { d.bool(forKey: "window.sleeps") }
  /// Always update automatically: an installed update restarts the app at once, with no prompt (Settings turns it off).
  static var autoRestart: Bool { d.bool(forKey: "update.autoRestart") }
  /// The size of the app's pages (Cmd plus, minus and zero), kept between launches.
  static var pageZoom: Double { PageZoom.saved(d.object(forKey: PageZoom.key) as? Double) }
  /// Turns automatic updates on or off, here and in the running engine (it keeps its own switch for this run).
  static func setUpdates(_ on: Bool) { d.set(on, forKey: "updates.enabled"); EngineUpdate.setAuto(on) }
}

final class SettingsWindow: NSWindowController {
  let port = NSTextField(), command = NSTextField(), folder = NSTextField()
  let start = NSButton(checkboxWithTitle: "Keep Outcome Factory running", target: nil, action: nil)
  let notes = NoteKind.allCases.map { NSButton(checkboxWithTitle: $0.label, target: nil, action: nil) }
  let notesState = NSTextField(wrappingLabelWithString: "")
  let metrics = NSButton(checkboxWithTitle: "Send anonymized usage metrics", target: nil, action: nil)
  let sendsTo = NSTextField(wrappingLabelWithString: "")
  let updates = NSButton(checkboxWithTitle: "Install updates automatically", target: nil, action: nil)
  let updateState = NSTextField(labelWithString: "")
  let permsBox = NSStackView()
  let perms = Permissions()
  var permItems: [[String: Any]] = []
  var onSave: (() -> Void)?
  var onOnboarding: (() -> Void)?
  var onReplay: (() -> Void)?
  weak var updater: Updater?
  weak var notifier: Notifier?

  convenience init() {
    let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 560, height: 440), styleMask: [.titled, .closable], backing: .buffered, defer: false)
    w.title = "Outcome Factory Settings"
    self.init(window: w)
    for f in [port, command, folder] { f.font = .monospacedSystemFont(ofSize: 12, weight: .regular) }
    command.placeholderString = "outcome-factory serve"
    folder.placeholderString = "The folder that holds outcome-factory.json"

    func label(_ s: String) -> NSTextField { NSTextField(labelWithString: s) }
    func small(_ s: String) -> NSTextField { let t = NSTextField(wrappingLabelWithString: s); t.font = .systemFont(ofSize: 11); t.textColor = .secondaryLabelColor; t.preferredMaxLayoutWidth = 380; return t }
    func grid(_ rows: [[NSView]]) -> NSGridView {
      let g = NSGridView(views: rows); g.column(at: 0).xPlacement = .trailing; g.rowSpacing = 10; g.columnSpacing = 10; g.column(at: 1).width = 380; return g
    }
    let reopen = NSButton(title: "Open the Setup Guide…", target: self, action: #selector(openOnboarding))
    let replay = NSButton(title: "Replay the introduction", target: self, action: #selector(replayIntroduction))
    let engine = grid([[label("Port to start on"), port], [label("Start command"), command], [label("Run in folder"), folder], [NSView(), start], [NSView(), reopen], [NSView(), replay]])

    let allow = NSButton(title: "Allow in macOS…", target: self, action: #selector(askNotifications))
    let notify = grid([[label("Notify when")]] + notes.map { [NSView(), $0] } + [[NSView(), notesState], [NSView(), allow]])
    notify.cell(atColumnIndex: 0, rowIndex: 0).xPlacement = .trailing

    let check = NSButton(title: "Check Now", target: self, action: #selector(checkNow))
    let privacy = grid([
      [label("Usage"), metrics],
      [NSView(), small("Counts and timings only: tickets, runs, durations, failures by kind, app and macOS versions, the tracker and coding agent you use, your chip and memory, and a random install ID. Never ticket text, repository names, people, keys or paths.")],
      [label("Sent to"), sendsTo],
      [label("Updates"), updates],
      [NSView(), small("Checks every 5 minutes and installs Outcome Factory updates on its own. Running work keeps going. Turned off, the app tells you when an update is ready.")],
      [NSView(), NSStackView(views: [check, updateState])],
    ])

    permsBox.orientation = .vertical; permsBox.alignment = .leading; permsBox.spacing = 12
    let tabs = NSTabView()
    for (t, v) in [("General", engine), ("Notifications", notify), ("Privacy and Updates", privacy), ("Permissions", permsBox)] {
      let i = NSTabViewItem(identifier: t); i.label = t
      let box = NSStackView(views: [v]); box.alignment = .top; box.edgeInsets = NSEdgeInsets(top: 16, left: 12, bottom: 12, right: 12)
      i.view = box; tabs.addTabViewItem(i)
    }
    let save = NSButton(title: "Save", target: self, action: #selector(saveAndClose)); save.keyEquivalent = "\r"
    let stack = NSStackView(views: [tabs, save]); stack.orientation = .vertical; stack.alignment = .trailing; stack.spacing = 12
    stack.edgeInsets = NSEdgeInsets(top: 12, left: 16, bottom: 16, right: 16)
    tabs.widthAnchor.constraint(equalTo: stack.widthAnchor, constant: -32).isActive = true
    w.contentView = stack
  }

  func open(tab: Int = 0) {
    port.stringValue = String(Settings.port)
    command.stringValue = Settings.engineCommand
    folder.stringValue = Settings.engineFolder
    start.state = Settings.startEngine ? .on : .off
    for (b, k) in zip(notes, NoteKind.allCases) { b.state = Settings.notify(k) ? .on : .off }
    metrics.state = Settings.metrics ? .on : .off
    sendsTo.stringValue = Usage.sendsNowhere ? "Nowhere: this build has no PostHog key, so nothing is sent." : "PostHog (\(URL(string: Usage.host)?.host ?? Usage.host)), as anonymous events with no person profile and no location."
    sendsTo.font = .systemFont(ofSize: 11); sendsTo.textColor = .secondaryLabelColor; sendsTo.preferredMaxLayoutWidth = 380
    updates.state = Settings.updates ? .on : .off
    updateState.stringValue = "Version \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")"
    notifier?.allowed { [weak self] ok in self?.notesState.stringValue = ok ? "" : "macOS does not let Outcome Factory show notifications yet." }
    refreshPermissions()
    (window?.contentView?.subviews.first as? NSTabView)?.selectTabViewItem(at: tab)
    window?.center(); showWindow(nil); window?.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true)
  }

  /// One row for each macOS permission: its name, why, its state, and one button.
  func refreshPermissions() {
    Task { @MainActor in
      permItems = await perms.states()
      for v in permsBox.arrangedSubviews { permsBox.removeArrangedSubview(v); v.removeFromSuperview() }
      for (i, it) in permItems.enumerated() {
        let name = NSTextField(labelWithString: it["name"] as? String ?? ""); name.font = .boldSystemFont(ofSize: 12)
        let why = NSTextField(wrappingLabelWithString: it["why"] as? String ?? ""); why.font = .systemFont(ofSize: 11); why.textColor = .secondaryLabelColor; why.preferredMaxLayoutWidth = 330
        let state = it["state"] as? String ?? ""
        let line = NSTextField(wrappingLabelWithString: it["line"] as? String ?? ""); line.font = .systemFont(ofSize: 11); line.preferredMaxLayoutWidth = 330
        line.textColor = state == "ok" ? .systemGreen : state == "denied" ? .systemRed : state == "unneeded" ? .secondaryLabelColor : .labelColor
        let text = NSStackView(views: [name, why, line]); text.orientation = .vertical; text.alignment = .leading; text.spacing = 2
        var views: [NSView] = [text]
        if let a = it["action"] as? [String: String], let label = a["label"] {
          let b = NSButton(title: label, target: self, action: #selector(permissionClicked(_:))); b.tag = i
          views.append(b)
        }
        let row = NSStackView(views: views); row.orientation = .horizontal; row.alignment = .top; row.spacing = 12
        permsBox.addArrangedSubview(row)
      }
    }
  }

  @objc func permissionClicked(_ b: NSButton) {
    guard permItems.indices.contains(b.tag), let id = (permItems[b.tag]["id"] as? String).flatMap(PermissionId.init(rawValue:)),
          let op = (permItems[b.tag]["action"] as? [String: String])?["op"] else { return }
    Task { @MainActor in
      if op == "permissionAsk" { _ = await perms.ask(id) } else { perms.fix(id) }
      refreshPermissions()
    }
  }

  @objc func openOnboarding() { close(); onOnboarding?() }
  @objc func replayIntroduction() { close(); onReplay?() }
  @objc func askNotifications() { notifier?.ask { [weak self] ok in self?.notesState.stringValue = ok ? "Allowed." : "Turn them on in System Settings › Notifications › Outcome Factory." } }
  @objc func checkNow() { updater?.checkNow() }

  @objc func saveAndClose() {
    if let p = Int(port.stringValue), (1...65535).contains(p) {
      // An engine that starts later listens where its own settings say, so keep them the same. One already running is not touched.
      if p != Settings.port { AppDelegate.setConfigPort(p) }
      Settings.d.set(p, forKey: "port")
    }
    Settings.d.set(command.stringValue, forKey: "engineCommand")
    Settings.d.set(folder.stringValue, forKey: "engineFolder")
    Settings.d.set(start.state == .on, forKey: "startEngine")
    for (b, k) in zip(notes, NoteKind.allCases) { Settings.d.set(b.state == .on, forKey: k.setting) }
    Usage.setMetrics(metrics.state == .on)
    if (updates.state == .on) != Settings.updates { Settings.setUpdates(updates.state == .on) }
    close(); onSave?()
  }
}
