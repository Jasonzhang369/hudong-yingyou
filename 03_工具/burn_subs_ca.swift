import Foundation
import AVFoundation
import AppKit
import QuartzCore

struct Cue {
    let start: Double
    let end: Double
    let text: String
}

let inputPath = CommandLine.arguments[1]
let outputPath = CommandLine.arguments[2]
let cues = [
    Cue(start: 5.10, end: 5.95, text: "就站那儿。"),
    Cue(start: 5.95, end: 7.00, text: "今日第一节，背条。"),
    Cue(start: 7.00, end: 8.20, text: "错半拍的，带出去，当晚重来。"),
    Cue(start: 8.20, end: 8.90, text: "开始。")
]

let font = NSFont(name: "Songti SC", size: 31) ?? NSFont(name: "STSong", size: 31) ?? NSFont.systemFont(ofSize: 31)
let textColor = NSColor(srgbRed: 185.0/255.0, green: 192.0/255.0, blue: 198.0/255.0, alpha: 1.0)
let strokeColor = NSColor.black.withAlphaComponent(0.85)
let paragraph = NSMutableParagraphStyle()
paragraph.alignment = .center

func attributed(_ s: String) -> NSAttributedString {
    return NSAttributedString(string: s, attributes: [
        .font: font,
        .foregroundColor: textColor,
        .strokeColor: strokeColor,
        .strokeWidth: -2.6,
        .paragraphStyle: paragraph
    ])
}

let inputURL = URL(fileURLWithPath: inputPath)
let outputURL = URL(fileURLWithPath: outputPath)
try? FileManager.default.removeItem(at: outputURL)

let asset = AVURLAsset(url: inputURL)
let sem = DispatchSemaphore(value: 0)
Task {
    do {
        let duration = try await asset.load(.duration)
        guard let sourceVideo = try await asset.loadTracks(withMediaType: .video).first else {
            throw NSError(domain: "subs", code: 1)
        }
        let composition = AVMutableComposition()
        let videoTrack = composition.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)!
        try videoTrack.insertTimeRange(CMTimeRange(start: .zero, duration: duration), of: sourceVideo, at: .zero)

        let videoComposition = AVMutableVideoComposition()
        videoComposition.renderSize = CGSize(width: 1280, height: 720)
        videoComposition.frameDuration = CMTime(value: 1, timescale: 24)
        let instruction = AVMutableVideoCompositionInstruction()
        instruction.timeRange = CMTimeRange(start: .zero, duration: duration)
        let layerInstruction = AVMutableVideoCompositionLayerInstruction(assetTrack: videoTrack)
        layerInstruction.setTransform(.identity, at: .zero)
        instruction.layerInstructions = [layerInstruction]
        videoComposition.instructions = [instruction]

        let parentLayer = CALayer()
        parentLayer.frame = CGRect(x: 0, y: 0, width: 1280, height: 720)
        parentLayer.backgroundColor = NSColor.black.cgColor
        let videoLayer = CALayer()
        videoLayer.frame = CGRect(x: 0, y: 0, width: 1280, height: 720)
        parentLayer.addSublayer(videoLayer)
        parentLayer.beginTime = AVCoreAnimationBeginTimeAtZero

        for cue in cues {
            let textLayer = CATextLayer()
            textLayer.frame = CGRect(x: 0, y: 100, width: 1280, height: 50)
            textLayer.alignmentMode = .center
            textLayer.contentsScale = 2.0
            textLayer.string = attributed(cue.text)
            textLayer.opacity = 0.0
            textLayer.isWrapped = false
            let anim = CAKeyframeAnimation(keyPath: "opacity")
            anim.values = [0.0, 1.0, 1.0, 0.0]
            anim.keyTimes = [0.0, 0.05, 0.95, 1.0]
            anim.beginTime = AVCoreAnimationBeginTimeAtZero + cue.start
            anim.duration = cue.end - cue.start
            anim.fillMode = .both
            anim.isRemovedOnCompletion = false
            textLayer.add(anim, forKey: "opacity")
            parentLayer.addSublayer(textLayer)
        }

        videoComposition.animationTool = AVVideoCompositionCoreAnimationTool(postProcessingAsVideoLayer: videoLayer, in: parentLayer)

        guard let export = AVAssetExportSession(asset: composition, presetName: AVAssetExportPreset1280x720) else {
            throw NSError(domain: "subs", code: 2)
        }
        export.videoComposition = videoComposition
        export.outputURL = outputURL
        export.outputFileType = .mp4
        export.shouldOptimizeForNetworkUse = false
        await export.export()
        print("export status=\(export.status.rawValue) error=\(String(describing: export.error))")
    } catch {
        print("error: \(error)")
    }
    sem.signal()
}
sem.wait()
