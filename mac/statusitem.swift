// The menu bar item: the engine state, the counts, the questions that wait for you, and the actions
// (open the app, pause or resume the engine, open a ticket). The mark's rings are lane meters; the number beside it is the
// count of questions (in ember) when any wait, else the count of running jobs.
import Cocoa

final class StatusItem: NSObject, NSMenuDelegate {
  let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
  let menu = NSMenu()
  weak var app: AppDelegate?
  private(set) var board = Board(Snapshot())
  private var shown = false
  private var retries = RetryGate()
  /// One line when the app gave up restarting an engine that runs but does not answer (Unanswered.menuLine).
  var stuck: String? { didSet { if stuck != oldValue, menu.highlightedItem == nil { rebuild() } } }
  static let ember = NSColor(srgbRed: 0.878, green: 0.643, blue: 0.345, alpha: 1) // --acc in web/app.css

  init(app: AppDelegate) {
    self.app = app
    super.init()
    item.button?.image = Mark.templateImage()
    item.button?.imagePosition = .imageLeading
    item.button?.toolTip = "Outcome Factory"
    menu.delegate = self
    menu.autoenablesItems = false
    item.menu = menu
    rebuild()
  }

  /// Shows a read's board, worked out off the main thread. An unchanged board changes nothing: no new title, no new menu.
  func show(_ b: Board) {
    // The engine says Claude is not signed in: a green card from before must not stand, so the next read asks again.
    if b.claudeAlarm != nil { Onboarding.claudeBox.clearPassed() }
    guard b != board || !shown else { return }
    board = b; shown = true
    item.button?.image = Mark.templateImage(down: b.state == .down)
    let q = board.questions.count
    // Urgent fixes: a bolt and their count in the accent, with the question count after it when any wait; the Dock badge says the same count.
    let u = board.urgent.count
    app?.setDockBadge(u > 0 ? "\(u)" : nil)
    if u > 0 {
      let t = NSMutableAttributedString(string: " ⚡\(u)", attributes: [.foregroundColor: Self.ember, .font: NSFont.monospacedDigitSystemFont(ofSize: 13, weight: .semibold)])
      if q > 0 { t.append(NSAttributedString(string: " \(q)", attributes: [.foregroundColor: NSColor.labelColor, .font: NSFont.monospacedDigitSystemFont(ofSize: 13, weight: .regular)])) }
      item.button?.attributedTitle = t
    } else if q > 0 {
      item.button?.attributedTitle = NSAttributedString(string: " \(q)", attributes: [.foregroundColor: Self.ember, .font: NSFont.monospacedDigitSystemFont(ofSize: 13, weight: .semibold)])
    } else {
      item.button?.attributedTitle = NSAttributedString(string: board.runningOutcomes > 0 ? " \(board.runningOutcomes)" : "", attributes: [.font: NSFont.monospacedDigitSystemFont(ofSize: 13, weight: .regular)])
    }
    let ug = board.urgentLine.isEmpty ? "" : ". \(board.urgentLine)"
    item.button?.toolTip = "Outcome Factory: \(board.stateLine)\(ug)"
    item.button?.setAccessibilityLabel("Outcome Factory, \(board.stateLine)\(ug)")
    if menu.highlightedItem == nil { rebuild() }
  }

  func menuWillOpen(_ m: NSMenu) { rebuild() }

  private func info(_ title: String, bold: Bool = false, color: NSColor? = nil) -> NSMenuItem {
    let i = NSMenuItem(title: title, action: nil, keyEquivalent: "")
    var attrs: [NSAttributedString.Key: Any] = [.font: bold ? NSFont.menuFont(ofSize: 13).withWeight(.semibold) : NSFont.menuFont(ofSize: 12)]
    attrs[.foregroundColor] = color ?? (bold ? NSColor.labelColor : NSColor.secondaryLabelColor)
    i.attributedTitle = NSAttributedString(string: title, attributes: attrs)
    i.isEnabled = false
    return i
  }
  private func action(_ title: String, _ sel: Selector, _ key: String = "", rep: Any? = nil) -> NSMenuItem {
    let i = NSMenuItem(title: title, action: sel, keyEquivalent: key); i.target = self; i.representedObject = rep; return i
  }

