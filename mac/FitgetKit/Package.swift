// swift-tools-version: 5.10
// FitgetKit: everything the Mac app and its widget share. The engine (fitget.js) runs in JavaScriptCore,
// with a native host for the network, storage, secrets and the clock. `swift test` runs its tests.
import PackageDescription

let package = Package(
    name: "FitgetKit",
    platforms: [.macOS(.v14)],
    products: [.library(name: "FitgetKit", targets: ["FitgetKit"])],
    targets: [
        .target(name: "FitgetKit", resources: [.copy("Resources")]),
        .testTarget(name: "FitgetKitTests", dependencies: ["FitgetKit"]),
    ]
)
