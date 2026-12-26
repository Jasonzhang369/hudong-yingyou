import AppKit
let path = CommandLine.arguments[1]
guard let img = NSImage(contentsOfFile: path), let tiff = img.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff), let cg = rep.cgImage else { fatalError("no") }
let w = cg.width, h = cg.height
let cs = CGColorSpaceCreateDeviceRGB()
let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w*4, space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
ctx.draw(cg, in: CGRect(x:0,y:0,width:w,height:h))
let data = ctx.data!.assumingMemoryBound(to: UInt8.self)
var minX=w, maxX=0, minY=h, maxY=0, count=0
for y in 0..<h { for x in 0..<w {
 let i=(y*w+x)*4
 let r=Int(data[i]), g=Int(data[i+1]), b=Int(data[i+2])
 if abs(r-185)<12 && abs(g-192)<12 && abs(b-198)<12 {
  count += 1; if x<minX{minX=x}; if x>maxX{maxX=x}; if y<minY{minY=y}; if y>maxY{maxY=y}
 }
}}
print("color bbox x=\(minX)..\(maxX) y=\(minY)..\(maxY) count=\(count) image=\(w)x\(h)")
