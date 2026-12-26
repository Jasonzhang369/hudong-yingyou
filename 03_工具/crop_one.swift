import AppKit
import Foundation
let path = CommandLine.arguments[1]
let prefix = CommandLine.arguments[2]
guard let img = NSImage(contentsOfFile: path), let tiff = img.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff) else { fatalError("no img") }
let w = rep.pixelsWide, h = rep.pixelsHigh
print("size \(w)x\(h)")
let cg = rep.cgImage!
let rects: [(String, CGRect)] = [
 ("tl", CGRect(x:0,y:h-120,width:320,height:120)),
 ("tr", CGRect(x:w-320,y:h-120,width:320,height:120)),
 ("bl", CGRect(x:0,y:0,width:320,height:120)),
 ("br", CGRect(x:w-320,y:0,width:320,height:120))
]
for (name, rect) in rects {
    guard let c = cg.cropping(to: rect) else { continue }
    let out = NSImage(size: NSSize(width: rect.width*3, height: rect.height*3))
    out.lockFocus()
    NSGraphicsContext.current?.imageInterpolation = .none
    NSImage(cgImage: c, size: NSSize(width: rect.width, height: rect.height)).draw(in: NSRect(x:0,y:0,width:rect.width*3,height:rect.height*3))
    out.unlockFocus()
    let data = out.tiffRepresentation!
    let bmp = NSBitmapImageRep(data: data)!
    let png = bmp.representation(using: .png, properties: [:])!
    try png.write(to: URL(fileURLWithPath: "/Volumes/SSD/豆包/圣女必须自愿/04_参考视频/_tmp_frames/\(prefix)_\(name).png"))
    print("\(prefix)_\(name).png")
}
