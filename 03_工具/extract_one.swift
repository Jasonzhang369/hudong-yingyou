import AVFoundation
import AppKit
let path = CommandLine.arguments[1]
let sec = Double(CommandLine.arguments[2])!
let out = CommandLine.arguments[3]
let asset = AVURLAsset(url: URL(fileURLWithPath: path))
let gen = AVAssetImageGenerator(asset: asset); gen.appliesPreferredTrackTransform = true
gen.requestedTimeToleranceBefore = .zero; gen.requestedTimeToleranceAfter = .zero
let cg = try! gen.copyCGImage(at: CMTime(seconds: sec, preferredTimescale: 600), actualTime: nil)
let rep = NSBitmapImageRep(cgImage: cg)
let data = rep.representation(using: .png, properties: [:])!
try! data.write(to: URL(fileURLWithPath: out))
print(out)