  func rebuild() {
    menu.removeAllItems()
    let b = board
    let dot = b.state == .down ? NSColor.systemRed : b.state == .waiting ? Self.ember : b.state == .paused ? NSColor.secondaryLabelColor : NSColor.systemGreen
    let head = info(b.stateLine, bold: true)
    head.image = NSImage(size: NSSize(width: 8, height: 8), flipped: false) { r in dot.setFill(); NSBezierPath(ovalIn: r).fill(); return true }
    menu.addItem(head)
    if b.state == .down { menu.addItem(info(b.errorCode != nil ? "It said: \(b.errorReason ?? "no reason given")" : stuck ?? "Not answering at 127.0.0.1:\(Settings.port)")) } else { menu.addItem(info(b.countsLine)) }

    // The urgent fixes: each one a line that opens its ticket; the count above is on every view of the app through the bar's meter.
    if !b.urgent.isEmpty {
      menu.addItem(.separator())
      menu.addItem(info(b.urgentLine, bold: true, color: Self.ember))
      for t in b.urgent.prefix(6) {
        let title = t.title.range(of: #"\s*\[[^\]]*\]\s*$"#, options: .regularExpression).map { t.title.replacingCharacters(in: $0, with: "") } ?? t.title
        let i = action("\(t.id)  \(title.count > 60 ? String(title.prefix(59)) + "…" : title)", #selector(openUrgent(_:)), rep: t.id)
        i.toolTip = t.stage == "running" ? "Running now" : "Starts next"
        menu.addItem(i)
      }
      if b.urgent.count > 6 { menu.addItem(info("\(b.urgent.count - 6) more urgent fixes")) }
    }

    // A run held because Claude is not signed in says so here, with the way to fix it (the Claude card in the setup guide).
    retries.keep(only: Set(b.retryable.map(\.key)))
    for a in b.retryable {
      menu.addItem(.separator())
      menu.addItem(info(a.text, color: Self.ember))
      if let err = retries.errors[a.key] { menu.addItem(info(err, color: Self.ember)) }
      let t = action(retries.inFlight.contains(a.key) ? "Trying again…" : "Try again", #selector(tryAgain(_:)), rep: a.key)
      t.isEnabled = !retries.inFlight.contains(a.key)
      menu.addItem(t)
    }
    if let alarm = b.claudeAlarm, !b.retryable.contains(where: { $0.text == alarm }) {
      menu.addItem(.separator())
      menu.addItem(info(alarm, color: Self.ember))
      menu.addItem(action("Sign in to Claude…", #selector(openClaudeSignIn)))
    }

    if b.ticketsCut {
      menu.addItem(.separator())
      menu.addItem(info("The ticket list is cut at 20,000: the counts here are not whole.", color: Self.ember))
    }

    if !b.questions.isEmpty {
      menu.addItem(.separator())
      for q in b.questions.prefix(6) {
        let text = q.text.isEmpty ? q.title : q.text
        let i = action("\(q.ticket)  \(text.count > 60 ? String(text.prefix(59)) + "…" : text)", #selector(openQuestion(_:)), rep: q.ticket)
        i.toolTip = text
        menu.addItem(i)
      }
      if b.questions.count > 6 { menu.addItem(action("\(b.questions.count - 6) more in Needs you…", #selector(openNeeds))) }
    }

    menu.addItem(.separator())
    menu.addItem(action("Open Outcome Factory", #selector(openApp), "o"))
    let pause = action(b.state == .paused ? "Resume All" : "Pause All", #selector(togglePause))
    pause.isEnabled = b.state != .down || FileManager.default.fileExists(atPath: Settings.configPath)
    menu.addItem(pause)
    menu.addItem(action("Open a ticket…", #selector(openTicket), "t"))
    let go = NSMenuItem(title: "Go To", action: nil, keyEquivalent: ""); go.submenu = NSMenu(title: "Go To")
    for (t, v) in [("Home", "home"), ("Graph", "graph"), ("Learning", "learning")] {
      go.submenu!.addItem(action(t, #selector(goTo(_:)), rep: v))
    }
    menu.addItem(go)
    menu.addItem(.separator())
    menu.addItem(action("Settings…", #selector(openSettings), ","))
    menu.addItem(action("Setup Guide…", #selector(openGuide)))
    menu.addItem(action("Check for Updates…", #selector(checkUpdates)))
    let quit = NSMenuItem(title: "Quit Outcome Factory", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    menu.addItem(quit)
  }

  @objc func openApp() { app?.showWindow() }
  @objc func openUrgent(_ i: NSMenuItem) { if let id = i.representedObject as? String { app?.openRoute(Route.ticket(id)) } }
  @objc func openNeeds() { app?.openRoute("#/needs") }
  @objc func openQuestion(_ i: NSMenuItem) { if let id = i.representedObject as? String { app?.openRoute(Route.needs(id)) } }
  @objc func goTo(_ i: NSMenuItem) { if let v = i.representedObject as? String { app?.showWindow(); app?.js("window.of?.view('\(v)')") } }
  @objc func openSettings() { app?.openSettings() }
  @objc func checkUpdates() { app?.checkForUpdates() }
  @objc func openGuide() { app?.onboarding.open() }
  @objc func tryAgain(_ i: NSMenuItem) {
    guard let key = i.representedObject as? String, retries.begin(key) else { return }
    Task { @MainActor in
      let err = await app?.monitor.retryAlarm(key)
      retries.finish(key, error: err)
      if menu.highlightedItem == nil { rebuild() }
      app?.monitor.read()
    }
  }
  @objc func openClaudeSignIn() { app?.onboarding.open(step: "connect") }

  @objc func togglePause() {
    let to = board.state != .paused
    Usage.track(to ? "engine_paused" : "engine_resumed")
    Task { @MainActor in
      if let err = await app?.monitor.setPaused(to) {
        AppFaults.shared.report("shown", .swift(#fileID, #line, #function, type: "StatusItem"))
        let a = NSAlert(); a.messageText = to ? "Could not pause Outcome Factory" : "Could not resume Outcome Factory"; a.informativeText = err; Notice.show(a)
      }
      app?.monitor.read()
    }
  }

  @objc func openTicket() {
    let a = NSAlert()
    a.messageText = "Open a ticket"
    a.informativeText = "Type a ticket ID, like OF-12, or paste its tracker link."
    let f = NSTextField(frame: NSRect(x: 0, y: 0, width: 260, height: 24)); f.placeholderString = "OF-12"
    a.accessoryView = f
    a.addButton(withTitle: "Open"); a.addButton(withTitle: "Cancel")
    NSApp.activate(ignoringOtherApps: true)
    a.window.initialFirstResponder = f
    guard a.runModal() == .alertFirstButtonReturn else { return }
    if let id = Route.ticketId(fromInput: f.stringValue) { app?.openRoute(Route.ticket(id)) }
    else { NSSound.beep() }
  }
}

extension NSFont {
  func withWeight(_ w: NSFont.Weight) -> NSFont { NSFont.systemFont(ofSize: pointSize, weight: w) }
}
