import AppKit
import CoreImage
let aPath = CommandLine.arguments[1]
let bPath = CommandLine.arguments[2]
guard let a = CIImage(contentsOf: URL(fileURLWithPath: aPath)), let b = CIImage(contentsOf: URL(fileURLWithPath: bPath)) else { fatalError("no") }
let ctx = CIContext()
let diff = a.applyingFilter("CIDifferenceBlendMode", parameters: [kCIInputBackgroundImageKey: b])
let mono = diff.applyingFilter("CIColorControls", parameters: [kCIInputSaturationKey: 0, kCIInputContrastKey: 4.0])
let extent = mono.extent
guard let cg = ctx.createCGImage(mono, from: extent) else { fatalError("cg") }
let w = cg.width, h = cg.height
let cs = CGColorSpaceCreateDeviceRGB()
let c = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w*4, space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
c.draw(cg, in: CGRect(x:0,y:0,width:w,height:h))
let data = c.data!.assumingMemoryBound(to: UInt8.self)
var minX=w, maxX=0, minY=h, maxY=0, count=0
for y in 0..<h { for x in 0..<w {
 let i = (y*w+x)*4
 let v = Int(data[i])
 if v > 60 { count += 1; if x<minX{minX=x}; if x>maxX{maxX=x}; if y<minY{minY=y}; if y>maxY{maxY=y} }
}}
print("diff bbox x=\(minX)..\(maxX) y=\(minY)..\(maxY) count=\(count) image=\(w)x\(h)")
