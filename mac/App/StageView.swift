import FitgetKit
import SwiftUI

/// The widget at its real size in points, scaled to fit, with a hit area over each block and empty cell.
struct StageView: View {
    @Environment(Designer.self) private var designer
    @State private var drag: (index: Int, offset: CGSize)?
    @FocusState private var focused: Bool

    var body: some View {
        @Bindable var designer = designer
        VStack(spacing: 0) {
            GeometryReader { room in
                let frame = designer.frame
                let scale = min(1.8, (room.size.width - 48) / frame.width, (room.size.height - 64) / frame.height)
                VStack(spacing: 12) {
                    widget(frame: frame)
                        .scaleEffect(scale)
                        .frame(width: frame.width * scale, height: frame.height * scale)
                        .shadow(color: .black.opacity(0.18), radius: 18, y: 8)
                    Text("\(designer.device.name), \(Int(frame.width)) × \(Int(frame.height)) points")
                        .font(.caption).foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            .background(scene)
            HStack {
                Picker("Preview on", selection: $designer.device) { ForEach(Device.all) { Text($0.name).tag($0) } }.frame(width: 240)
                Picker("Appearance", selection: $designer.look) { ForEach(Look.allCases) { Text($0.title).tag($0) } }
                    .pickerStyle(.segmented).frame(width: 220)
                Spacer()
                if designer.loading { ProgressView().controlSize(.small) }
                Text(designer.history == nil ? "Made-up data" : "Your data").font(.caption).foregroundStyle(.secondary)
            }
            .padding(10)
        }
        .focusable()
        .focused($focused)
        .focusEffectDisabled()
        .onKeyPress(.leftArrow) { designer.nudge(dx: -1, dy: 0); return .handled }
        .onKeyPress(.rightArrow) { designer.nudge(dx: 1, dy: 0); return .handled }
        .onKeyPress(.upArrow) { designer.nudge(dx: 0, dy: -1); return .handled }
        .onKeyPress(.downArrow) { designer.nudge(dx: 0, dy: 1); return .handled }
        .onDeleteCommand { if let selected = designer.selected { designer.remove(selected) } }
        .onExitCommand { designer.selected = nil; designer.target = nil }
    }

    static let lightScene: [Color] = [Color(white: 0.93), Color(white: 0.86)]
    static let darkScene: [Color] = [Color(red: 0.12, green: 0.14, blue: 0.22), Color(red: 0.05, green: 0.06, blue: 0.1)]

    var scene: some View {
        let colors = designer.look == .light ? Self.lightScene : Self.darkScene
        return LinearGradient(colors: colors, startPoint: .top, endPoint: .bottom)
    }

    @ViewBuilder func widget(frame: CGSize) -> some View {
        if let node = designer.tree(), let geometry = designer.geometry() {
            ZStack(alignment: .topLeading) {
                WidgetPreview(node: node, look: designer.look, size: frame)
                ForEach(emptyCells(geometry), id: \.self) { cell in emptyCell(cell, geometry) }
                ForEach(Array(designer.design.items.enumerated()), id: \.offset) { index, item in block(index, item, geometry) }
            }
            .frame(width: frame.width, height: frame.height, alignment: .topLeading)
        }
    }

    /// An empty cell: pick it, then a block in the library to put there.
    func emptyCell(_ cell: Cell, _ geometry: Geometry) -> some View {
        let rect = geometry.rect(x: cell.x, y: cell.y, w: 1, h: 1)
        let color: Color = designer.target == cell ? .accentColor : .secondary.opacity(0.5)
        return RoundedRectangle(cornerRadius: 12, style: .continuous)
            .strokeBorder(style: StrokeStyle(lineWidth: 1.5, dash: [5, 4]))
            .foregroundStyle(color)
            .overlay { Image(systemName: "plus").foregroundStyle(.secondary) }
            .frame(width: rect.width, height: rect.height)
            .contentShape(Rectangle())
            .onTapGesture { pick(cell) }
            .offset(x: rect.minX, y: rect.minY)
            .help("Pick this cell, then a block to put here")
    }

    /// A block's hit area: tap to select it, drag to move it.
    func block(_ index: Int, _ item: Item, _ geometry: Geometry) -> some View {
        let rect = geometry.rect(x: item.x, y: item.y, w: item.w, h: item.h)
        let moving: CGSize = drag?.index == index ? drag?.offset ?? .zero : .zero
        let line: CGFloat = designer.selected == index ? 3 : 0
        return RoundedRectangle(cornerRadius: 14, style: .continuous)
            .strokeBorder(Color.accentColor, lineWidth: line)
            .background(Color.white.opacity(0.001))
            .frame(width: rect.width, height: rect.height)
            .offset(x: rect.minX + moving.width, y: rect.minY + moving.height)
            .onTapGesture { select(index) }
            .gesture(dragging(index, from: rect, geometry))
            .accessibilityLabel(designer.catalog?.blocks[item.block]?.name ?? item.block)
            .accessibilityAddTraits(.isButton)
    }

    func dragging(_ index: Int, from rect: CGRect, _ geometry: Geometry) -> some Gesture {
        DragGesture(minimumDistance: 6)
            .onChanged { drag = (index, $0.translation) }
            .onEnded { value in
                drag = nil
                // The cell under the block's first cell, wherever it was let go.
                let x = rect.minX + value.translation.width + geometry.cell.width / 2
                let y = rect.minY + value.translation.height + geometry.cell.height / 2
                let cell = geometry.cell(at: CGPoint(x: x, y: y))
                designer.move(index, to: Cell(x: cell.x, y: cell.y))
            }
    }

    func pick(_ cell: Cell) {
        designer.target = cell
        designer.selected = nil
        focused = true
    }

    func select(_ index: Int) {
        designer.selected = index
        designer.target = nil
        focused = true
    }

    func emptyCells(_ geometry: Geometry) -> [Cell] {
        let taken = Set(designer.design.items.flatMap { item in
            (item.x..<item.x + item.w).flatMap { x in (item.y..<item.y + item.h).map { Cell(x: x, y: $0) } }
        })
        return (0..<geometry.rows).flatMap { y in (0..<geometry.cols).map { Cell(x: $0, y: y) } }.filter { !taken.contains($0) }
    }
}
