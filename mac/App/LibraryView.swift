import FitgetKit
import SwiftUI

/// Designs to start from and blocks to add, with where the numbers come from underneath.
struct LibraryView: View {
    @Environment(Designer.self) private var designer

    var body: some View {
        @Bindable var designer = designer
        VStack(spacing: 0) {
            Picker("Library", selection: $designer.tab) {
                Text("Designs").tag(LibraryTab.designs)
                Text("Blocks").tag(LibraryTab.blocks)
            }
            .pickerStyle(.segmented).labelsHidden().controlSize(.large)
            .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 12)
            if designer.tab == .designs { DesignList() } else { BlockList() }
            Divider()
            DataFooter()
        }
    }
}

// MARK: Designs

struct DesignList: View {
    @Environment(Designer.self) private var designer
    @State private var size: SizeName?
    @State private var deleting: Design?

    static let sizes: [(value: SizeName?, name: String)] = [(nil, "All sizes"), (.small, "Small"), (.medium, "Medium"), (.large, "Large")]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Chips(label: "Widget size", options: Self.sizes, selection: $size)
                section("My designs", designer.designs.reversed(), mine: true)
                section("On your iPhone", designer.phoneDesigns.reversed())
                ForEach(SizeName.allCases) { each in section(each.title, designer.catalog?.presets.filter { $0.size == each } ?? []) }
                Menu("Start from scratch") {
                    ForEach(SizeName.allCases) { each in Button(each.title) { designer.startEmpty(each) } }
                }
                .controlSize(.large)
            }
            .padding(.horizontal, 16).padding(.vertical, 6).padding(.bottom, 12)
        }
        .confirmationDialog("Delete “\(deleting?.name ?? "")”?", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), presenting: deleting) { design in
            Button("Delete", role: .destructive) { designer.delete(design) }
        } message: { _ in Text("Widgets that show it switch to your newest design of the same size.") }
    }

    @ViewBuilder func section(_ title: String, _ all: [Design], mine: Bool = false) -> some View {
        let shown = all.filter { size == nil || $0.size == size }
        if !shown.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                Text(title).font(.headline)
                // Wide widgets take a whole row; small and large ones go side by side.
                ForEach(rows(shown), id: \.first?.id) { row in
                    HStack(alignment: .top, spacing: 16) {
                        ForEach(row) { design in
                            DesignCard(design: design).contextMenu {
                                if mine { Button("Delete…", role: .destructive) { deleting = design } }
                            }
                        }
                    }
                }
            }
        }
    }

    func rows(_ designs: [Design]) -> [[Design]] {
        designs.reduce(into: []) { rows, design in
            if design.size != .medium, let last = rows.last, last.count == 1, last[0].size != .medium { rows[rows.count - 1].append(design) } else { rows.append([design]) }
        }
    }
}

struct DesignCard: View {
    @Environment(Designer.self) private var designer
    let design: Design

