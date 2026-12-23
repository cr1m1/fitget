import AppKit
import Metal
@testable import FitgetKit
import SwiftUI
import XCTest

/// fitget.js in JavaScriptCore, through the bridge, as the app and the widget use it.
final class EngineTests: XCTestCase {
    private var made: Engine?
    var engine: Engine {
        get throws {
            if let made { return made }
            let engine = try Engine(host: FakeHost())
            made = engine
            return engine
        }
    }

    let medium = Design(name: "Test", size: .medium, items: [Item(block: "number", x: 0, y: 0, w: 1, h: 1, options: ["metric": .text("steps")])])

    func testTheCatalogHasEveryBlockAndPreset() throws {
        let catalog = try engine.catalog()
        XCTAssertEqual(catalog.order.first, "number")
        XCTAssertEqual(Set(catalog.order), Set(catalog.blocks.keys))
        XCTAssertFalse(catalog.presets.isEmpty)
        XCTAssertEqual(catalog.scopes.count, 4)
        XCTAssertEqual(Set(catalog.defaults.keys), Set(SizeName.allCases.map(\.rawValue)))
        for preset in catalog.presets { XCTAssertNil(try engine.problem(with: preset), preset.name) }
    }

    func testEveryPresetDrawsAtTheMacSizesWithRealSymbols() throws {
        let frames: [SizeName: CGSize] = [.small: CGSize(width: 164, height: 164), .medium: CGSize(width: 344, height: 164), .large: CGSize(width: 344, height: 344)]
        for preset in try engine.catalog().presets {
            let node = try engine.draw(preset, frame: frames[preset.size] ?? .zero)
            XCTAssertEqual(node.type, "widget")
            XCTAssertFalse(node.texts.isEmpty && node.symbols.isEmpty, preset.name)
            for symbol in node.symbols { XCTAssertNotNil(NSImage(systemSymbolName: symbol, accessibilityDescription: nil), "\(preset.name): \(symbol)") }
        }
    }

    func testEveryBlockDrawsOnItsOwn() throws {
        let catalog = try engine.catalog()
        for id in catalog.order {
            let size = try XCTUnwrap(catalog.blocks[id]?.sizes.first)
            let (node, extent) = try engine.drawBlock(Item(block: id, x: 0, y: 0, w: size[0], h: size[1]))
            XCTAssertGreaterThan(extent.width, 0, id)
            XCTAssertFalse(node.children?.isEmpty ?? true, id)
        }
    }

    func testEditsFollowTheSharedRules() throws {
        let added = try engine.edit("addBlock", design: medium, ["number", NSNull()])
        XCTAssertEqual(added.design?.items.count, 2)
        let moved = try engine.edit("moveBlock", design: medium, [0, 3, 1])
        XCTAssertEqual(moved.design?.items.first?.x, 3)
        let outside = try engine.edit("moveBlock", design: medium, [0, 9, 9])
        XCTAssertNotEqual(outside.design?.items.first?.x, 9)
    }

    func testTheLibraryFindsBlocksAndSaysWhichSizeTheyNeed() throws {
        let small = Design(name: "Test", size: .small, items: [Item(block: "today", x: 0, y: 0, w: 2, h: 2)])
        let found = try engine.find(small, topic: "Sleep", query: "")
        XCTAssertEqual(found.first?.item.block, "sleep")
        XCTAssertEqual(found.first?.needs, .medium)
        for block in found { XCTAssertGreaterThan(try engine.drawBlock(block.item).size.width, 0, block.name) }
    }

    func testInspectionAndGeometry() throws {
        let info = try engine.inspect(medium, index: 0)
        XCTAssertEqual(info.name, "Number")
        XCTAssertEqual(info.fields.first?.text, "steps")
        let geometry = try engine.geometry(.medium, frame: CGSize(width: 344, height: 164))
        XCTAssertEqual(geometry.cols, 4)
        XCTAssertEqual(Double(geometry.rect(x: 3, y: 1, w: 1, h: 1).maxX), 344 - geometry.padding, accuracy: 0.001)
        XCTAssertEqual(geometry.cell(at: CGPoint(x: 340, y: 160)).x, 3)
    }

