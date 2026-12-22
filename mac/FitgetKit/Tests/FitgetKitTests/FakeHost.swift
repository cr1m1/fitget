import FitgetKit
import Foundation

/// A host that keeps everything in memory and answers requests from a function, like test/fake-host.ts.
final class FakeHost: NativeHost, @unchecked Sendable {
    var files: [String: String] = [:]
    var secrets: [String: String] = [:]
    var requests: [HTTPRequest] = []
    var clock: Double = 1_797_000_000_000
    let respond: (HTTPRequest) -> Result<(Int, String), Error>

    init(respond: @escaping (HTTPRequest) -> Result<(Int, String), Error> = { _ in .success((500, "{}")) }) {
        self.respond = respond
    }

    func fetch(_ request: HTTPRequest, completion: @escaping @Sendable (Result<(Int, String), Error>) -> Void) {
        requests.append(request)
        let answer = respond(request)
        DispatchQueue.global().async { completion(answer) }
    }

    func read(_ name: String) -> String? { files[name] }
    func write(_ name: String, _ text: String) { files[name] = text }
    func secret(_ key: String) -> String? { secrets[key] }
    func setSecret(_ key: String, _ value: String) { secrets[key] = value }
    func now() -> Double { clock }
}
