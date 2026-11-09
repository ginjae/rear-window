// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "RearWindow",
    platforms: [.macOS(.v14)],
    targets: [.executableTarget(name: "RearWindow", path: "Sources/RearWindow")]
)
