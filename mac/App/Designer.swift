import AppKit
import FitgetKit
import Observation
import SwiftUI
import WidgetKit

/// A screen to preview on: the Mac's own widget sizes, or an iPhone's in points.
struct Device: Identifiable, Hashable {
    static func == (lhs: Device, rhs: Device) -> Bool { lhs.id == rhs.id }
    func hash(into hasher: inout Hasher) { hasher.combine(id) }

    let id: String
    let name: String
    let small: CGSize, medium: CGSize, large: CGSize

    func frame(_ size: SizeName) -> CGSize {
        switch size {
        case .small: small
        case .medium: medium
        case .large: large
        }
    }

    /// iPhone widget sizes from Apple's guidelines, the same table as src/engine/designs.ts.
    static func phone(_ id: String, _ name: String, _ short: CGFloat, _ wide: CGFloat, _ tall: CGFloat) -> Device {
        Device(id: id, name: name, small: CGSize(width: short, height: short), medium: CGSize(width: wide, height: short), large: CGSize(width: wide, height: tall))
    }

    static let all: [Device] = [
        Device(id: "mac", name: "Mac", small: CGSize(width: 164, height: 164), medium: CGSize(width: 344, height: 164), large: CGSize(width: 344, height: 344)),
        phone("mini", "iPhone mini", 155, 329, 345),
        phone("iphone", "iPhone", 158, 338, 354),
        phone("plus", "iPhone Plus", 170, 364, 382),
        phone("max", "iPhone Pro Max", 170, 364, 382),
    ]
}

struct Cell: Hashable { var x: Int, y: Int }

/// The designer's state: the design being edited, its undo history, and what it's drawn with.
@MainActor @Observable final class Designer {
    private(set) var engine: Engine?
    private(set) var catalog: Catalog?
    private(set) var problem: String?

    private(set) var design = Design(name: "My widget", size: .medium)
    private var past: [Design] = []
    private var future: [Design] = []
    var selected: Int?
    /// The empty cell picked on the stage, where the next block goes.
    var target: Cell?
    var look: Look = .light
    var device = Device.all[0]
    var message: String?

    /// Health history as JSON: the real one once signed in, else nil for the sample year.
    private(set) var history: String?
    private(set) var signedIn = false
    private(set) var client: GoogleClient?
    private(set) var designs: [Design] = []
    private(set) var phoneDesigns: [Design] = []
    var loading = false

    let library = Library()
    let secrets = SecretStore.standard

    init() {
        do {
            let engine = try Engine(host: SystemHost(secrets: secrets))
            self.engine = engine
            catalog = try engine.catalog()
            signedIn = engine.isSignedIn
            client = secrets.get("fitget.client").flatMap { try? JSONDecoder().decode(GoogleClient.self, from: Data($0.utf8)) }
            if let first = catalog?.presets.first(where: { $0.size == .medium }) { design = first }
        } catch {
            problem = error.localizedDescription
        }
        reloadLibrary()
    }

    var frame: CGSize { device.frame(design.size) }
    var canUndo: Bool { !past.isEmpty }
    var canRedo: Bool { !future.isEmpty }

    func reloadLibrary() {
        designs = library.designs()
        phoneDesigns = library.phoneOnly()
    }

    // MARK: Editing

    /// Runs one of the shared editing rules and keeps the result for undo, or shows why it couldn't happen.
    func apply(_ rule: String, _ more: [Any] = []) {
        guard let engine else { return }
        do {
            let result = try engine.edit(rule, design: design, more)
            if let next = result.design {
                commit(next)
                selected = result.selected
            }
            message = result.message
        } catch {
            message = error.localizedDescription
        }
    }

    func commit(_ next: Design) {
        guard next != design else { return }
        past.append(design)
        if past.count > 100 { past.removeFirst() }
        future.removeAll()
        design = next
    }

    func undo() {
        guard let last = past.popLast() else { return }
        future.append(design)
        design = last
        selected = nil
    }

    func redo() {
        guard let next = future.popLast() else { return }
        past.append(design)
        design = next
        selected = nil
    }

    func add(_ block: String) {
        let near: Any = target.map { ["x": $0.x, "y": $0.y] as Any } ?? NSNull()
        apply("addBlock", [block, near])
        target = nil
    }

    func move(_ index: Int, to cell: Cell) { apply("moveBlock", [index, cell.x, cell.y]) }

