// The macOS permissions the app uses: each one is asked at the moment it is needed, its state is shown,
// and a denied one has a way to fix it. The words and states come from PermissionCard (core.swift).
import Cocoa
import ServiceManagement
import UserNotifications

enum PermissionId: String, CaseIterable { case notifications, files, keychain, login, automation }

final class Permissions {
  static let filesAskedKey = "permissions.filesAsked"
  private var center: UNUserNotificationCenter { UNUserNotificationCenter.current() }
  /// The folders macOS guards: reading one is what makes macOS ask.
  static let folders = ["Desktop", "Documents", "Downloads"]

  /// Every permission as a card dictionary: id, name, why, state, line, and an optional action {op, label}.
  /// Reading the state never shows a macOS prompt.
  func states() async -> [[String: Any]] {
    var out: [[String: Any]] = []
    for id in PermissionId.allCases { out.append(PermissionCard.card(id: id.rawValue, raw: await raw(id))) }
    return out
  }

  /// Asks for one permission with its own macOS prompt, then returns its new card.
  func ask(_ id: PermissionId) async -> [String: Any] {
    switch id {
    case .notifications:
      _ = try? await center.requestAuthorization(options: [.alert, .sound])
    case .files:
      Settings.d.set(true, forKey: Self.filesAskedKey)
      _ = await Task.detached { Permissions().filesRaw() }.value // the prompt waits for an answer: never on the main thread
    case .keychain:
      break // checking it is the ask
    case .login:
      try? SMAppService.mainApp.register()
      if SMAppService.mainApp.status == .requiresApproval { SMAppService.openSystemSettingsLoginItems() }
    case .automation:
      break
    }
    return PermissionCard.card(id: id.rawValue, raw: await raw(id))
  }

  /// Opens the place where the person fixes it (or, for Open at login, turns it off).
  func fix(_ id: PermissionId) {
    func open(_ s: String) { if let u = URL(string: s) { NSWorkspace.shared.open(u) } }
    switch id {
    case .notifications:
      open("x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=\(Bundle.main.bundleIdentifier ?? "dev.outcome-factory.app")")
    case .files:
      open("x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders")
    case .keychain:
      NSWorkspace.shared.open(URL(fileURLWithPath: "/System/Applications/Utilities/Keychain Access.app"))
    case .login:
      if SMAppService.mainApp.status == .enabled { try? SMAppService.mainApp.unregister() } else { SMAppService.openSystemSettingsLoginItems() }
    case .automation:
      break
    }
  }

  // ---- What each check finds ----

  func raw(_ id: PermissionId) async -> String {
    switch id {
    case .notifications:
      let s = await center.notificationSettings().authorizationStatus
      return s == .authorized || s == .provisional ? "ok" : s == .denied ? "denied" : "todo"
    case .files:
      return Settings.d.bool(forKey: Self.filesAskedKey) ? await Task.detached { Permissions().filesRaw() }.value : "todo"
    case .keychain:
      return await keychainRaw()
    case .login:
      switch SMAppService.mainApp.status {
      case .enabled: return "on"
      case .requiresApproval: return "approval"
      default: return "off"
      }
    case .automation:
      return "unneeded"
    }
  }

  /// Reads each guarded folder. A folder that is not there is fine; a refusal is "denied".
  func filesRaw() -> String {
    for f in Self.folders {
      let path = (NSHomeDirectory() as NSString).appendingPathComponent(f)
      do { _ = try FileManager.default.contentsOfDirectory(atPath: path) } catch {
        let e = error as NSError
        let posix = (e.userInfo[NSUnderlyingErrorKey] as? NSError)?.code ?? e.code
        if e.code == NSFileReadNoPermissionError || posix == Int(EPERM) || posix == Int(EACCES) { return "denied" }
      }
    }
    return "ok"
  }

  /// Writes, reads and deletes a test item in the login keychain.
  func keychainRaw() async -> String {
    let sec = "/usr/bin/security", svc = "outcome-factory", acct = "permission-check"
    let w = await Shell.run(sec, ["add-generic-password", "-U", "-s", svc, "-a", acct, "-w", "check"])
    guard w.code == 0 else { return "denied" }
    let r = await Shell.run(sec, ["find-generic-password", "-s", svc, "-a", acct, "-w"])
    _ = await Shell.run(sec, ["delete-generic-password", "-s", svc, "-a", acct])
    return r.code == 0 && r.out.trimmingCharacters(in: .whitespacesAndNewlines) == "check" ? "ok" : "denied"
  }
}

extension Onboarding {
  /// The guide's permission ops: `permissions`, `permissionAsk` and `permissionFix` (with args.id). Nil for any other op.
  func permissionOp(_ op: String, _ a: [String: Any]) async -> [String: Any]? {
    let perms = Permissions()
    switch op {
    case "permissions":
      return ["items": await perms.states()]
    case "permissionAsk", "permissionFix":
      guard let id = (a["id"] as? String).flatMap(PermissionId.init(rawValue:)) else { return ["error": "Unknown permission."] }
      if op == "permissionAsk" { return ["item": await perms.ask(id)] }
      perms.fix(id)
      return ["item": PermissionCard.card(id: id.rawValue, raw: await perms.raw(id))]
    default:
      return nil
    }
  }
}
