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
    /// A file in the App Group container. macOS lets only the app and its widget open that folder (other apps
    /// and the Terminal are refused, as the spike found), and a free Apple ID can sign an App Group but not a
    /// shared keychain group. So with a group, this is how the app hands the login to its widget.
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

    public func set(_ key: String, _ value: String?) {
        switch self {
        case .file(let url):
            var values = all(url)
            values[key] = value
            try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try? JSONEncoder().encode(values).write(to: url, options: .atomic)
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
    public func setSecret(_ key: String, _ value: String) { secrets.set(key, value) }
    public func now() -> Double { (Date().timeIntervalSince1970 * 1000).rounded() }

    /// Removes a secret, for signing out and for tests.
    public func forget(_ key: String) { secrets.set(key, nil) }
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

/// The folder the app and the widget share: the App Group container, named in Info.plist as FitgetAppGroup.
public enum SharedFolder {
    public static var group: String? { (Bundle.main.object(forInfoDictionaryKey: "FitgetAppGroup") as? String).flatMap { $0.isEmpty ? nil : $0 } }

    public static var url: URL {
        if let group, let url = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) { return url }
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appending(path: "fitget")
        try? FileManager.default.createDirectory(at: support, withIntermediateDirectories: true)
        return support
    }
}