    /// Moves the selected block one cell, as the arrow keys do.
    func nudge(dx: Int, dy: Int) {
        guard let selected, design.items.indices.contains(selected) else { return }
        let item = design.items[selected]
        move(selected, to: Cell(x: item.x + dx, y: item.y + dy))
    }
    func resize(_ index: Int, w: Int, h: Int) { apply("resizeBlock", [index, w, h]) }
    func remove(_ index: Int) { apply("removeBlock", [index]); selected = nil }
    func duplicate(_ index: Int) { apply("duplicateBlock", [index]) }
    func resizeWidget(_ size: SizeName) { apply("resizeWidget", [size.rawValue]) }

    func setOption(_ index: Int, _ key: String, _ value: OptionValue?, standard: OptionValue?) {
        let plain: (OptionValue?) -> Any = { value in
            switch value {
            case .text(let text)?: return text
            case .number(let number)?: return number
            case nil: return NSNull()
            }
        }
        apply("setOption", [index, key, plain(value), plain(standard)])
    }

    func rename(_ name: String) {
        var next = design
        next.name = name
        commit(next)
    }

    func setTheme(_ theme: String) {
        var next = design
        next.theme = theme
        commit(next)
    }

    func open(_ chosen: Design) {
        commit(chosen)
        selected = nil
    }

    func startEmpty() { open(Design(name: design.name, size: design.size, theme: design.theme)) }

    // MARK: Drawing

    func tree() -> Node? {
        guard let engine else { return nil }
        return try? engine.draw(design, history: history, frame: frame)
    }

    func blockPreview(_ id: String) -> (node: Node, size: CGSize)? {
        guard let engine, let block = catalog?.blocks[id], let size = block.sizes.first, size.count == 2 else { return nil }
        return try? engine.drawBlock(Item(block: id, x: 0, y: 0, w: size[0], h: size[1]), history: history)
    }

    func preview(_ chosen: Design, frame: CGSize) -> Node? { try? engine?.draw(chosen, history: history, frame: frame) }

    func inspection() -> Inspection? {
        guard let engine, let selected, design.items.indices.contains(selected) else { return nil }
        return try? engine.inspect(design, index: selected)
    }

    func geometry() -> Geometry? { try? engine?.geometry(design.size, frame: frame) }

    // MARK: Saving and sending

    func save() {
        do {
            try library.save(design)
            reloadLibrary()
            message = "Saved. Your Mac widgets can show it now."
            WidgetCenter.shared.reloadAllTimelines()
        } catch {
            message = error.localizedDescription
        }
    }

    func delete(_ saved: Design) {
        try? library.delete(saved)
        reloadLibrary()
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// Sends the design, the latest script and, once, the login to the phone through iCloud.
    func sendToPhone() -> Bool {
        guard library.phone.exists, let engine else { return false }
        do {
            try library.phone.send(design)
            try library.phone.install(script: try Engine.phoneScript())
            if signedIn, let login = engine.login { try library.phone.send(login: login) }
            message = "Sent. iCloud can take a minute to bring it to your iPhone."
            reloadLibrary()
            return true
        } catch {
            message = error.localizedDescription
            return false
        }
    }

    func link() -> String? { try? engine?.link(for: design) }

    // MARK: Google

    func useClient(file text: String) throws {
        guard let engine else { return }
        let checked = try engine.checkClient(text)
        secrets.set("fitget.client", try JSONEncoder().encode(checked).text)
        client = checked
    }

    /// Signs in through the browser and a one-time loopback address, then loads real data.
    func signIn() async {
        guard let engine, let client, let scopes = catalog?.scopes else { return }
        do {
            let loopback = try SignIn.Loopback()
            let port = try await loopback.start()
            let request = SignIn.request(client: client, scopes: scopes, port: port)
            NSWorkspace.shared.open(request.url)
            let target = try await loopback.target { target in
                (try? SignIn.code(from: target, request: request, scopes: scopes)) != nil
                    ? "<h1>Signed in</h1><p>You can close this tab and go back to fitget.</p>"
                    : "<h1>Not signed in</h1><p>Go back to fitget to see why.</p>"
            }
            let code = try SignIn.code(from: target, request: request, scopes: scopes)
            try await engine.signIn(code: code, verifier: request.verifier, redirect: request.redirect, client: client)
            signedIn = engine.isSignedIn
            message = "Signed in. Send a design to give your iPhone the login too."
            await refresh()
        } catch {
            message = error.localizedDescription
        }
    }

    /// Fetches the year of history the design needs. Widgets then only fetch what's new.
    func refresh() async {
        guard let engine, signedIn else { return }
        loading = true
        defer { loading = false }
        do {
            history = try await engine.load(design, maxAge: 5 * 60_000, inWidget: false)
            WidgetCenter.shared.reloadAllTimelines()
        } catch {
            message = error.localizedDescription
        }
    }
}
