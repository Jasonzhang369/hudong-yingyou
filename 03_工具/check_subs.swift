import AVFoundation
import AppKit
let path = CommandLine.arguments[1]
let outdir = CommandLine.arguments[2]
let asset = AVURLAsset(url: URL(fileURLWithPath: path))
let d = CMTimeGetSeconds(asset.duration)
print("dur=\(String(format:"%.3f",d))")
if let t = asset.tracks(withMediaType: .video).first { print("size=\(Int(t.naturalSize.width))x\(Int(t.naturalSize.height)) fps=\(String(format:"%.3f",t.nominalFrameRate)) audio=\(asset.tracks(withMediaType:.audio).count)") }
let gen = AVAssetImageGenerator(asset: asset); gen.appliesPreferredTrackTransform = true
gen.requestedTimeToleranceBefore = .zero; gen.requestedTimeToleranceAfter = .zero
for s in [5.4,5.8,6.4,7.4,8.4,8.7,9.2,12.0,17.0,21.0] {
 let t = CMTime(seconds: min(s,d-0.01), preferredTimescale: 600)
 do { let cg = try gen.copyCGImage(at: t, actualTime: nil); let rep = NSBitmapImageRep(cgImage: cg); let data = rep.representation(using: .png, properties: [:])!; let out="\(outdir)/sub_\(String(format:"%.1f",s)).png"; try data.write(to: URL(fileURLWithPath: out)); print(out) } catch { print("ERR \(s): \(error)") }
}
