import CryptoKit
import Foundation
import Network

/// Google sign-in for a Desktop app client: the browser comes back to a one-time loopback address on this
/// Mac, with PKCE, as Google asks of installed apps. The engine then trades the code for a login.
public enum SignIn {
    public struct Request: Sendable {
        public var url: URL
        public var redirect: String
        public var verifier: String
        public var state: String
    }

    static func random() -> String {
        var generator = SystemRandomNumberGenerator()
        return Data((0..<32).map { _ in UInt8.random(in: 0...255, using: &generator) }).base64URL
    }

    /// The consent page's address for a client and a loopback port.
    public static func request(client: GoogleClient, scopes: [String], port: UInt16) -> Request {
        let verifier = random(), state = random()
        let redirect = "http://127.0.0.1:\(port)/"
        let challenge = Data(SHA256.hash(data: Data(verifier.utf8))).base64URL
        var parts = URLComponents()
        parts.scheme = "https"
        parts.host = "accounts.google.com"
        parts.path = "/o/oauth2/v2/auth"
        parts.queryItems = [
            .init(name: "client_id", value: client.clientId), .init(name: "redirect_uri", value: redirect),
            .init(name: "response_type", value: "code"), .init(name: "scope", value: scopes.joined(separator: " ")),
            .init(name: "access_type", value: "offline"),
            .init(name: "prompt", value: "consent"), // without it, Google may leave out the lasting login on a repeat sign-in
            .init(name: "state", value: state),
            .init(name: "code_challenge", value: challenge), .init(name: "code_challenge_method", value: "S256"),
        ]
        // Every part above is fixed or percent-encoded by URLComponents, so the address always forms.
        return Request(url: parts.url ?? URL(fileURLWithPath: "/"), redirect: redirect, verifier: verifier, state: state)
    }

    public enum Failure: LocalizedError, Equatable {
        case denied(String), wrongState, missingScopes
        public var errorDescription: String? {
            switch self {
            case .denied(let reason): "Google didn't sign you in (\(reason)). Try again."
            case .wrongState: "That sign-in didn't come from this window. Try again."
            case .missingScopes: "fitget needs all four permissions. Sign in again and tick every box."
            }
        }
    }

    /// Reads the code from the address Google sent the browser back to.
    public static func code(from target: String, request: Request, scopes: [String]) throws -> String {
        let items = URLComponents(string: "http://127.0.0.1\(target)")?.queryItems ?? []
        let value = { (name: String) in items.first { $0.name == name }?.value }
        if let error = value("error") { throw Failure.denied(error) }
        guard value("state") == request.state else { throw Failure.wrongState }
        let granted = Set((value("scope") ?? "").split(separator: " ").map(String.init))
        guard scopes.allSatisfy(granted.contains) else { throw Failure.missingScopes }
        guard let code = value("code") else { throw Failure.denied("no code") }
        return code
    }

    /// Listens once on a free loopback port and answers the browser with a short page.
    public final class Loopback: @unchecked Sendable {
        let listener: NWListener
        public private(set) var port: UInt16 = 0

        public init() throws {
            let parameters = NWParameters.tcp
            parameters.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: .any)
            listener = try NWListener(using: parameters)
        }

        /// Starts listening and returns the port.
        public func start() async throws -> UInt16 {
            try await withCheckedThrowingContinuation { continuation in
                let once = Once()
                listener.stateUpdateHandler = { [self] state in
                    switch state {
                    case .ready:
                        guard once.claim() else { return }
                        port = listener.port?.rawValue ?? 0
                        continuation.resume(returning: port)
                    case .failed(let error):
                        guard once.claim() else { return }
                        continuation.resume(throwing: error)
                    default: break
                    }
                }
                listener.newConnectionHandler = { _ in }
                listener.start(queue: .global())
            }
        }

        /// Waits for the browser's request and returns its path and query.
        public func target(reply: @escaping @Sendable (String) -> String) async throws -> String {
            try await withCheckedThrowingContinuation { continuation in
                let once = Once()
                listener.newConnectionHandler = { [self] connection in
                    connection.start(queue: .global())
                    connection.receive(minimumIncompleteLength: 1, maximumLength: 64 * 1024) { data, _, _, error in
                        let head = (data ?? Data()).text.split(separator: "\r\n").first ?? ""
                        let parts = head.split(separator: " ")
                        guard parts.count > 1, parts[0] == "GET", parts[1].contains("state="), once.claim() else { return connection.cancel() }
                        let target = String(parts[1])
                        let body = reply(target)
                        let response = "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)"
                        connection.send(content: Data(response.utf8), completion: .contentProcessed { _ in connection.cancel() })
                        self.listener.cancel()
                        if let error { continuation.resume(throwing: error) } else { continuation.resume(returning: target) }
                    }
                }
            }
        }
    }
}

/// True the first time only, from any thread.
final class Once: @unchecked Sendable {
    private let lock = NSLock()
    private var used = false
    func claim() -> Bool { lock.withLock { defer { used = true }; return !used } }
}

extension Data {
    /// The bytes as UTF-8 text, or empty when they aren't text.
    public var text: String { String(bytes: self, encoding: .utf8) ?? "" }

    var base64URL: String {
        base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
}
