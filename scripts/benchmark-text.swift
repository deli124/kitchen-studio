// Reads the words printed on the benchmark's floor plans, with where each stands: the room names
// and areas a developer prints on a plan are what its rooms are checked against.
//
//   swift scripts/benchmark-text.swift benchmark/plans benchmark/out/text
//
// Uses the text reader that comes with macOS; nothing leaves the machine.
import AppKit
import Foundation
import Vision

let arguments = CommandLine.arguments
guard arguments.count == 3 else {
  FileHandle.standardError.write("usage: benchmark-text.swift <pictures> <out>\n".data(using: .utf8)!)
  exit(2)
}
let pictures = URL(fileURLWithPath: arguments[1])
let out = URL(fileURLWithPath: arguments[2])
try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
let files = try FileManager.default.contentsOfDirectory(at: pictures, includingPropertiesForKeys: nil)
  .filter { $0.pathExtension == "jpg" }
  .sorted { $0.lastPathComponent < $1.lastPathComponent }
for file in files {
  guard let image = NSImage(contentsOf: file),
    let picture = image.cgImage(forProposedRect: nil, context: nil, hints: nil)
  else { continue }
  let request = VNRecognizeTextRequest()
  request.recognitionLevel = .accurate
  request.recognitionLanguages = ["ru-RU", "en-US"]
  request.usesLanguageCorrection = false
  request.minimumTextHeight = 0.006
  try VNImageRequestHandler(cgImage: picture, options: [:]).perform([request])
  // Where a word stands is given as parts of the picture's width and height, from the top left.
  let words: [[String: Any]] = (request.results ?? []).compactMap { found in
    guard let best = found.topCandidates(1).first else { return nil }
    let box = found.boundingBox
    return [
      "text": best.string,
      "x": (box.minX * 10000).rounded() / 10000,
      "y": ((1 - box.maxY) * 10000).rounded() / 10000,
      "w": (box.width * 10000).rounded() / 10000,
      "h": (box.height * 10000).rounded() / 10000,
      "sure": (Double(best.confidence) * 100).rounded() / 100,
    ]
  }
  let name = file.deletingPathExtension().lastPathComponent
  let data = try JSONSerialization.data(withJSONObject: words, options: [.sortedKeys])
  try data.write(to: out.appendingPathComponent("\(name).json"))
  print("\(name): \(words.count)")
}
