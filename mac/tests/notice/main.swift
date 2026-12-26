// A notice on screen holds nothing: a block queued after it (the restart of a crashed engine) runs before any click.
import Cocoa

func fail(_ why: String) -> Never { print("FAIL: \(why)"); exit(1) }
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
// Off the main thread, so a held main queue fails the check and does not hang it.
let ran = DispatchSemaphore(value: 0)
Thread.detachNewThread { if ran.wait(timeout: .now() + 4) == .timedOut { fail("a notice on screen held the main queue: the engine restart never ran") } }

// A second in, once the app has finished launching: before that a block of the main queue is no nested one.
DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
  var pressed = 0
  let a = NSAlert(); a.messageText = "Something went wrong."
  a.addButton(withTitle: "Send report"); a.addButton(withTitle: "Not now")
  DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
    ran.signal()
    guard Notice.open.count == 1, a.window.isVisible else { fail("the notice is not on screen while the queue runs") }
    a.buttons[0].performClick(nil)
    guard pressed == 1, Notice.open.isEmpty, !a.window.isVisible else { fail("the first button does not act once and close the notice") }
    let b = NSAlert(); b.messageText = "Something went wrong."
    b.addButton(withTitle: "Send report"); b.addButton(withTitle: "Not now")
    Notice.show(b) { pressed += 1 }
    b.buttons[1].performClick(nil)
    guard pressed == 1, Notice.open.isEmpty, !b.window.isVisible else { fail("the second button does not only close the notice") }
    let c = NSAlert(); c.messageText = "One button, added by the system"
    Notice.show(c)
    guard let ok = c.buttons.first else { fail("a notice with no button of its own has no OK") }
    ok.performClick(nil)
    guard Notice.open.isEmpty, !c.window.isVisible else { fail("OK does not close the notice") }
    print("notice: the main queue runs while a notice is on screen"); exit(0)
  }
  Notice.show(a) { pressed += 1 }
}
app.run()
