// macOS notifications for the kinds in core.swift (Notes.diff picks four of them; the updater posts the update notes). A click opens the right page.
import Foundation
import UserNotifications

final class Notifier: NSObject, UNUserNotificationCenterDelegate {
  var onOpen: ((String?) -> Void)?   // the page route to open, or nil for the window as it is
  private var center: UNUserNotificationCenter { UNUserNotificationCenter.current() }

  func start() {
    center.delegate = self
    if NoteKind.allCases.contains(where: Settings.notify) { center.requestAuthorization(options: [.alert, .sound]) { _, _ in } }
  }

  func post(_ n: Note) {
    let c = UNMutableNotificationContent()
    c.title = n.title; c.body = n.body
    c.threadIdentifier = n.kind.rawValue
    if n.kind != .outcomeDone { c.sound = .default }
    c.userInfo = ["route": n.route ?? ""]
    center.add(UNNotificationRequest(identifier: n.id, content: c, trigger: nil))
  }

  /// Whether macOS lets the app show notifications at all (the person can turn them off in System Settings).
  func allowed(_ done: @escaping (Bool) -> Void) {
    center.getNotificationSettings { s in DispatchQueue.main.async { done(s.authorizationStatus == .authorized || s.authorizationStatus == .provisional) } }
  }
  func ask(_ done: @escaping (Bool) -> Void) {
    center.requestAuthorization(options: [.alert, .sound]) { ok, _ in DispatchQueue.main.async { done(ok) } }
  }

  // Show them while the app is in front too.
  func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification, withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) {
    done([.banner, .sound])
  }
  func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
    let route = r.notification.request.content.userInfo["route"] as? String
    DispatchQueue.main.async { self.onOpen?(route?.isEmpty == false ? route : nil) }
    done()
  }
}
