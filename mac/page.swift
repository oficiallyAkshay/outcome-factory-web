// The main window's page is served at of-app://app/ from the newest downloaded page (pagestore.swift), else from inside
// the app (Resources/web); its /api/ calls go to the engine. So it works whatever the engine's config says about "web". The proxy passes the event stream through as it arrives.
import Cocoa
import WebKit

final class AppPage: NSObject, WKURLSchemeHandler, URLSessionDataDelegate {
  static let scheme = "of-app"
  static let home = URL(string: "of-app://app/")!
  static let types = ["html": "text/html", "css": "text/css", "js": "text/javascript", "mjs": "text/javascript", "svg": "image/svg+xml", "json": "application/json", "png": "image/png", "jpg": "image/jpeg", "webp": "image/webp"]

  private lazy var session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: .main)
  private var live: [Int: WKURLSchemeTask] = [:]       // engine request -> page request
  private var started: Set<ObjectIdentifier> = []
  private var root: URL?                               // the folder the page now on screen came from
  private(set) var downloaded: String?                 // its build, when it is a downloaded one

  func webView(_ w: WKWebView, start task: WKURLSchemeTask) {
    guard let url = task.request.url else { return }
    if url.path.hasPrefix("/api/") { return forward(task, url) }
    // Chosen when the page itself is asked for, so a switch never mixes two versions in one load.
    if url.path == "/" || root == nil { let d = PageStore.dir(); root = d?.url; downloaded = d?.downloaded }
    guard let dir = root else { return }
    let file = dir.appendingPathComponent(url.path == "/" ? "index.html" : url.path).standardizedFileURL
    guard file.path.hasPrefix(dir.path + "/"), let data = FileManager.default.contents(atPath: file.path) else {
      task.didFailWithError(URLError(.fileDoesNotExist)); return
    }
    task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: PageCache.headers(contentType: Self.types[file.pathExtension] ?? "application/octet-stream"))!)
    task.didReceive(data); task.didFinish()
  }

  func webView(_ w: WKWebView, stop task: WKURLSchemeTask) {
    started.remove(ObjectIdentifier(task))
    for (id, t) in live where t === task { live[id] = nil; session.getAllTasks { $0.first { $0.taskIdentifier == id }?.cancel() } }
  }

  private func forward(_ task: WKURLSchemeTask, _ url: URL) {
    var c = URLComponents(url: Settings.base, resolvingAgainstBaseURL: false)!
    c.path = url.path; c.percentEncodedQuery = url.query
    var req = URLRequest(url: c.url!, timeoutInterval: url.path == "/api/stream" ? 86_400 : 30)
    req.httpMethod = task.request.httpMethod ?? "GET"
    req.cachePolicy = .reloadIgnoringLocalCacheData
    for (k, v) in task.request.allHTTPHeaderFields ?? [:] where ["content-type", "authorization", "accept"].contains(k.lowercased()) { req.setValue(v, forHTTPHeaderField: k) }
    req.engineAuth()
    if let b = task.request.httpBody { req.httpBody = b }
    else if let s = task.request.httpBodyStream { req.httpBody = Self.read(s) }
    let t = session.dataTask(with: req)
    live[t.taskIdentifier] = task
    started.insert(ObjectIdentifier(task))
    t.resume()
  }

  private static func read(_ s: InputStream) -> Data {
    s.open(); defer { s.close() }
    var d = Data(); var buf = [UInt8](repeating: 0, count: 16_384)
    while s.hasBytesAvailable { let n = s.read(&buf, maxLength: buf.count); if n <= 0 { break }; d.append(buf, count: n) }
    return d
  }

  private func page(_ t: URLSessionTask) -> WKURLSchemeTask? {
    guard let p = live[t.taskIdentifier], started.contains(ObjectIdentifier(p)) else { return nil }
    return p
  }

  func urlSession(_ s: URLSession, dataTask t: URLSessionDataTask, didReceive r: URLResponse, completionHandler done: @escaping (URLSession.ResponseDisposition) -> Void) {
    if let p = page(t), let h = r as? HTTPURLResponse, let u = p.request.url {
      var headers: [String: String] = [:]
      for (k, v) in h.allHeaderFields { if let k = k as? String, let v = v as? String, ["content-type", "x-total-count", "cache-control"].contains(k.lowercased()) { headers[k] = v } }
      p.didReceive(HTTPURLResponse(url: u, statusCode: h.statusCode, httpVersion: nil, headerFields: headers)!)
    }
    done(.allow)
  }
  func urlSession(_ s: URLSession, dataTask t: URLSessionDataTask, didReceive d: Data) { page(t)?.didReceive(d) }
  func urlSession(_ s: URLSession, task t: URLSessionTask, didCompleteWithError e: Error?) {
    if let p = page(t) { if let e { p.didFailWithError(e) } else { p.didFinish() }; started.remove(ObjectIdentifier(p)) }
    live[t.taskIdentifier] = nil
  }
}
