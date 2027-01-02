// The app's faults to PostHog (the decisions are core.swift Faults; this file does the I/O): a crash handler that
// writes the addresses of our own code into a marker, sent as one report on the next launch; a watchdog that samples
// the main thread when it does not answer; the script each web view runs to pass on uncaught errors and alerts.
// Addresses become places through the symbol map the build made from the build's own symbols (mac/symbols.mjs).
import Cocoa
import MachO
import WebKit

#if arch(arm64)
let buildArch = "arm64"
#else
let buildArch = "x86_64"
#endif

// The crash handler runs with the process broken: it only reads these, set up before, and writes with open and write.
private var markerPath: UnsafeMutablePointer<CChar>?
private var textLow: UInt = 0, textHigh: UInt = 0, imageSlide: UInt = 0
private let crashFrames = UnsafeMutablePointer<UInt>.allocate(capacity: 64)
private let sampleFrames = UnsafeMutablePointer<UInt>.allocate(capacity: 64)
private let crashText = UnsafeMutablePointer<UInt8>.allocate(capacity: 64 * 17 + 32)
private var crashWritten: Int32 = 0
private var headLength = 0
private var mainThread: thread_act_t = 0
private var mainPthread: pthread_t?

/// The addresses of our own code on one stack, innermost first, as in the symbol map: the interrupted place `pc`
/// itself, then the return addresses (less one, so they fall in the calling line) from `lr` and the frame chain.
/// Reads only memory inside the stack [low, high). No allocation: it runs inside the crash handler.
private func walk(pc: UInt, lr: UInt, fp start: UInt, low: UInt, high: UInt, into out: UnsafeMutablePointer<UInt>) -> Int {
  var n = 0
  let mask: UInt = 0x0000_7FFF_FFFF_FFFF
  let p = pc & mask, l = lr & mask
  if p >= textLow && p < textHigh { out[n] = p &- imageSlide; n += 1 }
  if l >= textLow && l < textHigh { out[n] = (l &- imageSlide) &- 1; n += 1 }
  var fp = start
  while n < 64, fp >= low, fp &+ 16 <= high, fp % 8 == 0 {
    let frame = UnsafePointer<UInt>(bitPattern: fp)!
    let ret = frame[1] & mask, next = frame[0]
    if ret >= textLow && ret < textHigh { out[n] = (ret &- imageSlide) &- 1; n += 1 }
    if next <= fp { break }
    fp = next
  }
  return n
}

private func stackRange(_ t: pthread_t) -> (UInt, UInt) {
  let top = UInt(bitPattern: pthread_get_stackaddr_np(t))
  return (top &- UInt(pthread_get_stacksize_np(t)), top)
}

/// Writes the marker: `OFCRASH 1 <arch>` (put in `crashText` at install), then one hex address per line. Async-signal-safe.
private func writeMarker(_ frames: UnsafeMutablePointer<UInt>, _ n: Int) {
  guard let markerPath, crashWritten == 0 else { return } // once: an uncaught exception ends in a SIGABRT as well
  crashWritten = 1
  var len = headLength
  for i in 0..<n {
    var started = false
    for shift in stride(from: 60, through: 0, by: -4) {
      let d = Int((frames[i] >> UInt(shift)) & 0xF)
      if d != 0 || started || shift == 0 { crashText[len] = d < 10 ? UInt8(48 + d) : UInt8(87 + d); len += 1; started = true }
    }
    crashText[len] = 10; len += 1
  }
  let fd = open(markerPath, O_WRONLY | O_CREAT | O_TRUNC, 0o600)
  if fd >= 0 { _ = write(fd, crashText, len); close(fd) }
}

private func onSignal(_ sig: Int32, _ info: UnsafeMutablePointer<__siginfo>?, _ ctx: UnsafeMutableRawPointer?) {
  if let mc = ctx?.assumingMemoryBound(to: ucontext_t.self).pointee.uc_mcontext {
    #if arch(arm64)
    let pc = UInt(mc.pointee.__ss.__pc), lr = UInt(mc.pointee.__ss.__lr), fp = UInt(mc.pointee.__ss.__fp)
    #else
    let pc = UInt(mc.pointee.__ss.__rip), lr: UInt = 0, fp = UInt(mc.pointee.__ss.__rbp)
    #endif
    let (low, high) = stackRange(pthread_self())
    writeMarker(crashFrames, walk(pc: pc, lr: lr, fp: fp, low: low, high: high, into: crashFrames))
  }
  signal(sig, SIG_DFL) // then crash as before, so macOS keeps its own crash report too
  raise(sig)
}

