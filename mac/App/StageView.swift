import FitgetKit
import SwiftUI

/// The middle of the window: the widget to edit, or in place on an iPhone or a Mac.
struct StageView: View {
    @Environment(Designer.self) private var designer

    var body: some View {
        VStack(spacing: 0) {
            Group {
                switch designer.mode {
                case .edit: EditCanvas()
                case .iphone: PhoneScene()
                case .mac: DesktopScene()
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            StageBar().padding(.bottom, 16)
        }
        .background(Color(nsColor: .underPageBackgroundColor).opacity(0.3))
        .overlay(alignment: .top) {
            if let notice = designer.notice {
                NoticeView(notice: notice).padding(16).transition(.move(edge: .top).combined(with: .opacity))
            }
        }
        .animation(.snappy(duration: 0.25), value: designer.notice)
    }
}

/// Where to look at the widget, and in which appearance.
struct StageBar: View {
    @Environment(Designer.self) private var designer

    var body: some View {
        @Bindable var designer = designer
        HStack(spacing: 16) {
            Picker("Show", selection: $designer.mode) { ForEach(StageMode.allCases) { Text($0.title).tag($0) } }
                .help("Edit the widget, or see it at its true size on a device")
            Picker("Appearance", selection: $designer.look) { ForEach(Look.allCases) { Text($0.title).tag($0) } }
                .help("How the widget looks in light, dark and tinted appearance")
        }
        .pickerStyle(.segmented).labelsHidden().fixedSize()
    }
}

/// The widget up close, with a hit area over each block and empty cell.
struct EditCanvas: View {
    @Environment(Designer.self) private var designer
    @State private var drag: (index: Int, offset: CGSize)?
    @State private var hovering: Int?
    @FocusState private var focused: Bool

    var body: some View {
        GeometryReader { room in
            let frame = designer.frame
            let scale = max(0.4, min(2.2, (room.size.width - 80) / frame.width, (room.size.height - 104) / frame.height))
            VStack(spacing: 18) {
                widget(frame: frame, scale: scale)
                Text(hint).font(.callout).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .contentShape(Rectangle())
            .onTapGesture { designer.select(nil) }
        }
        .focusable()
        .focused($focused)
        .focusEffectDisabled()
        .onKeyPress(.leftArrow) { designer.nudge(dx: -1, dy: 0); return .handled }
        .onKeyPress(.rightArrow) { designer.nudge(dx: 1, dy: 0); return .handled }
        .onKeyPress(.upArrow) { designer.nudge(dx: 0, dy: -1); return .handled }
        .onKeyPress(.downArrow) { designer.nudge(dx: 0, dy: 1); return .handled }
        .onDeleteCommand { if let selected = designer.selected { designer.remove(selected) } }
        .onExitCommand { designer.select(nil) }
    }

    var hint: String {
        if designer.target != nil { return "Now pick a block on the left" }
        if designer.isEmpty { return "Click a + to add your first block" }
        if designer.selected != nil { return "Drag to move it, or use the arrow keys" }
        return "Click a block to change it"
    }

    @ViewBuilder func widget(frame: CGSize, scale: CGFloat) -> some View {
        if let node = designer.tree(), let geometry = designer.geometry() {
            ZStack(alignment: .topLeading) {
                WidgetPreview(node: node, look: designer.look, size: frame, scale: scale)
                    .shadow(color: .black.opacity(0.2), radius: 20, y: 8)
                ForEach(emptyCells(geometry), id: \.self) { cell in emptyCell(cell, geometry, scale) }
                if let drag { landing(drag, geometry, scale) }
                ForEach(Array(designer.design.items.enumerated()), id: \.offset) { index, item in block(index, item, geometry, scale) }
            }
            .frame(width: frame.width * scale, height: frame.height * scale, alignment: .topLeading)
        }
    }

    /// An empty cell: pick it, then a block in the library to put there.
    func emptyCell(_ cell: Cell, _ geometry: Geometry, _ scale: CGFloat) -> some View {
        let rect = geometry.rect(x: cell.x, y: cell.y, w: 1, h: 1).scaled(scale)
        let on = designer.target == cell
        // On the widget's own background, which may not follow the window's appearance.
        let plain: Color = darkGround ? .white.opacity(0.45) : .black.opacity(0.35)
        return Button { designer.pick(on ? nil : cell); focused = true } label: {
            RoundedRectangle(cornerRadius: 14 * scale, style: .continuous)
                .strokeBorder(style: StrokeStyle(lineWidth: on ? 2.5 : 1.5, dash: [6, 5]))
                .overlay { Image(systemName: "plus").font(.title3.weight(.medium)) }
                .foregroundStyle(on ? Color.accentColor : plain)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .frame(width: rect.width, height: rect.height)
        .offset(x: rect.minX, y: rect.minY)
        .accessibilityLabel("Empty cell, column \(cell.x + 1), row \(cell.y + 1)")
        .help("Add a block here")
    }

    var darkGround: Bool {
        switch designer.catalog?.themes[designer.design.theme]?.mode {
        case "dark": true
        case "light": designer.look == .tinted
        default: designer.look != .light
        }
    }

    /// A block's hit area: click to select it, drag to move it, Control-click for everything else.
    func block(_ index: Int, _ item: Item, _ geometry: Geometry, _ scale: CGFloat) -> some View {
        let rect = geometry.rect(x: item.x, y: item.y, w: item.w, h: item.h).scaled(scale)
        let moving = drag?.index == index
        let shift: CGSize = moving ? drag?.offset ?? .zero : .zero
        let selected = designer.selected == index
        let line: CGFloat = selected ? 3 : hovering == index ? 1.5 : 0
        let fill: Color = moving ? Color.accentColor.opacity(0.35) : Color.white.opacity(0.001)
        let name: String = designer.catalog?.blocks[item.block]?.name ?? item.block
        let traits: AccessibilityTraits = selected ? [.isButton, .isSelected] : .isButton
        let shape = RoundedRectangle(cornerRadius: 14 * scale, style: .continuous)
        return shape
            .fill(fill)
            .overlay { shape.strokeBorder(Color.accentColor, lineWidth: line) }
            .frame(width: rect.width, height: rect.height)
            .contentShape(Rectangle())
            .offset(x: rect.minX + shift.width, y: rect.minY + shift.height)
            .onHover { hovering = $0 ? index : nil }
            .onTapGesture { designer.select(selected ? nil : index); focused = true }
            .gesture(dragging(index, geometry, scale))
            .contextMenu { menu(index, item) }
            .accessibilityLabel(name)
            .accessibilityAddTraits(traits)
    }

    @ViewBuilder func menu(_ index: Int, _ item: Item) -> some View {
        let sizes = designer.catalog?.blocks[item.block]?.sizes.filter { $0.count == 2 } ?? []
        if sizes.count > 1 {
            Menu("Size") { ForEach(sizes, id: \.self) { size in Button("\(size[0]) × \(size[1])") { designer.resize(index, w: size[0], h: size[1]) } } }
        }
        Button("Duplicate") { designer.duplicate(index) }
        Divider()
        Button("Remove", role: .destructive) { designer.remove(index) }
    }

    func dragging(_ index: Int, _ geometry: Geometry, _ scale: CGFloat) -> some Gesture {
        DragGesture(minimumDistance: 6)
            .onChanged { drag = (index, $0.translation) }
            .onEnded { value in
                drag = nil
                focused = true
                if let cell = cell(under: index, value.translation, geometry, scale) { designer.move(index, to: cell) }
            }
    }

    /// The cell under a dragged block's first cell.
    func cell(under index: Int, _ offset: CGSize, _ geometry: Geometry, _ scale: CGFloat) -> Cell? {
        guard designer.design.items.indices.contains(index) else { return nil }
        let item = designer.design.items[index]
        let rect = geometry.rect(x: item.x, y: item.y, w: 1, h: 1)
        let cell = geometry.cell(at: CGPoint(x: rect.midX + offset.width / scale, y: rect.midY + offset.height / scale))
        // Kept inside the widget, so a block let go near an edge still lands.
        return Cell(x: min(cell.x, geometry.cols - item.w), y: min(cell.y, geometry.rows - item.h))
    }

    /// Where a dragged block would land.
    @ViewBuilder func landing(_ drag: (index: Int, offset: CGSize), _ geometry: Geometry, _ scale: CGFloat) -> some View {
        if let cell = cell(under: drag.index, drag.offset, geometry, scale) {
            let item = designer.design.items[drag.index]
            let rect = geometry.rect(x: cell.x, y: cell.y, w: item.w, h: item.h).scaled(scale)
            RoundedRectangle(cornerRadius: 14 * scale, style: .continuous)
                .strokeBorder(Color.accentColor, style: StrokeStyle(lineWidth: 2.5, dash: [7, 5]))
                .frame(width: rect.width, height: rect.height).offset(x: rect.minX, y: rect.minY)
        }
    }

    func emptyCells(_ geometry: Geometry) -> [Cell] {
        let items = designer.design.items
        var cells: [Cell] = []
        for y in 0..<geometry.rows {
            for x in 0..<geometry.cols {
                let taken = items.contains { $0.x <= x && x < $0.x + $0.w && $0.y <= y && y < $0.y + $0.h }
                if !taken { cells.append(Cell(x: x, y: y)) }
            }
        }
        return cells
    }
}
