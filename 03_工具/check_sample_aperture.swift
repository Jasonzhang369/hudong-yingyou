import AVFoundation
import Foundation
let path = "/Volumes/SSD/豆包/圣女必须自愿/04_参考视频/互动分段/第02集/第02集_主段_拼接预览_v3_侧门.mp4"
let asset = AVURLAsset(url: URL(fileURLWithPath: path))
guard let track = asset.tracks(withMediaType: .video).first else { exit(1) }
let reader = try! AVAssetReader(asset: asset)
let out = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
reader.add(out); reader.startReading()
while let sb = out.copyNextSampleBuffer() {
 let pts = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sb))
 if (pts > 5.3 && pts < 5.6) || (pts > 6.3 && pts < 6.6) {
  if let fd = CMSampleBufferGetFormatDescription(sb) {
   let dims = CMVideoFormatDescriptionGetDimensions(fd)
   let ap = CMVideoFormatDescriptionGetCleanAperture(fd, originIsAtTopLeft: true)
   print(String(format:"pts=%.2f dims=%dx%d ap=%.1f,%.1f %.1fx%.1f", pts, dims.width, dims.height, ap.origin.x, ap.origin.y, ap.size.width, ap.size.height))
  } else { print("no fd at \(pts)") }
 }
}