enum AppFaults {
  static let signals = [SIGSEGV, SIGBUS, SIGILL, SIGTRAP, SIGABRT, SIGFPE]

  /// The reports of this launch: sent only with usage sharing on (the consent file) and a PostHog key in the build.
  static let shared = Faults(
    limits: FaultLimits(["engine/src/fault-thresholds.json", "fault-thresholds.json"].map { p in
      Bundle.main.resourceURL.flatMap { FileManager.default.contents(atPath: $0.appendingPathComponent(p).path) } }),
    sharing: { Usage.target != nil }, make: { Usage.make($0, $1) }, send: { Usage.sendNow($0) })

  /// Puts the crash handler in place, first thing: on the main thread, before the app starts.
  static func install(marker: URL = CrashMarker.file()) {
    try? FileManager.default.createDirectory(at: marker.deletingLastPathComponent(), withIntermediateDirectories: true)
    markerPath = strdup(marker.path)
    let head = Array("OFCRASH 1 \(buildArch)\n".utf8)
    for (i, c) in head.enumerated() { crashText[i] = c }
    headLength = head.count
    var size: UInt = 0
    if let h = _dyld_get_image_header(0), let p = getsegmentdata(UnsafeRawPointer(h).assumingMemoryBound(to: mach_header_64.self), "__TEXT", &size) {
      textLow = UInt(bitPattern: p); textHigh = textLow + size
    }
    imageSlide = UInt(bitPattern: _dyld_get_image_vmaddr_slide(0))
    mainThread = mach_thread_self(); mainPthread = pthread_self()
    // Its own stack, so a stack overflow can still be written down.
    var alt = stack_t(ss_sp: UnsafeMutableRawPointer.allocate(byteCount: 65_536, alignment: 16), ss_size: 65_536, ss_flags: 0)
    sigaltstack(&alt, nil)
    var a = sigaction()
    a.__sigaction_u.__sa_sigaction = onSignal
    a.sa_flags = SA_SIGINFO | SA_ONSTACK | SA_RESETHAND
    for s in signals { sigaction(s, &a, nil) }
    NSSetUncaughtExceptionHandler { e in
      let n = min(64, e.callStackReturnAddresses.count)
      var k = 0
      for x in e.callStackReturnAddresses.prefix(n) {
        let a = x.uintValue
        if a >= textLow && a < textHigh { crashFrames[k] = (a &- imageSlide) &- 1; k += 1 }
      }
      writeMarker(crashFrames, k)
    }
  }

  /// The symbol map of this build and arch, made at build time; nil in a build without one.
  static var map: SymbolMap? = {
    Bundle.main.resourceURL.flatMap { try? String(contentsOf: $0.appendingPathComponent("symbols-\(buildArch).txt"), encoding: .utf8) }.flatMap { SymbolMap(text: $0) }
  }()

  /// The crash the last launch left, as its code place; the marker is removed unless `keep`.
  static func lastCrash(marker: URL = CrashMarker.file(), keep: Bool = false) -> (place: CodePlace?, found: Bool) {
    guard let text = try? String(contentsOf: marker, encoding: .utf8) else { return (nil, false) }
    if !keep { try? FileManager.default.removeItem(at: marker) }
    guard let m = CrashMarker.parse(text), m.arch == buildArch else { return (nil, true) }
    return (map?.first(m.addresses), true)
  }

  /// At launch: the crash the last launch left becomes one report (and the notice); then the watchdog starts.
  static func start() {
    shared.sendAsked = { Usage.sendAsked($0) }
    shared.tell = { n in DispatchQueue.main.async { show(n) } }
    let c = lastCrash()
    if c.found { shared.report("crash", c.place, ["origin": c.place == nil ? "unplaced" : "ours"]) }
    watch()
  }

  /// The notice, once per launch: an alert that holds nothing up (notice.swift). An ask needs a PostHog key in the build.
  private static func show(_ n: FaultNotice) {
    let a = NSAlert()
    switch n {
    case .reported(let text):
      a.messageText = text
      Notice.show(a)
    case .ask(let text):
      guard !Usage.sendsNowhere else { return }
      a.messageText = "Something went wrong."
      a.informativeText = text
      a.addButton(withTitle: "Send report"); a.addButton(withTitle: "Not now")
      Notice.show(a) { shared.sendHeld() }
    }
  }

