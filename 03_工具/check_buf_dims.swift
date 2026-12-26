import AVFoundation
import Foundation
let path = "/Volumes/SSD/豆包/圣女必须自愿/04_参考视频/互动分段/第02集/第02集_主段_拼接预览_v3_侧门.mp4"
let asset = AVURLAsset(url: URL(fileURLWithPath: path))
guard let track = asset.tracks(withMediaType: .video).first else { exit(1) }
let reader = try! AVAssetReader(asset: asset)
let out = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
reader.add(out)
reader.startReading()
var n=0
while let sb = out.copyNextSampleBuffer() {
 if let pb = CMSampleBufferGetImageBuffer(sb) {
  let pts = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sb))
  if pts > 4.0 && pts < 10.0 && n % 3 == 0 {
   print(String(format:"pts=%.2f w=%d h=%d bpr=%d", pts, CVPixelBufferGetWidth(pb), CVPixelBufferGetHeight(pb), CVPixelBufferGetBytesPerRow(pb)))
  }
 }
 n += 1
}
print("frames=\(n)")