    func testClientFilesGetASentence() throws {
        XCTAssertThrowsError(try engine.checkClient(#"{"web":{}}"#)) { XCTAssertTrue($0.localizedDescription.contains("Desktop app")) }
        let client = try engine.checkClient(#"{"installed":{"client_id":"1-a.apps.googleusercontent.com","client_secret":"s"}}"#)
        XCTAssertEqual(client.clientSecret, "s")
    }

    func testTheLinkOpensTheDesignInScriptable() throws {
        let link = try engine.link(for: medium)
        XCTAssertTrue(link.hasPrefix("scriptable:///run/fitget?design="))
        let packed = link.dropFirst("scriptable:///run/fitget?design=".count)
        XCTAssertFalse(packed.contains("+") || packed.contains("/") || packed.contains("="), "base64url, as the web designer sends")
    }

    func testSigningInGoesThroughTheHostAndAFailedFetchRejects() async throws {
        let host = FakeHost { request in
            request.url.contains("oauth2") ? .success((200, #"{"access_token":"a","refresh_token":"r","expires_in":3600,"scope":""}"#)) : .failure(URLError(.notConnectedToInternet))
        }
        let engine = try Engine(host: host)
        XCTAssertFalse(engine.isSignedIn)
        try await engine.signIn(code: "c", verifier: "v", redirect: "http://127.0.0.1:1/", client: GoogleClient(clientId: "id", clientSecret: "s"))
        XCTAssertTrue(engine.isSignedIn)
        XCTAssertNotNil(host.secrets["fitget.login"])
        do {
            _ = try await engine.load(medium, maxAge: 0, inWidget: true)
            XCTFail("The fetch should fail")
        } catch {
            XCTAssertFalse(error.localizedDescription.isEmpty)
        }
    }

    func testTheBundledScriptIsTheOneLineBuild() throws {
        let script = try Engine.phoneScript()
        XCTAssertEqual(script.split(separator: "\n").count, 1, "one line, so a paste can't break it")
        XCTAssertTrue(script.contains("fitgetHost"))
    }

    @MainActor func testTreesRenderWithSwiftUI() throws {
        // ImageRenderer needs a working GPU. CI's virtual Macs report one that crashes on first use, so CI sets FITGET_NO_GPU.
        guard ProcessInfo.processInfo.environment["FITGET_NO_GPU"] == nil, MTLCreateSystemDefaultDevice() != nil else { throw XCTSkip("No usable GPU") }
        let node = try engine.draw(medium, frame: CGSize(width: 344, height: 164))
        for look in Look.allCases {
            let renderer = ImageRenderer(content: WidgetPreview(node: node, look: look, size: CGSize(width: 344, height: 164)))
            XCTAssertNotNil(renderer.cgImage, look.rawValue)
            let zoomed = ImageRenderer(content: WidgetPreview(node: node, look: look, size: CGSize(width: 344, height: 164), scale: 2))
            XCTAssertEqual(zoomed.cgImage?.width, 688, look.rawValue)
        }
    }
}

final class LibraryTests: XCTestCase {
    func folder() -> URL { FileManager.default.temporaryDirectory.appending(path: "fitget-library-\(UUID().uuidString)") }

    func testSavingReplacesTheSameSizeAndName() throws {
        let library = Library(folder: folder(), phone: PhoneFolder(url: folder()))
        try library.save(Design(name: "Morning", size: .small))
        try library.save(Design(name: "Evening", size: .small))
        try library.save(Design(name: " morning ", size: .small, theme: "dark"))
        XCTAssertEqual(library.designs().map(\.name), ["Evening", " morning "])
        try library.delete(Design(name: "EVENING", size: .small))
        XCTAssertEqual(library.designs().count, 1)
    }

    func testPhoneDesignsTheMacLacksAreListedApart() throws {
        let phone = PhoneFolder(url: folder())
        let library = Library(folder: folder(), phone: phone)
        try phone.send(Design(name: "Shared", size: .medium))
        try phone.send(Design(name: "Phone only", size: .medium))
        try library.save(Design(name: "Shared", size: .medium))
        XCTAssertEqual(library.phoneOnly().map(\.name), ["Phone only"])
    }

    func testOneBrokenDesignDoesNotHideTheRest() throws {
        let place = folder()
        try FileManager.default.createDirectory(at: place, withIntermediateDirectories: true)
        try Data(#"[{"name":"Good","size":"small","theme":"auto","items":[]},{"name":1}]"#.utf8).write(to: place.appending(path: "designs.json"))
        XCTAssertEqual(Library(folder: place).designs().map(\.name), ["Good"])
    }
}

final class SharedFolderTests: XCTestCase {
    let files = FileManager.default
    var place = FileManager.default.temporaryDirectory

    override func setUpWithError() throws {
        place = files.temporaryDirectory.appending(path: "fitget-shared-\(UUID().uuidString)")
        try files.createDirectory(at: place, withIntermediateDirectories: true)
    }

    override func tearDown() {
        try? files.setAttributes([.posixPermissions: 0o700], ofItemAtPath: place.appending(path: "locked").path)
        try? files.removeItem(at: place)
    }

    func testAWorkingGroupIsUsed() {
        let group = place.appending(path: "group"), support = place.appending(path: "support")
        SharedFolder.prepare(container: group, support: support)
        XCTAssertEqual(SharedFolder.choose(container: group, support: support), group)
    }

    func testARefusedGroupFallsBackAndSavingStillWorks() throws {
        let locked = place.appending(path: "locked"), support = place.appending(path: "support")
        try files.createDirectory(at: locked, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o500])
        SharedFolder.prepare(container: locked.appending(path: "group"), support: support)
        let folder = SharedFolder.choose(container: locked.appending(path: "group"), support: support)
        XCTAssertEqual(folder, support)
        try Library(folder: folder, phone: PhoneFolder(url: place)).save(Design(name: "Kept", size: .small))
        XCTAssertEqual(Library(folder: folder).designs().map(\.name), ["Kept"])
    }

    func testDesignsMoveOnceTheGroupWorks() throws {
        let group = place.appending(path: "group"), support = place.appending(path: "support")
        try files.createDirectory(at: support, withIntermediateDirectories: true)
        try Data().write(to: support.appending(path: SharedFolder.note))
        try Library(folder: support).save(Design(name: "Kept", size: .small))
        SharedFolder.prepare(container: group, support: support)
        XCTAssertEqual(SharedFolder.choose(container: group, support: support), group)
        XCTAssertEqual(Library(folder: group).designs().map(\.name), ["Kept"])
    }
}

final class SignInTests: XCTestCase {
    let client = GoogleClient(clientId: "1-a.apps.googleusercontent.com", clientSecret: "s")
    let scopes = ["one", "two"]

    func testTheRequestUsesPKCEAndTheLoopbackPort() throws {
        let request = SignIn.request(client: client, scopes: scopes, port: 5555)
        let items = URLComponents(url: request.url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        let value = { (name: String) in items.first { $0.name == name }?.value }
        XCTAssertEqual(value("redirect_uri"), "http://127.0.0.1:5555/")
        XCTAssertEqual(value("code_challenge_method"), "S256")
        XCTAssertEqual(value("access_type"), "offline")
        XCTAssertNotEqual(value("code_challenge"), request.verifier)
    }

    func testTheCodeNeedsTheRightStateAndEveryScope() throws {
        let request = SignIn.request(client: client, scopes: scopes, port: 1)
        XCTAssertEqual(try SignIn.code(from: "/?state=\(request.state)&code=abc&scope=one%20two", request: request, scopes: scopes), "abc")
        XCTAssertThrowsError(try SignIn.code(from: "/?state=other&code=abc&scope=one%20two", request: request, scopes: scopes)) { XCTAssertEqual($0 as? SignIn.Failure, .wrongState) }
        XCTAssertThrowsError(try SignIn.code(from: "/?state=\(request.state)&code=abc&scope=one", request: request, scopes: scopes)) { XCTAssertEqual($0 as? SignIn.Failure, .missingScopes) }
        XCTAssertThrowsError(try SignIn.code(from: "/?error=access_denied", request: request, scopes: scopes)) { XCTAssertEqual($0 as? SignIn.Failure, .denied("access_denied")) }
    }
}
