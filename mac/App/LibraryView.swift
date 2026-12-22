import FitgetKit
import SwiftUI

/// Blocks to add, and designs to start from: ready-made, saved on this Mac, or only on the phone.
struct LibraryView: View {
    @Environment(Designer.self) private var designer
    @State private var tab = "Blocks"
    @State private var search = ""
    @State private var group = "All"

    var body: some View {
        VStack(spacing: 10) {
            Picker("Library", selection: $tab) {
                Text("Blocks").tag("Blocks")
                Text("Designs").tag("Designs")
            }
            .pickerStyle(.segmented).labelsHidden().padding(.horizontal)
            if tab == "Blocks" { blocks } else { designs }
        }
        .padding(.top, 8)
    }

    var groups: [String] { ["All"] + (designer.catalog.map { catalog in catalog.order.compactMap { catalog.blocks[$0]?.group } } ?? []).uniqued() }

    var shown: [String] {
        guard let catalog = designer.catalog else { return [] }
        let words = search.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil)
        return catalog.order.filter { id in
            guard let block = catalog.blocks[id] else { return false }
            let text = "\(block.name) \(block.about) \(block.group)".folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil)
            return (group == "All" || block.group == group) && (words.isEmpty || text.contains(words))
        }
    }

    var blocks: some View {
        VStack(spacing: 8) {
            TextField("Search blocks", text: $search).textFieldStyle(.roundedBorder).padding(.horizontal)
            Picker("Group", selection: $group) { ForEach(groups, id: \.self) { Text($0).tag($0) } }
                .labelsHidden().padding(.horizontal)
            ScrollView {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 120), spacing: 10)], spacing: 12) {
                    ForEach(shown, id: \.self) { id in
                        Button { designer.add(id) } label: { BlockCard(id: id) }.buttonStyle(.plain)
                    }
                }
                .padding(.horizontal)
            }
        }
    }

    var designs: some View {
        List {
            Section("Ready-made") {
                ForEach(designer.catalog?.presets ?? []) { preset in
                    DesignRow(design: preset).onTapGesture { designer.open(preset) }
                }
                Button("Start empty") { designer.startEmpty() }
            }
            if !designer.designs.isEmpty {
                Section("On this Mac") {
                    ForEach(designer.designs) { saved in
                        DesignRow(design: saved).onTapGesture { designer.open(saved) }
                            .contextMenu { Button("Delete", role: .destructive) { designer.delete(saved) } }
                    }
                }
            }
            if !designer.phoneDesigns.isEmpty {
                Section("On your iPhone") {
                    ForEach(designer.phoneDesigns) { theirs in
                        DesignRow(design: theirs, note: "Made on the phone. Open a copy to change it.").onTapGesture { designer.open(theirs) }
                    }
                }
            }
        }
        .listStyle(.sidebar)
    }
}

struct BlockCard: View {
    @Environment(Designer.self) private var designer
    let id: String

    var body: some View {
        let block = designer.catalog?.blocks[id]
        VStack(alignment: .leading, spacing: 4) {
            if let preview = designer.blockPreview(id) {
                let (node, size) = preview
                let scale = min(1, 118 / max(size.width, 1), 90 / max(size.height, 1))
                NodeView(node: node, look: designer.look)
                    .frame(width: size.width, height: size.height)
                    .scaleEffect(scale)
                    .frame(width: size.width * scale, height: size.height * scale)
                    .frame(maxWidth: .infinity, minHeight: 96)
                    .background(.background.secondary, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            }
            Text(block?.name ?? id).font(.callout.weight(.semibold))
            Text(block?.about ?? "").font(.caption).foregroundStyle(.secondary).lineLimit(2)
        }
        .contentShape(Rectangle())
        .help("Add \(block?.name ?? id)")
    }
}

struct DesignRow: View {
    @Environment(Designer.self) private var designer
    let design: Design
    var note: String?

    var body: some View {
        HStack(spacing: 10) {
            let frame = designer.device.frame(design.size)
            let scale = 64 / max(frame.width, frame.height)
            if let node = designer.preview(design, frame: frame) {
                WidgetPreview(node: node, look: designer.look, size: frame)
                    .scaleEffect(scale).frame(width: frame.width * scale, height: frame.height * scale)
            }
            VStack(alignment: .leading) {
                Text(design.name).font(.body.weight(.medium))
                Text(note ?? "\(design.size.title), \(design.items.count) block\(design.items.count == 1 ? "" : "s")").font(.caption).foregroundStyle(.secondary)
            }
        }
        .contentShape(Rectangle())
    }
}

extension Array where Element: Hashable {
    func uniqued() -> [Element] {
        var seen = Set<Element>()
        return filter { seen.insert($0).inserted }
    }
}
