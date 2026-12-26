import Vision
import AppKit
let path = CommandLine.arguments[1]
guard let img = NSImage(contentsOfFile: path), let tiff = img.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff), let cg = rep.cgImage else { fatalError("no") }
let req = VNRecognizeTextRequest()
req.recognitionLevel = .accurate
req.recognitionLanguages = ["zh-Hans"]
req.usesLanguageCorrection = false
try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
for o in req.results ?? [] {
 if let c = o.topCandidates(1).first {
  let b = o.boundingBox
  print("'\(c.string)' box x=\(String(format:"%.3f",b.origin.x)) y=\(String(format:"%.3f",b.origin.y)) w=\(String(format:"%.3f",b.width)) h=\(String(format:"%.3f",b.height))")
 }
}
