import AppKit
import FitgetKit
import Observation
import SwiftUI
import WidgetKit

/// What the canvas shows: the widget up close to edit, or in place on a device at its true size.
enum StageMode: String, CaseIterable, Identifiable {
    case edit, iphone, mac
    var id: String { rawValue }
    var title: String {
        switch self {
        case .edit: "Edit"
        case .iphone: "On iPhone"
        case .mac: "On Mac"
        }
    }

    /// Widget sizes in points: a Mac's own, or an iPhone's from the table in src/engine/designs.ts.
    func frame(_ size: SizeName) -> CGSize {
        let sizes: (short: CGFloat, wide: CGFloat, tall: CGFloat) = self == .mac ? (164, 344, 344) : (158, 338, 354)
        return CGSize(width: size == .small ? sizes.short : sizes.wide, height: size == .large ? sizes.tall : sizes.short)
    }
}

enum LibraryTab: String { case designs, blocks }

struct Cell: Hashable { var x: Int, y: Int }

/// A sentence for the person. Problems stay until they're read; news goes away by itself.
struct Notice: Equatable, Identifiable {
    enum Kind { case news, problem }
    let id = UUID()
    var text: String
    var kind: Kind
    var canUndo = false
}

/// The sheet after "Add to Mac" or "Send to iPhone": how it went, and what's left to do by hand.
struct Guide: Identifiable {
    enum Destination { case mac, iphone }
    enum Delivery: Equatable { case done, byCode, failed(String) }
    let id = UUID()
    var destination: Destination
    var delivery: Delivery
    var design: Design
}

/// The designer's state: the design being edited, its undo history, and what it's drawn with.
@MainActor @Observable final class Designer {
    private(set) var engine: Engine?
    private(set) var catalog: Catalog?
    private(set) var problem: String?

    private(set) var design = Design(name: "My widget", size: .medium)
    private var past: [Design] = []
    private var future: [Design] = []
    var selected: Int?
    /// The empty cell picked on the canvas, where the next block goes.
    var target: Cell?

    var tab: LibraryTab { didSet { Self.settings.set(tab.rawValue, forKey: "tab") } }
    var mode: StageMode { didSet { Self.settings.set(mode.rawValue, forKey: "mode") } }
    var look: Look { didSet { Self.settings.set(look.rawValue, forKey: "look") } }
    var notice: Notice?
    var guide: Guide?
    var showSetup = false

    /// Health history as JSON: the real one once signed in, else nil for the sample year.
    private(set) var history: String? { didSet { drawn.removeAll() } }
    private(set) var signedIn = false
    /// Google no longer accepts the login. Saved numbers still show.
    private(set) var expired = false
    private(set) var waitingForGoogle = false
    private(set) var loading = false
    private(set) var updated: Date?
    private(set) var client: GoogleClient?
    private(set) var designs: [Design] = []
    private(set) var phoneDesigns: [Design] = []

    let library = Library()
    let secrets = SecretStore.standard
    private static let settings = UserDefaults.standard

    /// Drawings of designs and blocks, which the library asks for on every change.
    private struct Picture: Hashable { var design: Design; var width: CGFloat; var height: CGFloat }
    @ObservationIgnored private var drawn: [Picture: Node] = [:]

    init() {
        let settings = Self.settings
        tab = settings.string(forKey: "tab").flatMap(LibraryTab.init) ?? .designs
        mode = settings.string(forKey: "mode").flatMap(StageMode.init) ?? .edit
        look = settings.string(forKey: "look").flatMap(Look.init) ?? .light
        SharedFolder.prepare()
        do {
            let engine = try Engine(host: SystemHost(secrets: secrets))
            self.engine = engine
            catalog = try engine.catalog()
            signedIn = engine.isSignedIn
            client = secrets.get("fitget.client").flatMap { try? JSONDecoder().decode(GoogleClient.self, from: Data($0.utf8)) }
        } catch {
            problem = error.localizedDescription
        }
        reloadLibrary()
        if let first = designs.last ?? catalog?.presets.first(where: { $0.size == .large }) { design = first }
    }

