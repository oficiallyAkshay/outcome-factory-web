// swift-tools-version: 5.10
// of-whisper: the app's Whisper helper (Voice settings). WhisperKit (MIT, Argmax) runs Whisper on this Mac with Core ML.
// mac/build.sh builds it and puts it beside the app's own binary; the app runs it for the model download and for dictation.
import PackageDescription

let package = Package(
  name: "of-whisper",
  platforms: [.macOS(.v13)],
  dependencies: [.package(url: "https://github.com/argmaxinc/WhisperKit.git", exact: "1.2.0")],
  targets: [.executableTarget(name: "of-whisper", dependencies: [.product(name: "WhisperKit", package: "WhisperKit")], path: "Sources/of-whisper")]
)
