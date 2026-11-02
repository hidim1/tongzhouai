import Foundation
import Vision
import ImageIO
import CoreGraphics

func recognize(_ input: URL, _ output: URL) throws {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    let supported = try request.supportedRecognitionLanguages()
    request.recognitionLanguages = ["zh-Hans", "zh-Hant", "en-US"].filter { supported.contains($0) }
    // Model numbers and operating limits must not be silently autocorrected.
    request.usesLanguageCorrection = false
    request.minimumTextHeight = 0.002
    let handler = VNImageRequestHandler(url: input, options: [:])
    try handler.perform([request])
    let observations = request.results ?? []
    var lines: [[String: Any]] = []
    for (index, observation) in observations.enumerated() {
        guard let candidate = observation.topCandidates(1).first else { continue }
        let box = observation.boundingBox
        lines.append(["text": candidate.string, "confidence": candidate.confidence,
                      "nativeOrder": index, "bounds": ["x": box.minX, "y": box.minY, "width": box.width, "height": box.height]])
    }
    var blankCandidate = false
    if let source = CGImageSourceCreateWithURL(input as CFURL, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil) {
        let edge = 160
        var pixels = [UInt8](repeating: 255, count: edge * edge)
        pixels.withUnsafeMutableBytes { buffer in
            if let context = CGContext(data: buffer.baseAddress, width: edge, height: edge,
                                       bitsPerComponent: 8, bytesPerRow: edge,
                                       space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) {
                context.setFillColor(gray: 1, alpha: 1)
                context.fill(CGRect(x: 0, y: 0, width: edge, height: edge))
                context.draw(image, in: CGRect(x: 0, y: 0, width: edge, height: edge))
            }
        }
        blankCandidate = pixels.filter { $0 < 225 }.count < 14
    }
    let text = lines.compactMap { $0["text"] as? String }.joined(separator: "\n")
    let low = lines.filter { ($0["confidence"] as? Float ?? 0) < 0.65 }.count
    let value: [String: Any] = ["version": 1, "text": text, "lines": lines,
                              "blankCandidate": blankCandidate, "lowConfidenceLines": low,
                              "reviewRequired": low > 0 || (text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !blankCandidate),
                              "languages": request.recognitionLanguages]
    let bytes = try JSONSerialization.data(withJSONObject: value, options: [.sortedKeys])
    try bytes.write(to: output, options: .atomic)
    try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: output.path)
}

do {
    guard CommandLine.arguments.count == 3 else { throw NSError(domain: "KnowledgeOCR", code: 1) }
    try autoreleasepool { try recognize(URL(fileURLWithPath: CommandLine.arguments[1]), URL(fileURLWithPath: CommandLine.arguments[2])) }
} catch {
    FileHandle.standardError.write(Data("LOCAL_OCR_FAILED\n".utf8))
    exit(1)
}