    var frame: CGSize { mode.frame(design.size) }
    var canUndo: Bool { !past.isEmpty }
    var canRedo: Bool { !future.isEmpty }
    var isEmpty: Bool { design.items.isEmpty }
    /// Whether the library has this design exactly as it is now.
    var isSaved: Bool { designs.contains(design) }

    func reloadLibrary() {
        designs = library.designs()
        phoneDesigns = library.phoneOnly()
    }

    func say(_ text: String, _ kind: Notice.Kind = .news, canUndo: Bool = false) {
        notice = Notice(text: text, kind: kind, canUndo: canUndo)
        AccessibilityNotification.Announcement(text).post()
    }

    // MARK: Editing

    /// Runs one of the shared editing rules and keeps the result for undo, or says why it couldn't happen.
    func apply(_ rule: String, _ more: [Any] = []) {
        guard let engine else { return }
        do {
            let result = try engine.edit(rule, design: design, more)
            notice = nil
            if let next = result.design {
                commit(next)
                selected = result.selected
            }
            if let message = result.message { say(message, result.design == nil ? .problem : .news, canUndo: result.design != nil) }
        } catch {
            say(error.localizedDescription, .problem)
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
        restore(last)
    }

    func redo() {
        guard let next = future.popLast() else { return }
        past.append(design)
        restore(next)
    }

    private func restore(_ other: Design) {
        design = other
        selected = nil
        target = nil
        notice = nil
    }

    /// Adds a block from the library, where the person picked a cell or else in the first free place.
    func add(_ item: Item) {
        var values: [Any] = [item.block, target.map { ["x": $0.x, "y": $0.y] as Any } ?? NSNull()]
        if let options = item.options { values.append(options.mapValues(Self.plain)) }
        mode = .edit
        apply("addBlock", values)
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

    func resizeWidget(_ size: SizeName) {
        guard size != design.size else { return }
        target = nil
        apply("resizeWidget", [size.rawValue])
    }

    private static func plain(_ value: OptionValue) -> Any {
        switch value {
        case .text(let text): text
        case .number(let number): number
        }
    }

    func setOption(_ index: Int, _ key: String, _ value: OptionValue?, standard: OptionValue?) {
        apply("setOption", [index, key, value.map(Self.plain) ?? NSNull(), standard.map(Self.plain) ?? NSNull()])
    }

    func rename(_ name: String) {
        var next = design
        let trimmed = name.trimmingCharacters(in: .whitespaces)
        next.name = trimmed.isEmpty ? "My widget" : String(trimmed.prefix(24))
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
        target = nil
        notice = nil
    }

    func startEmpty(_ size: SizeName) {
        open(Design(name: "My widget", size: size))
        mode = .edit
        tab = .blocks
    }

    /// Picks an empty cell on the canvas and shows the blocks that can go there.
    func pick(_ cell: Cell?) {
        target = cell
        selected = nil
        if cell != nil { tab = .blocks }
    }

    func select(_ index: Int?) {
        selected = index
        target = nil
    }

    // MARK: Drawing

    /// A design drawn at a frame. Reads `history`, so views draw again when new data arrives.
    func picture(of chosen: Design, frame: CGSize) -> Node? {
        let history = history
        let key = Picture(design: chosen, width: frame.width, height: frame.height)
        if let known = drawn[key] { return known }
        guard let node = try? engine?.draw(chosen, history: history, frame: frame) else { return nil }
        if drawn.count > 300 { drawn.removeAll() }
        drawn[key] = node
        return node
    }

    func tree() -> Node? { picture(of: design, frame: frame) }

    /// One block on its own, as the library shows it.
    func picture(of item: Item) -> Node? {
        let history = history
        let key = Picture(design: Design(name: "", size: .large, theme: "block", items: [item]), width: 0, height: 0)
        if let known = drawn[key] { return known }
        guard let node = try? engine?.drawBlock(item, history: history).node else { return nil }
        drawn[key] = node
        return node
    }

    func find(topic: String, words: String) -> [Found] { (try? engine?.find(design, topic: topic, query: words)) ?? [] }

    func inspection() -> Inspection? {
        guard let engine, let selected, design.items.indices.contains(selected) else { return nil }
        return try? engine.inspect(design, index: selected)
    }

    func geometry() -> Geometry? { try? engine?.geometry(design.size, frame: frame) }

    // MARK: Saving and sending

    @discardableResult func save() -> String? {
        do {
            try library.save(design)
            reloadLibrary()
            WidgetCenter.shared.reloadAllTimelines()
            return nil
        } catch {
            return "fitget couldn't save this design. \(error.localizedDescription)"
        }
    }

    /// Command-S: saves without the guide.
    func saveQuietly() {
        if let failure = save() { say(failure, .problem) } else { say("Saved to My designs.") }
    }

    func addToMac() {
        let failure = save()
        guide = Guide(destination: .mac, delivery: failure.map { .failed($0) } ?? .done, design: design)
    }

    /// Sends the design, the latest script and the login to the phone through iCloud, or shows a code to scan.
    func sendToPhone() {
        guide = Guide(destination: .iphone, delivery: deliver(), design: design)
    }

    private func deliver() -> Guide.Delivery {
        guard library.phone.exists, let engine else { return .byCode }
        do {
            try library.phone.send(design)
            try library.phone.install(script: try Engine.phoneScript())
            if signedIn, let login = engine.login { try library.phone.send(login: login) }
        } catch {
            return .failed("fitget couldn't write to Scriptable's iCloud folder. \(error.localizedDescription)")
        }
        save()
        reloadLibrary()
        return .done
    }

    func delete(_ saved: Design) {
        do {
            try library.delete(saved)
            say("Deleted “\(saved.name)”.")
        } catch {
            say("fitget couldn't delete this design. \(error.localizedDescription)", .problem)
        }
        reloadLibrary()
        WidgetCenter.shared.reloadAllTimelines()
    }

    func link(for design: Design) -> String? { try? engine?.link(for: design) }

    // MARK: Google

    func useClient(file text: String) throws {
        guard let engine else { return }
        let checked = try engine.checkClient(text)
        try secrets.set("fitget.client", try JSONEncoder().encode(checked).text)
        client = checked
    }

    /// The one button for data: whatever comes next, from setting up to signing in again.
    func connect() {
        if client == nil { showSetup = true } else { Task { await signIn() } }
    }

    /// Signs in through the browser and a one-time loopback address, then loads real data.
    func signIn() async {
        guard let engine, let client, let scopes = catalog?.scopes else { return }
        waitingForGoogle = true
        defer { waitingForGoogle = false }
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
            NSApp.activate()
            guard signedIn else {
                return say("Google signed you in, but fitget couldn't keep the login on this Mac. Check that your disk isn't full, then try again.", .problem)
            }
            expired = false
            say("Signed in. Fetching your data. The first time takes about a minute.")
            await refresh()
        } catch {
            say(error.localizedDescription, .problem)
        }
    }

    /// Fetches what the open design needs first, then everything else for the library.
    func refresh() async {
        guard let engine, signedIn, !loading else { return }
        loading = true
        defer { loading = false }
        do {
            let first = try await engine.load(design, maxAge: 5 * 60_000, inWidget: false)
            if history == nil { history = first }
            history = try await engine.loadAll()
            updated = .now
            expired = false
            WidgetCenter.shared.reloadAllTimelines()
        } catch {
            expired = error.localizedDescription.contains("sign-in has expired")
            say(expired ? "Your Google sign-in has expired. Sign in again to get new data." : "fitget couldn't get your data. \(error.localizedDescription)", .problem)
            // Numbers from last time beat made-up ones.
            if history == nil { history = try? await engine.load(design, maxAge: 1e15, inWidget: true) }
        }
    }
}
