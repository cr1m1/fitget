import CoreGraphics
import Foundation

// The widget tree fitget.js draws on the Scriptable stand-in (designer/shim.js), as JSON.
// NodeView draws it with SwiftUI. The web designer reads the same tree in web/src/render.ts.

public struct Tone: Codable, Hashable, Sendable { public var hex: String; public var alpha: Double }
/// A colour for light and for dark appearance.
public struct Paint: Codable, Hashable, Sendable { public var light: Tone; public var dark: Tone }
public struct FontSpec: Codable, Hashable, Sendable { public var size: Double; public var weight: String; public var rounded: Bool }
public struct Extent: Codable, Hashable, Sendable { public var width: CGFloat; public var height: CGFloat }
public struct Gradient: Codable, Hashable, Sendable { public var colors: [Paint] }
public struct Ring: Codable, Hashable, Sendable {
    public var value, thickness: CGFloat
    public var progressColor, trackColor: Paint
}

/// One step of a drawn path: a letter (M, L, R or E) or a number.
public enum Step: Codable, Hashable, Sendable {
    case word(String), number(CGFloat)

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let number = try? container.decode(CGFloat.self) { self = .number(number) } else { self = .word(try container.decode(String.self)) }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .word(let word): try container.encode(word)
        case .number(let number): try container.encode(number)
        }
    }

    var number: CGFloat { if case .number(let value) = self { value } else { 0 } }
}

public struct Operation: Codable, Hashable, Sendable {
    public var kind: String
    public var steps: [[Step]]
    public var alpha: Double
    public var width: CGFloat?
}

public struct Drawing: Codable, Hashable, Sendable { public var width, height: CGFloat; public var ops: [Operation] }

/// A stack's size: width and height, or one number for a spacer.
public enum SizeOrNumber: Codable, Hashable, Sendable {
    case extent(Extent), number(Double)

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let number = try? container.decode(Double.self) { self = .number(number) } else { self = .extent(try container.decode(Extent.self)) }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .extent(let extent): try container.encode(extent)
        case .number(let number): try container.encode(number)
        }
    }
}

public struct Node: Codable, Hashable, Sendable {
    public var type: String
    public var drawing: Drawing?
    public var progress: Ring?
    public var backgroundGradient: Gradient?
    public var children: [Node]?
    public var axis, align, value, symbol, backgroundStyle: String?
    public var spacing, length, cornerRadius, minimumScaleFactor: CGFloat?
    public var lineLimit: Int?
    public var padding: [Double]?
    public var size: SizeOrNumber?
    public var imageSize: Extent?
    public var backgroundColor, textColor, tintColor: Paint?
    public var font: FontSpec?
    public var addAccessoryWidgetBackground: Bool?

    public var extent: CGSize? {
        if case .extent(let extent)? = size { return CGSize(width: extent.width, height: extent.height) }
        return nil
    }

    /// Every SF Symbol the tree names, so tests can check each exists on macOS.
    public var symbols: [String] { [symbol].compactMap { $0 } + (children ?? []).flatMap(\.symbols) }

    /// Every piece of text the tree shows.
    public var texts: [String] { [type == "text" ? value : nil].compactMap { $0 } + (children ?? []).flatMap(\.texts) }
}
