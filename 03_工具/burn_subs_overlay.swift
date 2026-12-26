import Foundation
import AVFoundation
import AppKit
import CoreImage
import CoreText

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

let ctFont = CTFontCreateWithName("Songti SC" as CFString, 31, nil)
let textColor = NSColor(srgbRed: 185.0/255.0, green: 192.0/255.0, blue: 198.0/255.0, alpha: 1.0).cgColor
let strokeColor = NSColor.black.withAlphaComponent(0.85).cgColor
let colorSpace = CGColorSpaceCreateDeviceRGB()

func overlayImage(_ s: String) -> CGImage {
    let w = 1280, h = 720
    let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: colorSpace, bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
    ctx.clear(CGRect(x: 0, y: 0, width: w, height: h))
    let attrs: [CFString: Any] = [
        kCTFontAttributeName: ctFont,
        kCTForegroundColorAttributeName: textColor,
        kCTStrokeColorAttributeName: strokeColor,
        kCTStrokeWidthAttributeName: -2.6
    ]
    let attr = CFAttributedStringCreate(nil, s as CFString, attrs as CFDictionary)!
    let line = CTLineCreateWithAttributedString(attr)
    let width = CTLineGetTypographicBounds(line, nil, nil, nil)
    ctx.textPosition = CGPoint(x: (CGFloat(w) - CGFloat(width)) / 2.0, y: 100)
    CTLineDraw(line, ctx)
    return ctx.makeImage()!
}

let overlays: [Int: CGImage] = Dictionary(uniqueKeysWithValues: cues.enumerated().map { ($0.offset, overlayImage($0.element.text)) })

let inputURL = URL(fileURLWithPath: inputPath)
let outputURL = URL(fileURLWithPath: outputPath)
try? FileManager.default.removeItem(at: outputURL)

let asset = AVURLAsset(url: inputURL)
let sem = DispatchSemaphore(value: 0)
Task {
    do {
        let videoTrack = try await asset.loadTracks(withMediaType: .video).first!
        let naturalSize = try await videoTrack.load(.naturalSize)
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
                if let idx = cues.firstIndex(where: { pts >= $0.start && pts < $0.end }) {
                    ctx.draw(overlays[idx]!, in: CGRect(x: 0, y: 0, width: w, height: h))
                }
            }
            CVPixelBufferUnlockBaseAddress(pixelBuffer, [])
            if !input.append(sample) { print("append failed at \(pts): \(String(describing: writer.error))"); break }
            frameCount += 1
        }
        print("frames=\(frameCount) reader=\(reader.status.rawValue) error=\(String(describing: reader.error))")
        input.markAsFinished()
        await writer.finishWriting()
        print("writer=\(writer.status.rawValue) error=\(String(describing: writer.error))")
    } catch { print("error: \(error)") }
    sem.signal()
}
sem.wait()
