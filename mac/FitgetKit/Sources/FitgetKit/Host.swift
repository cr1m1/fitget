import Foundation
import Security

/// One HTTP request from the engine, as src/engine/host.ts describes it.
public struct HTTPRequest: Codable, Sendable {
    public var url: String
    public var method: String
    public var headers: [String: String]
    public var body: String?
    public var timeout: Double

    public init(url: String, method: String = "GET", headers: [String: String] = [:], body: String? = nil, timeout: Double = 15) {
        self.url = url
        self.method = method
        self.headers = headers
        self.body = body
        self.timeout = timeout
    }
}

/// The host contract on the Mac: the network, storage, secrets and the clock. The same cases as
/// test/contract/host-contract.ts run against every implementation in HostContractTests.
public protocol NativeHost: AnyObject, Sendable {
    /// Calls back with the status and the body, or an error when the network fails.
    func fetch(_ request: HTTPRequest, completion: @escaping @Sendable (Result<(Int, String), Error>) -> Void)
    func read(_ name: String) -> String?
    func write(_ name: String, _ text: String)
    func secret(_ key: String) -> String?
    func setSecret(_ key: String, _ value: String)
    func now() -> Double
}

/// Where the login is kept.
public enum SecretStore: Sendable {
    /// A file in the shared folder, readable by this user only. A free Apple ID can sign an App Group but not a
    /// shared keychain group, so this is how the app hands the login to its widget.
    case file(URL)
    /// The keychain, for builds without an App Group, such as tests.
    case keychain(Keychain)

    public static var standard: SecretStore {
        SharedFolder.group != nil ? .file(SharedFolder.url.appending(path: "secrets.json")) : .keychain(Keychain())
    }

    private func all(_ url: URL) -> [String: String] {
        (try? JSONDecoder().decode([String: String].self, from: Data(contentsOf: url))) ?? [:]
    }

    public func get(_ key: String) -> String? {
        switch self {
        case .file(let url): all(url)[key]
        case .keychain(let keychain): keychain.get(key)
        }
    }

    public func set(_ key: String, _ value: String?) throws {
        switch self {
        case .file(let url):
            var values = all(url)
            values[key] = value
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try JSONEncoder().encode(values).write(to: url, options: .atomic)
            try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
        case .keychain(let keychain):
            if let value { keychain.set(key, value) } else { keychain.remove(key) }
        }
    }
}

/// The real host: URLSession, files in the shared folder, and the login in the secret store.
public final class SystemHost: NativeHost, @unchecked Sendable {
    let folder: URL
    let secrets: SecretStore
    let session: URLSession

    public init(folder: URL = SharedFolder.url, secrets: SecretStore = .standard, session: URLSession = .shared) {
        self.folder = folder
        self.secrets = secrets
        self.session = session
    }

    public func fetch(_ request: HTTPRequest, completion: @escaping @Sendable (Result<(Int, String), Error>) -> Void) {
        guard let url = URL(string: request.url) else { return completion(.failure(URLError(.badURL))) }
        var urlRequest = URLRequest(url: url, timeoutInterval: request.timeout)
        urlRequest.httpMethod = request.method
        for (name, value) in request.headers { urlRequest.setValue(value, forHTTPHeaderField: name) }
        urlRequest.httpBody = request.body.map { Data($0.utf8) }
        session.dataTask(with: urlRequest) { data, response, error in
            if let error { return completion(.failure(error)) }
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            completion(.success((status, (data ?? Data()).text)))
        }.resume()
    }

    private func file(_ name: String) -> URL { folder.appending(path: "history").appending(path: "\(name).json") }

    public func read(_ name: String) -> String? { try? String(contentsOf: file(name), encoding: .utf8) }

    public func write(_ name: String, _ text: String) {
        let url = file(name)
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? Data(text.utf8).write(to: url, options: .atomic)
    }

    public func secret(_ key: String) -> String? { secrets.get(key) }
    public func setSecret(_ key: String, _ value: String) { try? secrets.set(key, value) }
    public func now() -> Double { (Date().timeIntervalSince1970 * 1000).rounded() }

    /// Removes a secret, for signing out and for tests.
    public func forget(_ key: String) { try? secrets.set(key, nil) }
}

/// Generic passwords in this user's login keychain.
public struct Keychain: Sendable {
    public let service: String

    public init(service: String = "fitget") {
        self.service = service
    }

    private func query(_ key: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: key]
    }

    public func get(_ key: String) -> String? {
        var query = query(key)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data else { return nil }
        return data.text
    }

    public func set(_ key: String, _ value: String) {
        let data = Data(value.utf8)
        let status = SecItemUpdate(query(key) as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if status == errSecItemNotFound {
            var add = query(key)
            add[kSecValueData as String] = data
            _ = SecItemAdd(add as CFDictionary, nil)
        }
    }

    public func remove(_ key: String) { _ = SecItemDelete(query(key) as CFDictionary) }
}

/// The folder the app and the widget share. It's the App Group container when macOS lets the app use it, which
/// takes a signature from a team. Otherwise it's a folder in Application Support that the widget's entitlements
/// also allow. The app decides at launch and leaves a note there, so both always use the same one.
public enum SharedFolder {
    public static var group: String? { (Bundle.main.object(forInfoDictionaryKey: "FitgetAppGroup") as? String).flatMap { $0.isEmpty ? nil : $0 } }

    private static var container: URL? { group.flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) } }

    /// The person's own Application Support, also from inside the widget's sandbox, where the home folder is another one.
    static var support: URL {
        let home = getpwuid(getuid()).flatMap { $0.pointee.pw_dir }.map { String(cString: $0) } ?? NSHomeDirectory()
        return URL(fileURLWithPath: home).appending(path: "Library/Application Support/fitget")
    }

    public static var url: URL { choose(container: container, support: support) }

    /// Checks at launch which folder works. Only the app calls this.
    public static func prepare() { prepare(container: container, support: support) }

    static let note = "shared-here"

    static func choose(container: URL?, support: URL) -> URL {
        guard let container, !FileManager.default.fileExists(atPath: support.appending(path: note).path) else { return support }
        return container
    }

    static func prepare(container: URL?, support: URL) {
        let files = FileManager.default
        guard let container else { return }
        let mark = support.appending(path: note)
        if isWritable(container) {
            guard files.fileExists(atPath: mark.path) else { return }
            // The group works now, so bring over what was saved while it didn't.
            for name in ["designs.json", "secrets.json", "history"] where !files.fileExists(atPath: container.appending(path: name).path) {
                try? files.moveItem(at: support.appending(path: name), to: container.appending(path: name))
            }
            try? files.removeItem(at: mark)
        } else {
            try? files.createDirectory(at: support, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
            try? Data().write(to: mark)
        }
    }

    /// macOS gives a container's address even when it won't let the app write there, so this tries.
    static func isWritable(_ folder: URL) -> Bool {
        let probe = folder.appending(path: ".fitget-\(UUID().uuidString)")
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try Data().write(to: probe)
            try FileManager.default.removeItem(at: probe)
            return true
        } catch {
            return false
        }
    }
}
