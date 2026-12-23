import CoreGraphics
import Foundation
@preconcurrency import JavaScriptCore

/// nil as JavaScript's null.
func orNull(_ text: String?) -> Any { text.map { $0 as Any } ?? NSNull() }

public enum EngineError: LocalizedError, Equatable {
    case missing(String)
    case script(String)

    public var errorDescription: String? {
        switch self {
        case .missing(let name): "fitget is missing \(name). Build the app again."
        case .script(let message): message
        }
    }
}

/// fitget.js, the same script the phone runs, in JavaScriptCore. All JavaScript runs on one serial queue;
/// the native host's callbacks come back to it too, so promises resolve where they were made.
public final class Engine: @unchecked Sendable {
    private let queue = DispatchQueue(label: "app.fitget.engine")
    private let context: JSContext
    private let bridge: JSValue
    private var failure: String?

    public init(host: NativeHost) throws {
        guard let context = JSContext() else { throw EngineError.script("JavaScriptCore didn't start.") }
        self.context = context
        context.name = "fitget"
        let shim = try Self.resource("shim")
        let sample = try Self.resource("sample")
        let script = try Self.resource("fitget")
        let bridgeSource = try Self.resource("bridge")
        var failure: String?
        context.exceptionHandler = { _, exception in failure = exception?.toString() }
        context.evaluateScript(shim)
        context.evaluateScript(sample)
        context.evaluateScript("Object.assign(globalThis, createScriptable({}).globals);")
        let run = context.evaluateScript("(async function (fitgetHost) {\n\(script)\n})")
        var api: JSValue?
        let receive: @convention(block) (JSValue) -> Void = { api = $0 }
        run?.call(withArguments: [unsafeBitCast(receive, to: AnyObject.self)])
        guard let api, failure == nil else { throw EngineError.script(failure ?? "fitget.js didn't hand over its engine.") }
        guard let make = context.evaluateScript(bridgeSource), let bridge = make.call(withArguments: [api, context.objectForKeyedSubscript("sampleHistory") as Any]) else {
            throw EngineError.script(failure ?? "The bridge didn't load.")
        }
        self.bridge = bridge
        context.exceptionHandler = { [weak self] _, exception in self?.failure = exception?.toString() }
        bridge.invokeMethod("useHost", withArguments: [Self.native(host, queue: queue, context: context)])
    }

    /// The one-line script that goes to the phone, from the same build as the engine here.
    public static func phoneScript() throws -> String { try resource("fitget.min") }

    static func resource(_ name: String) throws -> String {
        guard let url = Bundle.module.url(forResource: name, withExtension: "js", subdirectory: "Resources"),
              let text = try? String(contentsOf: url, encoding: .utf8) else { throw EngineError.missing("\(name).js") }
        return text
    }

    /// The native host as a JavaScript object for src/engine/host.ts, built in Resources/bridge.js.
    private static func native(_ host: NativeHost, queue: DispatchQueue, context: JSContext) -> JSValue {
        let object: JSValue = JSValue(newObjectIn: context)
        let fetch: @convention(block) (String, JSValue, JSValue) -> Void = { json, resolve, reject in
            guard let request = try? JSONDecoder().decode(HTTPRequest.self, from: Data(json.utf8)) else {
                reject.call(withArguments: ["fitget sent a request it couldn't read."])
                return
            }
            host.fetch(request) { result in
                queue.async {
                    switch result {
                    case .success(let (status, body)): resolve.call(withArguments: [status, body])
                    case .failure(let error): reject.call(withArguments: [error.localizedDescription])
                    }
                }
            }
        }
        let read: @convention(block) (String) -> Any = { orNull(host.read($0)) }
        let write: @convention(block) (String, String) -> Void = { host.write($0, $1) }
        let secret: @convention(block) (String) -> Any = { orNull(host.secret($0)) }
        let setSecret: @convention(block) (String, String) -> Void = { host.setSecret($0, $1) }
        let now: @convention(block) () -> Double = { host.now() }
        // Each block is cast where its type is concrete: JavaScriptCore turns Objective-C blocks into functions.
        let functions: [(String, AnyObject)] = [
            ("fetch", unsafeBitCast(fetch, to: AnyObject.self)), ("read", unsafeBitCast(read, to: AnyObject.self)), ("write", unsafeBitCast(write, to: AnyObject.self)),
            ("secret", unsafeBitCast(secret, to: AnyObject.self)), ("setSecret", unsafeBitCast(setSecret, to: AnyObject.self)), ("now", unsafeBitCast(now, to: AnyObject.self)),
        ]
        for (name, function) in functions { object.setObject(function, forKeyedSubscript: name as NSString) }

        return object
    }

    // MARK: Calling the engine

    private func call(_ name: String, _ arguments: [Any] = []) throws -> JSValue {
        try queue.sync {
            failure = nil
            let value = bridge.invokeMethod(name, withArguments: arguments)
            if let failure { throw EngineError.script(failure) }
            guard let value else { throw EngineError.script("\(name) gave nothing back.") }
            return value
        }
    }

    private func text(_ name: String, _ arguments: [Any] = []) throws -> String {
        let value = try call(name, arguments)
        guard value.isString, let text = value.toString() else { throw EngineError.script("\(name) gave back something other than text.") }
        return text
    }

