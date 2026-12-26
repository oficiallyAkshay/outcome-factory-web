// A message the app shows on its own. It never waits for the click: runModal called from the main queue holds every
// later block of that queue, and the restart of a crashed engine is one of them (live, 2026-12-26: 5.5 hours).
import Cocoa

final class Notice: NSObject {
  /// The notices on screen, kept until a button is pressed.
  private(set) static var open: [Notice] = []
  let alert: NSAlert
  private let first: () -> Void

  private init(_ alert: NSAlert, _ first: @escaping () -> Void) { self.alert = alert; self.first = first }

  /// Shows the alert and returns at once. `first` runs when its first button is pressed; every button closes it.
  static func show(_ alert: NSAlert, first: @escaping () -> Void = {}) {
    let n = Notice(alert, first)
    if alert.buttons.isEmpty { alert.addButton(withTitle: "OK") }
    for (i, b) in alert.buttons.enumerated() { b.tag = i; b.target = n; b.action = #selector(pressed(_:)) }
    alert.layout()
    let w = alert.window
    w.level = .floating
    w.isReleasedWhenClosed = false
    (w as? NSPanel)?.hidesOnDeactivate = false // it stays in view when another app comes to the front
    open.append(n)
    w.center()
    w.makeKeyAndOrderFront(nil)
  }

  @objc private func pressed(_ b: NSButton) {
    alert.window.orderOut(nil)
    Notice.open.removeAll { $0 === self }
    if b.tag == 0 { first() }
  }
}
