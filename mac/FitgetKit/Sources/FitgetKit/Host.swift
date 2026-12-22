import Foundation
import Security

/// One HTTP request from the engine, as src/engine/host.ts describes it.
public struct HTTPRequest: Codable, Sendable {
    public var url: String
    public var method: String
    public var headers: [String: String]
    public var body: String?
    public var timeout: Double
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

/// The real host: URLSession, files in the shared folder, and the keychain.
public final class SystemHost: NativeHost, @unchecked Sendable {
    let folder: URL
    let keychain: Keychain
    let session: URLSession

    public init(folder: URL = SharedFolder.url, keychain: Keychain = Keychain(), session: URLSession = .shared) {
        self.folder = folder
        self.keychain = keychain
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
            completion(.success((status, String(decoding: data ?? Data(), as: UTF8.self))))
        }.resume()
    }

    private func file(_ name: String) -> URL { folder.appending(path: "history").appending(path: "\(name).json") }

    public func read(_ name: String) -> String? { try? String(contentsOf: file(name), encoding: .utf8) }

    public func write(_ name: String, _ text: String) {
        let url = file(name)
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? Data(text.utf8).write(to: url, options: .atomic)
    }

    public func secret(_ key: String) -> String? { keychain.get(key) }
    public func setSecret(_ key: String, _ value: String) { keychain.set(key, value) }
    public func now() -> Double { (Date().timeIntervalSince1970 * 1000).rounded() }

    /// Removes a secret, for signing out and for tests.
    public func forget(_ key: String) { keychain.remove(key) }
}

/// Generic passwords in the keychain. The app and its widget share them through an access group.
public struct Keychain: Sendable {
    public let service: String
    public let accessGroup: String?

    public init(service: String = "fitget", accessGroup: String? = SharedFolder.keychainGroup) {
        self.service = service
        self.accessGroup = accessGroup
    }

    private func query(_ key: String) -> [String: Any] {
        var query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: key]
        if let accessGroup { query[kSecAttrAccessGroup as String] = accessGroup; query[kSecUseDataProtectionKeychain as String] = true }
        return query
    }

    public func get(_ key: String) -> String? {
        var query = query(key)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data else { return nil }
        return String(decoding: data, as: UTF8.self)
    }

    public func set(_ key: String, _ value: String) {
        let data = Data(value.utf8)
        let status = SecItemUpdate(query(key) as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if status == errSecItemNotFound {
            var add = query(key)
            add[kSecValueData as String] = data
            SecItemAdd(add as CFDictionary, nil)
        }
    }

    public func remove(_ key: String) { SecItemDelete(query(key) as CFDictionary) }
}

/// The folder the app and the widget share: the App Group container, named in Info.plist as FitgetAppGroup.
public enum SharedFolder {
    public static var group: String? { (Bundle.main.object(forInfoDictionaryKey: "FitgetAppGroup") as? String).flatMap { $0.isEmpty ? nil : $0 } }
    /// Keychain items are shared under the same name as the group.
    public static var keychainGroup: String? { Bundle.main.object(forInfoDictionaryKey: "FitgetKeychainGroup") as? String }

    public static var url: URL {
        if let group, let url = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) { return url }
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appending(path: "fitget")
        try? FileManager.default.createDirectory(at: support, withIntermediateDirectories: true)
        return support
    }
}
