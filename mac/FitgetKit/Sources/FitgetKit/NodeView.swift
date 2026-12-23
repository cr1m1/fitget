import SwiftUI

/// How a widget is shown: light, dark, or tinted (WidgetKit's accented mode, where every colour turns white).
public enum Look: String, CaseIterable, Identifiable, Sendable {
    case light, dark, tinted
    public var id: String { rawValue }
    public var title: String { rawValue.prefix(1).uppercased() + rawValue.dropFirst() }
}

extension Paint {
    public func color(_ look: Look) -> Color {
        let tone = look == .light ? light : dark
        if look == .tinted { return .white.opacity(tone.alpha) }
        let value = Int(tone.hex.dropFirst(), radix: 16) ?? 0
        return Color(.sRGB, red: Double(value >> 16) / 255, green: Double(value >> 8 & 255) / 255, blue: Double(value & 255) / 255, opacity: tone.alpha)
    }
}

/// Draws a widget tree with SwiftUI. `scale` makes every length and font larger or smaller, so a zoomed preview
/// is drawn at its final size and stays sharp. `scaleEffect` would stretch a picture drawn at the small size.
public struct NodeView: View {
    public var node: Node
    public var look: Look
    public var scale: CGFloat

    public init(node: Node, look: Look, scale: CGFloat = 1) {
        self.node = node
        self.look = look
        self.scale = scale
    }

    func scaled(_ length: CGFloat?) -> CGFloat? { length.map { $0 * scale } }

    static let weights: [String: Font.Weight] = ["regular": .regular, "medium": .medium, "semibold": .semibold, "bold": .bold, "heavy": .heavy]

    @ViewBuilder var kids: some View {
        ForEach(Array((node.children ?? []).enumerated()), id: \.offset) { NodeView(node: $1, look: look, scale: scale) }
    }

    public var body: some View {
        switch node.type {
        case "text": text
        case "image" where node.drawing != nil: canvas
        case "image":
            Image(systemName: node.symbol ?? "questionmark").resizable().scaledToFit().fontWeight(.semibold)
                .frame(width: scaled(node.imageSize?.width), height: scaled(node.imageSize?.height))
                .foregroundStyle(node.tintColor?.color(look) ?? .primary)
        case "spacer":
            if let length = scaled(node.length) { Color.clear.frame(width: length, height: length).fixedSize() } else { Spacer(minLength: 0) }
        default: stack
        }
    }

    var text: some View {
        let font = node.font ?? FontSpec(size: 12, weight: "regular", rounded: false)
        return Text(node.value ?? "")
            .font(.system(size: font.size * scale, weight: Self.weights[font.weight] ?? .regular, design: font.rounded ? .rounded : .default))
            .foregroundStyle(node.textColor?.color(look) ?? .primary)
            .lineLimit(node.lineLimit == 0 ? nil : node.lineLimit)
            .minimumScaleFactor(node.minimumScaleFactor ?? 1)
    }

    var canvas: some View {
        let drawing = node.drawing
        let tint = node.tintColor?.color(look) ?? .primary
        return Canvas { context, _ in
            context.scaleBy(x: scale, y: scale)
            for operation in drawing?.ops ?? [] {
                var path = Path()
                for step in operation.steps {
                    guard case .word(let kind)? = step.first else { continue }
                    let value = step.dropFirst().map(\.number) + [0, 0, 0, 0, 0]
                    switch kind {
                    case "M": path.move(to: CGPoint(x: value[0], y: value[1]))
                    case "L": path.addLine(to: CGPoint(x: value[0], y: value[1]))
                    case "R": path.addRoundedRect(in: CGRect(x: value[0], y: value[1], width: value[2], height: value[3]), cornerSize: CGSize(width: value[4], height: value[4]))
                    default: path.addEllipse(in: CGRect(x: value[0], y: value[1], width: value[2], height: value[3]))
                    }
                }
                let shade = GraphicsContext.Shading.color(tint.opacity(operation.alpha))
                if operation.kind == "fill" { context.fill(path, with: shade) } else { context.stroke(path, with: shade, lineWidth: operation.width ?? 1) }
            }
        }
        .frame(width: scaled(node.imageSize?.width), height: scaled(node.imageSize?.height))
    }

    var stack: some View {
        let padding = ((node.padding ?? []) + [0, 0, 0, 0]).map { $0 * scale }
        let spacing = scaled(node.spacing)
        let vertical = node.type == "widget" || node.axis == "v"
        let across: VerticalAlignment = node.align == "bottom" ? .bottom : node.align == "center" ? .center : .top
        let ring = node.progress
        return Group {
            if vertical { VStack(alignment: .leading, spacing: spacing) { kids } } else { HStack(alignment: across, spacing: spacing) { kids } }
        }
        .padding(EdgeInsets(top: padding[0], leading: padding[1], bottom: padding[2], trailing: padding[3]))
        .frame(width: scaled(positive(node.extent?.width)), height: scaled(positive(node.extent?.height)), alignment: ring != nil ? .center : vertical ? .topLeading : .leading)
        .overlay {
            if let ring {
                let thickness = ring.thickness * scale
                Circle().inset(by: thickness / 2).stroke(ring.trackColor.color(look), lineWidth: thickness)
                Circle().inset(by: thickness / 2).trim(from: 0, to: ring.value / 100)
                    .stroke(ring.progressColor.color(look), style: StrokeStyle(lineWidth: thickness, lineCap: .round)).rotationEffect(.degrees(-90))
            }
        }
        .background(node.type == "widget" ? .clear : node.backgroundColor?.color(look) ?? .clear)
        .clipShape(RoundedRectangle(cornerRadius: (node.cornerRadius ?? 0) * scale, style: .continuous))
    }
}

/// Scriptable sizes a stack by its content in any direction set to zero.
func positive(_ number: CGFloat?) -> CGFloat? { number.flatMap { $0 > 0 ? $0 : nil } }

extension Node {
    /// The widget's own background: its gradient or colour, or the system's when it has none.
    public func background(_ look: Look) -> AnyShapeStyle {
        if look == .tinted { return AnyShapeStyle(Color.white.opacity(0.12)) }
        if let gradient = backgroundGradient {
            return AnyShapeStyle(LinearGradient(colors: gradient.colors.map { $0.color(look) }, startPoint: .top, endPoint: .bottom))
        }
        // Glass always has light text, so it needs a dark enough ground on any wallpaper.
        if backgroundStyle == "transparent" { return AnyShapeStyle(Color.black.opacity(0.32)) }
        if let color = backgroundColor { return AnyShapeStyle(color.color(look)) }
        return AnyShapeStyle(look == .light ? Color.white : Color(white: 0.11))
    }
}

/// A whole widget as the designer previews it: the tree on its background, clipped like a real widget.
public struct WidgetPreview: View {
    public var node: Node
    public var look: Look
    public var size: CGSize
    public var scale: CGFloat
    public var corner: CGFloat

    public init(node: Node, look: Look, size: CGSize, scale: CGFloat = 1, corner: CGFloat = 24) {
        self.node = node
        self.look = look
        self.size = size
        self.scale = scale
        self.corner = corner
    }

    public var body: some View {
        NodeView(node: node, look: look, scale: scale)
            .frame(width: size.width * scale, height: size.height * scale, alignment: .topLeading)
            .background(node.background(look))
            .clipShape(RoundedRectangle(cornerRadius: corner * scale, style: .continuous))
            .environment(\.colorScheme, look == .light ? .light : .dark)
            .accessibilityHidden(true)
    }
}
