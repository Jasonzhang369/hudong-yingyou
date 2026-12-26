import Foundation
import AVFoundation
import AppKit
import CoreImage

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
paragraph.lineBreakMode = .byClipping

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
        guard let videoTrack = try await asset.loadTracks(withMediaType: .video).first else {
            throw NSError(domain: "subs", code: 1)
        }
        let naturalSize = try await videoTrack.load(.naturalSize)
        print("input size=\(naturalSize) dur=\(CMTimeGetSeconds(duration))")

        let reader = try AVAssetReader(asset: asset)
        let output = AVAssetReaderTrackOutput(track: videoTrack, outputSettings: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA
        ])
        output.alwaysCopiesSampleData = false
        reader.add(output)

        let writer = try AVAssetWriter(outputURL: outputURL, fileType: .mp4)
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: Int(naturalSize.width),
            AVVideoHeightKey: Int(naturalSize.height),
            AVVideoCompressionPropertiesKey: [
                AVVideoAverageBitRateKey: 6_500_000,
                AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
                AVVideoMaxKeyFrameIntervalKey: 48
            ]
        ])
        input.expectsMediaDataInRealTime = false
        writer.add(input)

        let ciContext = CIContext(options: [.useSoftwareRenderer: false])
        let colorSpace = CGColorSpaceCreateDeviceRGB()

        guard reader.startReading() else { throw reader.error ?? NSError(domain: "subs", code: 2) }
        guard writer.startWriting() else { throw writer.error ?? NSError(domain: "subs", code: 3) }
        writer.startSession(atSourceTime: .zero)

        var frameCount = 0
        while reader.status == .reading {
            if !input.isReadyForMoreMediaData { usleep(1000); continue }
            guard let sample = output.copyNextSampleBuffer() else { break }
            let pts = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sample))
            guard let pixelBuffer = CMSampleBufferGetImageBuffer(sample) else { input.append(sample); continue }
            CVPixelBufferLockBaseAddress(pixelBuffer, [])
            let w = CVPixelBufferGetWidth(pixelBuffer)
            let h = CVPixelBufferGetHeight(pixelBuffer)
            let bytesPerRow = CVPixelBufferGetBytesPerRow(pixelBuffer)
            if let base = CVPixelBufferGetBaseAddress(pixelBuffer),
               let ctx = CGContext(data: base, width: w, height: h, bitsPerComponent: 8, bytesPerRow: bytesPerRow, space: colorSpace, bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue) {
                let ci = CIImage(cvPixelBuffer: pixelBuffer)
                if let cg = ciContext.createCGImage(ci, from: ci.extent) {
                    ctx.interpolationQuality = .high
                    ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
                }
                if let cue = cues.first(where: { pts >= $0.start && pts < $0.end }) {
                    let nsctx = NSGraphicsContext(cgContext: ctx, flipped: false)
                    NSGraphicsContext.saveGraphicsState()
                    NSGraphicsContext.current = nsctx
                    attributed(cue.text).draw(in: CGRect(x: 0, y: 140, width: CGFloat(w), height: 50))
                    NSGraphicsContext.restoreGraphicsState()
                }
            }
            CVPixelBufferUnlockBaseAddress(pixelBuffer, [])
            if !input.append(sample) {
                print("append failed at \(pts): \(String(describing: writer.error))")
                break
            }
            frameCount += 1
        }
        print("frames=\(frameCount) reader status=\(reader.status.rawValue) error=\(String(describing: reader.error))")
        input.markAsFinished()
        await writer.finishWriting()
        print("writer status=\(writer.status.rawValue) error=\(String(describing: writer.error))")
    } catch {
        print("error: \(error)")
    }
    sem.signal()
}
sem.wait()