    var body: some View {
        let frame = StageMode.iphone.frame(design.size)
        let scale = (design.size == .medium ? 264 : 124) / frame.width
        Button { designer.open(design) } label: {
            VStack(alignment: .leading, spacing: 7) {
                if let node = designer.picture(of: design, frame: frame) {
                    WidgetPreview(node: node, look: designer.look, size: frame, scale: scale)
                        .shadow(color: .black.opacity(0.12), radius: 3, y: 1)
                        .modifier(Ringed(on: design == designer.design, corner: 24 * scale))
                }
                Text(design.name).font(.callout.weight(.medium)).lineLimit(1)
            }
            .frame(width: frame.width * scale, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(design.name), \(design.size.title)")
        .help("Open \(design.name)")
    }
}

// MARK: Blocks

struct BlockList: View {
    @Environment(Designer.self) private var designer
    @State private var words = ""
    @State private var topic = "All"

    var body: some View {
        let found = designer.find(topic: topic, words: words)
        let full = !found.isEmpty && found.allSatisfy { $0.needs == nil }
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                TextField("Search, such as water or sleep", text: $words).textFieldStyle(.roundedBorder).controlSize(.large)
                Chips(label: "Topic", options: (designer.catalog?.topics ?? []).map { ($0, $0) }, selection: $topic)
                if full {
                    Label("This widget is full. Remove a block to make room for another.", systemImage: "square.grid.3x3.fill")
                        .font(.callout).padding(12).frame(maxWidth: .infinity, alignment: .leading)
                        .background(.orange.opacity(0.15), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                }
                if designer.target != nil {
                    Label("Pick a block for the cell you chose", systemImage: "arrow.down").font(.callout.weight(.medium)).foregroundStyle(Color.accentColor)
                }
                if found.isEmpty {
                    ContentUnavailableView.search(text: words)
                } else {
                    ForEach(groups(found), id: \.name) { group in
                        VStack(alignment: .leading, spacing: 10) {
                            Text(group.name == "Charts" && topic != "All" && topic != "Charts" ? "Charts that show \(topic.lowercased())" : group.name).font(.headline)
                            LazyVGrid(columns: [GridItem(.adaptive(minimum: 112), spacing: 16, alignment: .top)], alignment: .leading, spacing: 16) {
                                ForEach(group.blocks) { block in
                                    Button { designer.add(block.item) } label: { BlockCard(block: block, full: full) }.buttonStyle(.plain).help("Add \(block.name)")
                                }
                            }
                        }
                        .padding(.top, 6)
                    }
                }
            }
            .padding(.horizontal, 16).padding(.vertical, 6).padding(.bottom, 12)
        }
    }

    func groups(_ found: [Found]) -> [(name: String, blocks: [Found])] {
        found.reduce(into: []) { groups, block in
            if let index = groups.firstIndex(where: { $0.name == block.group }) { groups[index].blocks.append(block) } else { groups.append((block.group, [block])) }
        }
    }
}

struct BlockCard: View {
    @Environment(Designer.self) private var designer
    let block: Found
    let full: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            ZStack {
                RoundedRectangle(cornerRadius: 14, style: .continuous).fill(designer.look == .light ? Color.white : Color(white: 0.11))
                    .strokeBorder(.separator, lineWidth: 1)
                if let node = designer.picture(of: block.item), let size = node.extent {
                    NodeView(node: node, look: designer.look, scale: min(1, 108 / size.width, 80 / size.height))
                        .environment(\.colorScheme, designer.look == .light ? .light : .dark)
                }
            }
            .frame(height: 96)
            .modifier(Ringed(on: false, corner: 14))
            .padding(.bottom, 4)
            Text(block.name).font(.callout.weight(.semibold))
            if !full, block.needs != designer.design.size {
                Text(block.needs.map { "Makes it \($0.title)" } ?? "No room").font(.caption.weight(.medium)).foregroundStyle(.orange)
            }
            Text(block.about).font(.caption).foregroundStyle(.secondary).lineLimit(3)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

// MARK: Data

/// Says whose numbers the widgets show, with the one button that comes next.
struct DataFooter: View {
    @Environment(Designer.self) private var designer

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: real ? "heart.fill" : "heart").font(.title3).foregroundStyle(real ? .pink : .secondary)
            VStack(alignment: .leading, spacing: 1) {
                Text(title).font(.callout.weight(.semibold))
                Text(detail).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
            if designer.loading {
                ProgressView().controlSize(.small)
            } else if designer.signedIn, !designer.expired {
                Button { Task { await designer.refresh() } } label: { Image(systemName: "arrow.clockwise") }
                    .buttonStyle(.borderless).help("Refresh your data").accessibilityLabel("Refresh your data")
            } else {
                Button(designer.expired ? "Sign in" : designer.waitingForGoogle ? "Try again" : "Connect") { designer.connect() }
            }
        }
        .padding(.horizontal, 16).padding(.vertical, 12)
    }

    var real: Bool { designer.history != nil }

    var title: String { real ? "Your data" : designer.loading ? "Getting your data" : "Sample data" }

    var detail: String {
        if designer.waitingForGoogle { return "Finish signing in in your browser" }
        if designer.expired { return "Your sign-in expired" }
        if designer.loading { return "This can take a minute" }
        if let updated = designer.updated { return "Updated \(updated.formatted(date: .omitted, time: .shortened))" }
        return designer.signedIn ? "Refresh to see your numbers" : "Connect Google Health to see yours"
    }
}
