import CoreGraphics
import Foundation

/// A widget size. The grid is 2×2, 4×2 or 4×4 cells.
public enum SizeName: String, Codable, CaseIterable, Sendable, Identifiable {
    case small, medium, large
    public var id: String { rawValue }
    public var title: String { rawValue.prefix(1).uppercased() + rawValue.dropFirst() }
}

/// An option value in a design: a metric id, a choice, or a number such as a goal.
public enum OptionValue: Codable, Hashable, Sendable {
    case text(String), number(Double)

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let number = try? container.decode(Double.self) { self = .number(number) } else { self = .text(try container.decode(String.self)) }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .text(let text): try container.encode(text)
        case .number(let number): try container.encode(number)
        }
    }

    public var text: String {
        switch self {
        case .text(let text): text
        case .number(let number):
            if number.rounded() == number { String(Int(number)) } else { String(number) }
        }
    }
}

/// One block placed on the grid.
public struct Item: Codable, Hashable, Sendable {
    public var block: String
    public var x: Int, y: Int, w: Int, h: Int
    public var options: [String: OptionValue]?

    public init(block: String, x: Int, y: Int, w: Int, h: Int, options: [String: OptionValue]? = nil) {
        self.block = block; self.x = x; self.y = y; self.w = w; self.h = h; self.options = options
    }
}

/// A design: { name, size, theme, items }, exactly as the engine and the phone read it.
public struct Design: Codable, Hashable, Sendable, Identifiable {
    public var name: String
    public var size: SizeName
    public var theme: String
    public var items: [Item]
    public var id: String { "\(size.rawValue)/\(name.lowercased())" }

    public init(name: String, size: SizeName, theme: String = "auto", items: [Item] = []) {
        self.name = name; self.size = size; self.theme = theme; self.items = items
    }

    /// Two designs are the same design when they share a size and a name, ignoring case and spaces.
    public func isSame(as other: Design) -> Bool {
        size == other.size && name.trimmingCharacters(in: .whitespaces).lowercased() == other.name.trimmingCharacters(in: .whitespaces).lowercased()
    }
}

/// What the engine says about blocks, metrics and themes. Both designers build their forms from it.
public struct Catalog: Decodable, Sendable {
    public struct Option: Decodable, Sendable {
        public var kind: String
        public var value: OptionValue?
        public var list: [OptionValue]?
        public var unit: String?
    }
    public struct Block: Decodable, Sendable {
        public var name: String, group: String, about: String
        public var sizes: [[Int]]
        public var options: [String: Option]?
        public var plain: Bool?
    }
    public struct Metric: Decodable, Sendable {
        public var name: String
        public var unit, icon, hue, short: String?
        public var goal: Double?
    }
    public struct Theme: Decodable, Sendable {
        public var name: String, mode: String
        public var colors: [String]?
        public var transparent: Bool?
    }
    public var blocks: [String: Block]
    public var order: [String]
    public var metrics: [String: Metric]
    public var themes: [String: Theme]
    public var themeOrder: [String]
    public var hues: [String: [String]]
    public var presets: [Design]
    /// The built-in design for each size, for widgets with nothing saved yet.
    public var defaults: [String: Design]
    public var topics: [String]
    public var scopes: [String]
    public var ranges: [String: String]
}

/// A block the library offers: set to the metric that was asked for, at its preview's size.
public struct Found: Decodable, Sendable, Identifiable {
    public var item: Item
    public var group: String, name: String, about: String
    /// The widget size the block takes in the current design, or nil when even a large widget is full.
    public var needs: SizeName?
    public var id: String { item.block }
}

/// The answer to an edit: a new design, or a sentence saying why it couldn't happen.
public struct EditResult: Decodable, Sendable {
    public var design: Design?
    public var selected: Int?
    public var message: String?
}

/// A Google Cloud client, as checked by the engine.
public struct GoogleClient: Codable, Sendable, Equatable {
    public var clientId: String
    public var clientSecret: String
    public var projectId: String?
    enum CodingKeys: String, CodingKey { case clientId = "client_id", clientSecret = "client_secret", projectId = "project_id" }
}

/// Where grid cells sit inside a widget: the engine lays blocks out with these numbers.
public struct Geometry: Decodable, Sendable, Equatable {
    public var cell: Extent
    public var gap: Double
    public var padding: Double
    public var cols: Int
    public var rows: Int

    /// The rectangle of an area of cells, in widget points.
    public func rect(x: Int, y: Int, w: Int, h: Int) -> CGRect {
        let width = Double(cell.width), height = Double(cell.height)
        return CGRect(x: padding + Double(x) * (width + gap), y: padding + Double(y) * (height + gap),
                      width: Double(w) * width + Double(w - 1) * gap, height: Double(h) * height + Double(h - 1) * gap)
    }

    /// The cell under a point, kept inside the grid.
    public func cell(at point: CGPoint) -> (x: Int, y: Int) {
        let x = Int(((Double(point.x) - padding) / (Double(cell.width) + gap)).rounded(.down))
        let y = Int(((Double(point.y) - padding) / (Double(cell.height) + gap)).rounded(.down))
        return (min(max(x, 0), cols - 1), min(max(y, 0), rows - 1))
    }
}

/// What the inspector shows for one block, from the engine.
public struct Inspection: Decodable, Sendable {
    public struct Field: Decodable, Sendable, Identifiable {
        public var key: String
        public var label: String
        public var kind: String
        public var text: String?
        public var number: Double?
        public var standard: OptionValue?
        public var unit: String
        public var entries: [[String]]
        public var id: String { key }
    }
    public struct BlockSize: Decodable, Sendable, Hashable {
        public var w: Int, h: Int, fits: Bool
    }
    public var name: String
    public var about: String
    public var sizes: [BlockSize]
    public var fields: [Field]
    public var colorable: Bool
    public var hue: String
    public var standardHue: String
}
