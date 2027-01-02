// The downloaded front end: <Application Support>/Outcome Factory/web/<build> folders, and web/current pointing at the one
// to show. The copy inside the app stays as the fallback. Releases sit beside the engine's, tagged page-<build>.
import Foundation
import CryptoKit

enum PageStore {
  static var home: String { (NSHomeDirectory() as NSString).appendingPathComponent("Library/Application Support/Outcome Factory/web") }
  static var current: String { home + "/current" }
  static var bundled: URL? { Bundle.main.resourceURL?.appendingPathComponent("web").standardizedFileURL }

  static func info(_ dir: String) -> PageInfo? {
    guard FileManager.default.fileExists(atPath: dir + "/index.html") else { return nil }
    return FileManager.default.contents(atPath: dir + "/page.json").flatMap { PageInfo($0) }
  }

  /// The build that did not come up, so it is not shown again. A newer release is tried as usual.
  static var failed: String? {
    get { Settings.d.string(forKey: "page.failed") }
    set { Settings.d.set(newValue, forKey: "page.failed") }
  }

  /// A local dev copy whose source folder is gone is dropped, so no leftover link outranks every release.
  private static func dropGoneDev() {
    if PageDist.dropGoneDev(home: home) { Update.log("page: the dev copy's folder is gone, so the released page shows again") }
  }

  /// The folder to serve, resolved to the version folder so one page load never mixes two versions.
  static func dir() -> (url: URL, downloaded: String?)? {
    dropGoneDev()
    let real = URL(fileURLWithPath: current).resolvingSymlinksInPath().standardizedFileURL
    if let d = info(real.path), PageDist.useDownloaded(d, bundled: bundled.flatMap { info($0.path) }, engine: Runtime.gateVersion, failed: failed) {
      return (real, d.build)
    }
    return bundled.map { ($0, nil) }
  }

  /// The front end in use: the downloaded one, or the one inside the app, whichever is newer.
  static var have: PageInfo? {
    [info(current), bundled.flatMap { info($0.path) }].compactMap { $0 }.max { !PageDist.isNewer($0.build, than: $1.build) && $0.build != $1.build }
  }

  /// The newest page release, when it is newer than the page in use and was not the one that failed to load.
  private static func candidate(fetch: (URL) -> Data?, retryFailed: Bool = false) -> (build: String, info: URL, archive: URL)? {
    guard !Runtime.engineRepo.isEmpty,
          let url = URL(string: "https://api.github.com/repos/\(Runtime.engineRepo)/releases?per_page=100"),
          let list = fetch(url),
          let releases = (try? JSONSerialization.jsonObject(with: list)) as? [[String: Any]],
          let found = PageDist.newest(releases) else { return nil }
    dropGoneDev()
    let have = [info(current), bundled.flatMap { info($0.path) }].compactMap { $0?.build }
    guard retryFailed || found.build != failed, have.allSatisfy({ PageDist.isNewer(found.build, than: $0) }) else { return nil }
    return found
  }

  /// A newer front end this engine can show, or nil. Installs nothing.
  static func available(fetch: (URL) -> Data?) -> PageInfo? {
    guard let found = candidate(fetch: fetch), let meta = fetch(found.info).flatMap({ PageInfo($0) }), meta.build == found.build,
          PageDist.engine(Runtime.gateVersion, meets: meta.minEngineApi) else { return nil }
    return meta
  }

  /// Why the last page release failed or was refused, for the update notice; the updater takes it once.
  static var refused: String?

  /// Fetches the newest front-end release and switches `current` to it. True when it did. `archive` downloads the
  /// archive itself (the update window shows its progress); it is `fetch` when not given.
  /// A build that fails to download, verify or install is remembered in `failed` and skipped until a newer build is out;
  /// `retryFailed` (Install now) tries it again. A good install clears it.
  static func update(fetch: (URL) -> Data?, archive get: ((URL) -> Data?)? = nil, retryFailed: Bool = false) -> Bool {
    guard let found = candidate(fetch: fetch, retryFailed: retryFailed) else { return false }
    func fail(_ why: String, notice: String) -> Bool {
      Update.log("page \(found.build): \(why)"); failed = found.build; refused = notice; return false
    }
    guard let meta = fetch(found.info).flatMap({ PageInfo($0) }), meta.build == found.build, meta.sha256 != nil else {
      return fail("page.json is not readable", notice: "The new page's description is not readable.")
    }
    guard PageDist.engine(Runtime.gateVersion, meets: meta.minEngineApi) else { Update.log("page \(meta.build) needs engine \(meta.minEngineApi); waiting"); return false }
    guard let archive = get.map({ $0(found.archive) }) ?? fetch(found.archive) else {
      // A download that got no answer is passing: the build is not remembered as failed, so the next look (5 minutes) tries it again.
      Update.log("page \(found.build): the download failed"); refused = PageDist.downloadMissed; return false
    }
    if let why = PageDist.refusal(meta, archive: archive, key: Runtime.pageKey) { return fail(why, notice: PageDist.refusalNotice(why)) }
    do { try install(archive, as: meta.build) } catch { return fail(error.localizedDescription, notice: "The new page could not be installed.") }
    failed = nil
    Update.log("page \(meta.build) (\(meta.version ?? "no version")) installed")
    return true
  }

  private struct Bad: LocalizedError { let errorDescription: String? }

  static func install(_ archive: Data, as v: String) throws {
    let fm = FileManager.default
    let dest = home + "/" + v, staging = dest + ".new", tgz = dest + ".tar.gz"
    defer { try? fm.removeItem(atPath: staging); try? fm.removeItem(atPath: tgz) }
    try? fm.removeItem(atPath: staging)
    try fm.createDirectory(atPath: staging, withIntermediateDirectories: true)
    try archive.write(to: URL(fileURLWithPath: tgz))
    let tar = Process()
    tar.executableURL = URL(fileURLWithPath: "/usr/bin/tar")
    tar.arguments = ["-xzf", tgz, "-C", staging]
    try tar.run(); tar.waitForEnd()
    guard tar.terminationStatus == 0, info(staging)?.build == v else { throw Bad(errorDescription: "it did not unpack to a page with index.html") }
    // A link could point the page server outside its folder.
    for f in try fm.subpathsOfDirectory(atPath: staging) where (try? fm.destinationOfSymbolicLink(atPath: staging + "/" + f)) != nil {
      throw Bad(errorDescription: "it holds a link")
    }
    let previous = try? fm.destinationOfSymbolicLink(atPath: current)
    try? fm.removeItem(atPath: dest)
    try fm.moveItem(atPath: staging, toPath: dest)
    let link = current + ".new"
    try? fm.removeItem(atPath: link)
    try fm.createSymbolicLink(atPath: link, withDestinationPath: v)
    guard rename(link, current) == 0 else { throw Bad(errorDescription: "it could not be switched on") }
    // Keep this one and the one before it.
    for old in (try? fm.contentsOfDirectory(atPath: home)) ?? [] where PageDist.isBuild(old) && old != v && old != previous {
      try? fm.removeItem(atPath: home + "/" + old)
    }
  }
}
