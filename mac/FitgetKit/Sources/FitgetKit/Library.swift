import Foundation

/// Where designs live. The Mac keeps its own in the shared folder, where the widget reads them, and sends
/// copies to the phone's iCloud folder. Designs that only the phone has show up read-only.
public struct Library: Sendable {
    public let folder: URL
    public let phone: PhoneFolder

    public init(folder: URL = SharedFolder.url, phone: PhoneFolder = PhoneFolder()) {
        self.folder = folder
        self.phone = phone
    }

    var file: URL { folder.appending(path: "designs.json") }

    public func designs() -> [Design] { Self.read(file) }

    /// Designs on the phone that the Mac doesn't have.
    public func phoneOnly() -> [Design] {
        let mine = designs()
        return phone.designs().filter { theirs in !mine.contains { $0.isSame(as: theirs) } }
    }

    /// Saves a design, replacing one with the same size and name. Newest goes last.
    public func save(_ design: Design) throws {
        try Self.write(Self.replacing(designs(), with: design), to: file)
    }

    public func delete(_ design: Design) throws {
        try Self.write(designs().filter { !$0.isSame(as: design) }, to: file)
    }

    static func replacing(_ designs: [Design], with design: Design) -> [Design] {
        designs.filter { !$0.isSame(as: design) } + [design]
    }

    static func read(_ url: URL) -> [Design] {
        guard let data = try? Data(contentsOf: url) else { return [] }
        // One design the Mac doesn't understand shouldn't hide the rest.
        let raw = (try? JSONSerialization.jsonObject(with: data)) as? [Any] ?? []
        return raw.compactMap { item in
            guard let json = try? JSONSerialization.data(withJSONObject: item) else { return nil }
            return try? JSONDecoder().decode(Design.self, from: json)
        }
    }

    /// Writes through a temporary file, so iCloud and the widget never see half a file.
    static func write(_ value: some Encodable, to url: URL) throws {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        try encoder.encode(value).write(to: url, options: .atomic)
    }
}

/// Scriptable's folder in iCloud Drive, which the iPhone syncs: the script, the designs and a login on its way.
public struct PhoneFolder: Sendable {
    public let url: URL

    public init(url: URL = FileManager.default.homeDirectoryForCurrentUser.appending(path: "Library/Mobile Documents/iCloud~dk~simonbs~Scriptable/Documents")) {
        self.url = url
    }

    /// Scriptable's folder is only there once Scriptable has synced with iCloud on this Apple Account.
    public var exists: Bool { FileManager.default.fileExists(atPath: url.path) }

    public func designs() -> [Design] { Library.read(url.appending(path: "fitget/designs.json")) }

    /// Sends a design to the phone, replacing one with the same size and name, as the web designer does.
    public func send(_ design: Design) throws {
        try Library.write(Library.replacing(designs(), with: design), to: url.appending(path: "fitget/designs.json"))
    }

    /// Puts the script where Scriptable finds it. The one-line build, so nothing breaks if it's ever pasted.
    public func install(script: String) throws {
        try Data(script.utf8).write(to: url.appending(path: "fitget.js"), options: .atomic)
    }

    /// The login goes to the phone once; fitget moves it into the phone's Keychain and deletes this file.
    public func send(login: String) throws {
        let file = url.appending(path: "fitget/login.json")
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(login.utf8).write(to: file, options: .atomic)
    }
}
