// The brand mark, "The opening": an arched opening cut into a block, with an amber key above it (docs/brand/logos/mark.svg of the engine
// repository, a 120-unit grid). The paths below are the Swift copy of web/ui/mark.js; tests/mark.test.mjs pins them equal. The app icon,
// the menu bar image and the Starting and problem screens all draw from it.
import Cocoa

enum Mark {
  static let blocks = [
    "M15 10H44L49.5 37.5A22.5 22.5 0 0 0 37.5 57.5V112H15A5 5 0 0 1 10 107V15A5 5 0 0 1 15 10Z",
    "M105 10H76L70.5 37.5A22.5 22.5 0 0 1 82.5 57.5V112H105A5 5 0 0 0 110 107V15A5 5 0 0 0 105 10Z",
  ]
  static let key = "M47.5 7.5H72.5L66.75 33H53.25Z"
  static let amber = NSColor(srgbRed: 0xe0 / 255, green: 0xa4 / 255, blue: 0x58 / 255, alpha: 1)
  static let paper = NSColor(srgbRed: 0xf2 / 255, green: 0xef / 255, blue: 0xe9 / 255, alpha: 1)
  static let ground = NSColor(srgbRed: 0x0d / 255, green: 0x0c / 255, blue: 0x0a / 255, alpha: 1)

  /// The mark as svg markup for a web view (the same paths). `cls` is the class list; the blocks take the text colour, the key is amber.
  static func svg(cls: String) -> String {
    "<svg class=\"ofmark \(cls)\" viewBox=\"0 0 120 120\">" + blocks.map { "<path class=blk d=\"\($0)\"/>" }.joined() + "<path class=key d=\"\(key)\"/></svg>"
  }

  // The blocks in y-down grid units: a rounded outer corner (r 5), the arch of the opening (centre (60, 57.5), r 22.5) and the key a trapezoid.
  private static func block(left: Bool) -> CGPath {
    let p = CGMutablePath()
    func X(_ x: CGFloat) -> CGFloat { left ? x : 120 - x } // the right block mirrors the left about x = 60
    p.move(to: CGPoint(x: X(15), y: 10)); p.addLine(to: CGPoint(x: X(44), y: 10)); p.addLine(to: CGPoint(x: X(49.5), y: 37.5))
    // The arch, from the upper end down to the side of the opening: the short way round the centre.
    let a0 = atan2(CGFloat(37.5 - 57.5), CGFloat(49.5 - 60))
    p.addArc(center: CGPoint(x: 60, y: 57.5), radius: 22.5, startAngle: left ? a0 : -a0 - .pi, endAngle: left ? -.pi : 0, clockwise: left)
    p.addLine(to: CGPoint(x: X(37.5), y: 112)); p.addLine(to: CGPoint(x: X(15), y: 112))
    p.addArc(tangent1End: CGPoint(x: X(10), y: 112), tangent2End: CGPoint(x: X(10), y: 107), radius: 5)
    p.addLine(to: CGPoint(x: X(10), y: 15))
    p.addArc(tangent1End: CGPoint(x: X(10), y: 10), tangent2End: CGPoint(x: X(15), y: 10), radius: 5)
    p.closeSubpath()
    return p
  }

  /// Draws the mark into `rect` (square): the blocks in `color`, the key in `key` (default amber). `keyAlpha` dims the key (the engine is down).
  static func draw(in rect: CGRect, color: NSColor = paper, key keyColor: NSColor = amber, keyAlpha: CGFloat = 1) {
    guard let ctx = NSGraphicsContext.current?.cgContext else { return }
    let s = rect.width / 120
    ctx.saveGState()
    ctx.translateBy(x: rect.minX, y: rect.minY)
    ctx.scaleBy(x: s, y: s)
    // Core Graphics has y up; the brand grid has y down. Flip so both read the same.
    ctx.translateBy(x: 0, y: 120); ctx.scaleBy(x: 1, y: -1)
    ctx.setFillColor(color.cgColor)
    ctx.addPath(block(left: true)); ctx.addPath(block(left: false)); ctx.fillPath()
    ctx.setFillColor(keyColor.withAlphaComponent(keyColor.alphaComponent * keyAlpha).cgColor)
    ctx.move(to: CGPoint(x: 47.5, y: 7.5)); ctx.addLine(to: CGPoint(x: 72.5, y: 7.5)); ctx.addLine(to: CGPoint(x: 66.75, y: 33))
    ctx.addLine(to: CGPoint(x: 53.25, y: 33)); ctx.closePath(); ctx.fillPath()
    ctx.restoreGState()
  }

  /// A template image for the menu bar: black on clear, so the system tints it. `down`: the key is dim (the engine is down).
  static func templateImage(down: Bool = false, size: CGFloat = 16) -> NSImage {
    let img = NSImage(size: NSSize(width: size, height: size), flipped: false) { r in
      draw(in: r, color: .black, key: .black, keyAlpha: down ? 0.3 : 1); return true
    }
    img.isTemplate = true
    return img
  }
}
