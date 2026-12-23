import FitgetKit
import SwiftUI

/// Rows of buttons to narrow a list. They wrap, so every choice is always in view.
struct Chips<Value: Hashable>: View {
    let label: String
    let options: [(value: Value, name: String)]
    @Binding var selection: Value

    var body: some View {
        FlowLayout(spacing: 6) {
            ForEach(options, id: \.value) { option in
                let on = option.value == selection
                Button { selection = option.value } label: {
                    Text(option.name).font(.callout.weight(on ? .semibold : .regular))
                        .padding(.horizontal, 10).padding(.vertical, 4)
                        .foregroundStyle(on ? AnyShapeStyle(.white) : AnyShapeStyle(.primary))
                        .background(on ? AnyShapeStyle(Color.accentColor) : AnyShapeStyle(.quaternary.opacity(0.6)), in: Capsule())
                        .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(label)
    }
}

/// Places views in rows, starting a new row when one is full.
struct FlowLayout: Layout {
    var spacing: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache _: inout ()) -> CGSize {
        let places = arrange(subviews, width: proposal.width ?? .infinity)
        return CGSize(width: proposal.width ?? places.map(\.maxX).max() ?? 0, height: places.map(\.maxY).max() ?? 0)
    }

    func placeSubviews(in bounds: CGRect, proposal _: ProposedViewSize, subviews: Subviews, cache _: inout ()) {
        for (subview, place) in zip(subviews, arrange(subviews, width: bounds.width)) {
            subview.place(at: CGPoint(x: bounds.minX + place.minX, y: bounds.minY + place.minY), proposal: .unspecified)
        }
    }

    private func arrange(_ subviews: Subviews, width: CGFloat) -> [CGRect] {
        var at = CGPoint.zero
        var tall: CGFloat = 0
        return subviews.map { subview in
            let size = subview.sizeThatFits(.unspecified)
            if at.x > 0, at.x + size.width > width {
                at = CGPoint(x: 0, y: at.y + tall + spacing)
                tall = 0
            }
            defer { at.x += size.width + spacing }
            tall = max(tall, size.height)
            return CGRect(origin: at, size: size)
        }
    }
}

/// A picture in the library with a ring when it's hovered or open.
struct Ringed: ViewModifier {
    var on: Bool
    var corner: CGFloat
    @State private var hovering = false

    func body(content: Content) -> some View {
        content
            .overlay {
                RoundedRectangle(cornerRadius: corner + 3, style: .continuous).inset(by: -4)
                    .strokeBorder(Color.accentColor, lineWidth: 2.5).opacity(on ? 1 : hovering ? 0.45 : 0)
            }
            .onHover { hovering = $0 }
    }
}

extension CGRect {
    func scaled(_ scale: CGFloat) -> CGRect { CGRect(x: minX * scale, y: minY * scale, width: width * scale, height: height * scale) }
}

extension Color {
    init(hex: String) {
        let value = Int(hex.dropFirst(), radix: 16) ?? 0
        self.init(.sRGB, red: Double(value >> 16) / 255, green: Double(value >> 8 & 255) / 255, blue: Double(value & 255) / 255)
    }
}
