import FitgetKit
import XCTest

/// The host contract from test/contract/host-contract.ts, for the Mac's hosts.
/// Every host must give back what it was given, answer missing values with nil, and report failed requests.
class HostContract: XCTestCase {
    func makeHost() throws -> NativeHost { throw XCTSkip("Abstract") }

    func testStorageKeepsWhatItWasGiven() throws {
        let host = try makeHost()
        XCTAssertNil(host.read("contract-missing"))
        host.write("contract-steps", #"{"since":"2026-01-01"}"#)
        XCTAssertEqual(host.read("contract-steps"), #"{"since":"2026-01-01"}"#)
        host.write("contract-steps", "[]")
        XCTAssertEqual(host.read("contract-steps"), "[]")
    }

    func testSecretsKeepWhatTheyWereGiven() throws {
        let host = try makeHost()
        let key = "fitget.contract.\(UUID().uuidString)"
        XCTAssertNil(host.secret(key))
        host.setSecret(key, "one")
        host.setSecret(key, "two")
        XCTAssertEqual(host.secret(key), "two")
        (host as? SystemHost)?.forget(key)
    }

    func testTheClockIsMillisecondsSince1970() throws {
        let now = try makeHost().now()
        XCTAssertGreaterThan(now, 1_700_000_000_000)
        XCTAssertEqual(now, now.rounded())
    }

    func testAFailedRequestIsAnError() async throws {
        let host = try makeHost()
        let request = HTTPRequest(url: "http://127.0.0.1:9/", method: "GET", headers: [:], body: nil, timeout: 2)
        let result = await withCheckedContinuation { continuation in host.fetch(request) { continuation.resume(returning: $0) } }
        if case .success(let (status, _)) = result { XCTAssertGreaterThanOrEqual(status, 400) }
    }
}

final class FakeHostContract: HostContract {
    override func makeHost() throws -> NativeHost {
        FakeHost { _ in .failure(URLError(.cannotConnectToHost)) }
    }
}

final class SystemHostContract: HostContract {
    override func makeHost() throws -> NativeHost {
        let folder = FileManager.default.temporaryDirectory.appending(path: "fitget-contract-\(UUID().uuidString)")
        return SystemHost(folder: folder, secrets: .file(folder.appending(path: "secrets.json")))
    }
}

final class KeychainHostContract: HostContract {
    override func makeHost() throws -> NativeHost {
        let folder = FileManager.default.temporaryDirectory.appending(path: "fitget-contract-\(UUID().uuidString)")
        return SystemHost(folder: folder, secrets: .keychain(Keychain(service: "fitget-tests")))
    }
}