  /// `--print-faults`: prints the report the last launch's crash makes, as PostHog would get it, sends nothing and
  /// keeps the marker. Exit 1 when there is no crash to report.
  static func printLastCrash() -> Int32 {
    let c = lastCrash(keep: true)
    guard c.found else { print("no crash marker at \(CrashMarker.file().path)"); return 1 }
    let dry = Faults(limits: shared.limits, sharing: { true },
                     make: { Telemetry.event($0, $1, installId: "00000000-0000-4000-8000-000000000000", appVersion: Updater.current, osVersion: Usage.osVersion, isTest: true) },
                     send: { print(Metrics.json($0)) })
    return dry.report("crash", c.place) == nil ? 1 : 0
  }

  // ---- The watchdog: a main thread that does not answer for the slow threshold is sampled once ----

  private static func watch() {
    let limit = shared.slowAfter
    Thread.detachNewThread {
      while true {
        Thread.sleep(forTimeInterval: 1)
        let answered = DispatchSemaphore(value: 0)
        // In the common modes, so a modal loop (an alert on screen) answers too: only a busy main thread is slow.
        CFRunLoopPerformBlock(CFRunLoopGetMain(), CFRunLoopMode.commonModes.rawValue) { answered.signal() }
        CFRunLoopWakeUp(CFRunLoopGetMain())
        guard answered.wait(timeout: .now() + limit) == .timedOut else { continue }
        let frames = sampleMain()
        let place = map?.first(frames)
        answered.wait() // report once the main thread is back
        DispatchQueue.main.async { shared.report("slow", place) }
      }
    }
  }

  /// The main thread's stack, read while it is stopped. No allocation while it is stopped: it may hold a lock.
  private static func sampleMain() -> [UInt64] {
    guard let mainPthread, thread_suspend(mainThread) == KERN_SUCCESS else { return [] }
    var n = 0
    #if arch(arm64)
    var st = arm_thread_state64_t(), count = mach_msg_type_number_t(MemoryLayout<arm_thread_state64_t>.size / MemoryLayout<natural_t>.size)
    let kr = withUnsafeMutablePointer(to: &st) { $0.withMemoryRebound(to: natural_t.self, capacity: Int(count)) { thread_get_state(mainThread, ARM_THREAD_STATE64, $0, &count) } }
    let (low, high) = stackRange(mainPthread)
    if kr == KERN_SUCCESS { n = walk(pc: UInt(st.__pc), lr: UInt(st.__lr), fp: UInt(st.__fp), low: low, high: high, into: sampleFrames) }
    #else
    var st = x86_thread_state64_t(), count = mach_msg_type_number_t(MemoryLayout<x86_thread_state64_t>.size / MemoryLayout<natural_t>.size)
    let kr = withUnsafeMutablePointer(to: &st) { $0.withMemoryRebound(to: natural_t.self, capacity: Int(count)) { thread_get_state(mainThread, x86_THREAD_STATE64, $0, &count) } }
    let (low, high) = stackRange(mainPthread)
    if kr == KERN_SUCCESS { n = walk(pc: UInt(st.__rip), lr: 0, fp: UInt(st.__rbp), low: low, high: high, into: sampleFrames) }
    #endif
    thread_resume(mainThread)
    return (0..<n).map { UInt64(sampleFrames[$0]) }
  }

  // ---- Errors on a page: the app's own script in each web view posts them to the "fault" handler ----

  /// Uncaught errors and unhandled rejections, with the innermost frame of our own page code; and each alert drawn
  /// (an element with role="alert"), by its class. Never a message.
  static let pageScript = """
    (()=>{const h=globalThis.webkit?.messageHandlers?.fault;if(!h)return;
    const name=(u,n)=>{try{const x=new XMLHttpRequest();x.open('GET',u,false);x.send();const t=String(x.responseText||'').split('\\n')[n-1]||'';const m=/function\\s+([A-Za-z_$][\\w$]*)|([A-Za-z_$][\\w$]*)\\s*[:=]\\s*(?:async\\s*)?(?:function\\b|\\([^)]*\\)\\s*=>|[A-Za-z_$][\\w$]*\\s*=>)|\\.([A-Za-z_$][\\w$]*)\\(/.exec(t);return m?(m[1]||m[2]||m[3]):'line'+n}catch{return'line'+n}};
    const top=s=>{for(const l of String(s||'').split('\\n')){const m=/^(?:([^@]*)@)?((?:of-app|of-guide):\\/\\/app\\/[^\\s?#]*?):(\\d+):\\d+$/.exec(l.trim());if(m)return{function:m[1]||name(m[2],+m[3]),url:m[2],line:+m[3]}}return{}};
    const NAMES=['typeerror','rangeerror','referenceerror','syntaxerror'],
    info=(x,t)=>{if(!(x&&typeof x==='object'))return{origin:'none'};const n=String(x.name).toLowerCase();return{error_name:NAMES.includes(n)?n:'other',origin:t.url?'ours':/:\\d+:\\d+/.test(String(x.stack||''))?'outside':'unplaced'}};
    addEventListener('error',e=>{const t=top(e.error&&e.error.stack);h.postMessage({kind:'uncaught',...(t.url?t:{url:e.filename,line:e.lineno}),...info(e.error,t)})});
    addEventListener('unhandledrejection',e=>{const t=top(e.reason&&e.reason.stack);h.postMessage({kind:'uncaught',...t,...info(e.reason,t)})});
    const seen=new WeakSet(),look=()=>{for(const el of document.querySelectorAll('[role="alert"]')){if(seen.has(el))continue;seen.add(el);h.postMessage({kind:'shown',class:el.getAttribute('class')||'',why:el.getAttribute('data-why')||'',view:document.documentElement.getAttribute('data-view')||''})}};
    new MutationObserver(look).observe(document,{childList:true,subtree:true});})();
    """

