import AppKit
import CoreText
let w = 1280, h = 720
let cs = CGColorSpaceCreateDeviceRGB()
let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
ctx.setFillColor(NSColor.darkGray.cgColor)
ctx.fill(CGRect(x:0,y:0,width:w,height:h))
ctx.setStrokeColor(NSColor.red.cgColor)
ctx.setLineWidth(2)
ctx.move(to: CGPoint(x:0,y:70)); ctx.addLine(to: CGPoint(x:CGFloat(w),y:70)); ctx.strokePath()
let font = CTFontCreateWithName("Songti SC" as CFString, 31, nil)
let attrs: [CFString: Any] = [kCTFontAttributeName: font, kCTForegroundColorAttributeName: NSColor.white.cgColor]
let attr = CFAttributedStringCreate(nil, "今日第一节，背条。" as CFString, attrs as CFDictionary)!
let line = CTLineCreateWithAttributedString(attr)
let width = CTLineGetTypographicBounds(line, nil, nil, nil)
ctx.textPosition = CGPoint(x: (CGFloat(w)-CGFloat(width))/2, y:70)
CTLineDraw(line, ctx)
let cg = ctx.makeImage()!
let rep = NSBitmapImageRep(cgImage: cg)
let data = rep.representation(using: .png, properties: [:])!
try data.write(to: URL(fileURLWithPath: "/Volumes/SSD/豆包/圣女必须自愿/04_参考视频/_tmp_frames/textpos.png"))
print("ok")
