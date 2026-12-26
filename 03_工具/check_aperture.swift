import AVFoundation
import Foundation
let root = "/Volumes/SSD/豆包/圣女必须自愿"
let paths = [
 "\(root)/03_视频提示词/外发_Grok_背条六段/S2-01/S2-01_成片.mp4",
 "\(root)/03_视频提示词/外发_Grok_背条六段/S2-02/S2-02_成片.mp4",
 "\(root)/03_视频提示词/外发_Grok_背条六段/S2-03/S2-03_成片.mp4",
 "\(root)/03_视频提示词/外发_Grok_背条六段/S2-04/S2-04_成片.mp4",
 "\(root)/03_视频提示词/外发_Grok_背条六段/S2-05/S2-05_成片.mp4",
 "\(root)/04_参考视频/互动分段/第02集/S2-04a_侧门带出.mp4",
 "\(root)/03_视频提示词/外发_Grok_S2-05_S2-06_修订v2/S2-06_A_真实裁切/S2-06_成片_A.mp4"
]
for p in paths {
 let a = AVURLAsset(url: URL(fileURLWithPath: p))
 guard let t = a.tracks(withMediaType: .video).first else { continue }
 let fd = t.formatDescriptions.first as! CMVideoFormatDescription
 let dims = CMVideoFormatDescriptionGetDimensions(fd)
 let ap = CMVideoFormatDescriptionGetCleanAperture(fd, originIsAtTopLeft: true)
 print("\((p as NSString).lastPathComponent) dims=\(dims.width)x\(dims.height) aperture=\(ap.origin.x),\(ap.origin.y) \(ap.size.width)x\(ap.size.height)")
}