  /// Adds the script and its handler to a web view's settings.
  static func watch(_ c: WKUserContentController, handler: WKScriptMessageHandler) {
    c.add(handler, name: "fault")
    c.addUserScript(WKUserScript(source: pageScript, injectionTime: .atDocumentStart, forMainFrameOnly: true))
  }

  private static var alertPlaces: [String: CodePlace?] = [:]

  /// One message from the page script. `root` is the folder the page came from, `prefix` its place in our source.
  static func fromPage(_ body: Any, root: URL?, prefix: String) {
    guard let b = body as? [String: Any], let kind = b["kind"] as? String else { return }
    switch kind {
    case "uncaught":
      // Its class and origin are fixed words from the page script, never the message or the stack.
      var extra: [String: Any] = [:]
      if let o = b["origin"] as? String, ["ours", "outside", "none", "unplaced"].contains(o) { extra["origin"] = o }
      if let n = b["error_name"] as? String, ["typeerror", "rangeerror", "referenceerror", "syntaxerror", "other"].contains(n) { extra["error_name"] = n }
      let place = (b["url"] as? String).flatMap { CodePlace.page(url: $0, line: (b["line"] as? NSNumber)?.intValue ?? 0, function: b["function"] as? String) }
      if place == nil, extra["origin"] as? String == "ours" { extra["origin"] = "unplaced" }
      shared.report("uncaught", place, extra)
    case "shown":
      guard let cls = b["class"] as? String else { return }
      let key = prefix + " " + cls
      if alertPlaces[key] == nil { alertPlaces[key] = root.flatMap { CodePlace.alert(class: cls, in: sources(root: $0, prefix: prefix)) } }
      var place = alertPlaces[key] ?? nil
      // The step that raised the alert: a fixed word our own page sets (data-why), never the message.
      if let why = b["why"] as? String, why.range(of: #"^[a-z][a-z0-9_]{0,40}$"#, options: .regularExpression) != nil, let p = place {
        place = CodePlace(file: p.file, line: p.line, function: (p.function.map { $0 + "." } ?? "") + why) ?? p
      }
      // The screen it was drawn on, the same way: a fixed word of our own page.
      if let view = b["view"] as? String, view.range(of: #"^[a-z][a-z0-9_]{0,20}$"#, options: .regularExpression) != nil, let p = place {
        place = CodePlace(file: p.file, line: p.line, function: (p.function.map { $0 + "." } ?? "") + "on_" + view) ?? p
      }
      shared.report("shown", place)
    default: return
    }
  }

  /// The page's scripts as shipped, each with its path in our source: our own first, then the vendored bundles
  /// (the Chat tab draws its own alert).
  static func sources(root: URL, prefix: String) -> [(file: String, text: String)] {
    let e = FileManager.default.enumerator(at: root, includingPropertiesForKeys: nil)
    var out: [(file: String, text: String)] = []
    while let u = e?.nextObject() as? URL {
      let rel = String(u.standardizedFileURL.path.dropFirst(root.standardizedFileURL.path.count + 1))
      guard u.pathExtension == "js", let t = try? String(contentsOf: u, encoding: .utf8) else { continue }
      out.append((prefix + "/" + rel, t))
    }
    let vendored = { (f: String) in f.hasPrefix(prefix + "/vendor/") }
    return out.sorted { (vendored($0.file) ? 1 : 0, $0.file) < (vendored($1.file) ? 1 : 0, $1.file) }
  }
}