    private func decode<T: Decodable>(_ type: T.Type, _ name: String, _ arguments: [Any] = []) throws -> T {
        try JSONDecoder().decode(type, from: Data(try text(name, arguments).utf8))
    }

    /// Waits for a promise the engine returns, which settles once the native host has answered.
    private func settle(_ name: String, _ arguments: [Any]) async throws -> String {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<String, Error>) in
            queue.async { [self] in
                failure = nil
                guard let promise = bridge.invokeMethod(name, withArguments: arguments), failure == nil else {
                    return continuation.resume(throwing: EngineError.script(failure ?? "\(name) failed."))
                }
                var done = false
                let ok: @convention(block) (JSValue) -> Void = { value in
                    guard !done else { return }
                    done = true
                    continuation.resume(returning: value.isString ? value.toString() ?? "" : "")
                }
                let fail: @convention(block) (JSValue) -> Void = { error in
                    guard !done else { return }
                    done = true
                    continuation.resume(throwing: EngineError.script(error.forProperty("message")?.toString() ?? error.toString() ?? "\(name) failed."))
                }
                promise.invokeMethod("then", withArguments: [unsafeBitCast(ok, to: AnyObject.self), unsafeBitCast(fail, to: AnyObject.self)])
            }
        }
    }

    private func json<T: Encodable>(_ value: T) throws -> String { try JSONEncoder().encode(value).text }

    public func catalog() throws -> Catalog { try decode(Catalog.self, "catalog") }

    /// Draws a design at a frame in points, with saved history or, when there is none, the sample year.
    public func draw(_ design: Design, history: String? = nil, frame: CGSize) throws -> Node {
        try decode(Node.self, "draw", [try json(design), orNull(history), frame.width, frame.height])
    }

    /// One block on its own, as the library shows it.
    public func drawBlock(_ item: Item, history: String? = nil) throws -> (node: Node, size: CGSize) {
        let node = try decode(Node.self, "drawBlock", [try json(item), orNull(history)])
        return (node, node.extent ?? CGSize(width: 100, height: 100))
    }

    /// The library's blocks for a topic and some words, from src/engine/editor.ts.
    public func find(_ design: Design, topic: String, query: String) throws -> [Found] {
        try decode([Found].self, "find", [try json(design), topic, query])
    }

    /// The sentence that says why a design can't be drawn, or nil when it can.
    public func problem(with design: Design) throws -> String? {
        let value = try call("check", [try json(design)])
        return value.isNull ? nil : value.toString()
    }

    /// Runs one of the editing rules in src/engine/editor.ts: addBlock, moveBlock, resizeBlock and so on.
    public func edit(_ rule: String, _ arguments: [Any]) throws -> EditResult {
        let data = try JSONSerialization.data(withJSONObject: arguments, options: [.fragmentsAllowed])
        return try decode(EditResult.self, "edit", [rule, data.text])
    }

    public func edit(_ rule: String, design: Design, _ more: [Any] = []) throws -> EditResult {
        let object = try JSONSerialization.jsonObject(with: try JSONEncoder().encode(design))
        return try edit(rule, [object] + more)
    }

    /// The inspector's fields for one block of a design.
    public func inspect(_ design: Design, index: Int) throws -> Inspection {
        try decode(Inspection.self, "inspect", [try json(design), index])
    }

    /// Where grid cells sit in a widget of this size and frame.
    public func geometry(_ size: SizeName, frame: CGSize) throws -> Geometry {
        try decode(Geometry.self, "geometry", [size.rawValue, frame.width, frame.height])
    }

    /// The link that opens a design in Scriptable on the iPhone, for its QR code.
    public func link(for design: Design) throws -> String {
        let packed = try text("pack", [try json(design)])
        return "scriptable:///run/fitget?design=" + Data(packed.utf8).base64URL
    }

    /// Checks a Google client file and returns the client, or throws a sentence that says what to fix.
    public func checkClient(_ text: String) throws -> GoogleClient {
        struct Answer: Decodable { var error: String? }
        let answer = try self.text("checkClient", [text])
        if let error = try JSONDecoder().decode(Answer.self, from: Data(answer.utf8)).error { throw EngineError.script(error) }
        return try JSONDecoder().decode(GoogleClient.self, from: Data(answer.utf8))
    }

    /// Fetches what a design needs, keeping each type's history in the host's storage. Returns history JSON.
    public func load(_ design: Design, maxAge: Double = 5 * 60_000, inWidget: Bool) async throws -> String {
        try await settle("load", [try json(design), maxAge, inWidget])
    }

    /// Fetches everything Google has, for the designer's library. Returns history JSON.
    public func loadAll(maxAge: Double = 5 * 60_000) async throws -> String { try await settle("loadAll", [maxAge]) }

    /// Finishes a Google sign-in with the code from the loopback redirect. The login lands in the host's secrets.
    public func signIn(code: String, verifier: String, redirect: String, client: GoogleClient) async throws {
        let fields = ["code": code, "verifier": verifier, "redirect": redirect, "id": client.clientId, "secret": client.clientSecret]
        _ = try await settle("signIn", [try json(fields)])
    }

    public var isSignedIn: Bool { (try? call("signedIn").toBool()) ?? false }

    /// The login as the phone keeps it, to send to the iPhone once through iCloud.
    public var login: String? {
        guard let value = try? call("login"), value.isString else { return nil }
        return value.toString()
    }
}
