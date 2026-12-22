import FitgetKit
import SwiftUI

/// The selected block's settings, or the whole widget's theme when nothing is selected.
struct InspectorView: View {
    @Environment(Designer.self) private var designer

    var body: some View {
        Form {
            if let index = designer.selected, let info = designer.inspection() {
                block(index, info)
            } else {
                widget
            }
        }
        .formStyle(.grouped)
    }

    var widget: some View {
        Section {
            Text("Select a block to change it, or drag it to move it.").foregroundStyle(.secondary)
            Picker("Theme", selection: Binding(get: { designer.design.theme }, set: { designer.setTheme($0) })) {
                ForEach(designer.catalog?.themeOrder ?? [], id: \.self) { id in
                    Text(designer.catalog?.themes[id]?.name ?? id).tag(id)
                }
            }
        } header: { Text("Whole widget") }
    }

    @ViewBuilder func block(_ index: Int, _ info: Inspection) -> some View {
        Section {
            Text(info.about).foregroundStyle(.secondary)
            if info.sizes.count > 1 {
                let item = designer.design.items[index]
                Picker("Size", selection: Binding(get: { "\(item.w)x\(item.h)" }, set: { value in
                    let parts = value.split(separator: "x").compactMap { Int($0) }
                    if parts.count == 2 { designer.resize(index, w: parts[0], h: parts[1]) }
                })) {
                    ForEach(info.sizes, id: \.self) { size in
                        Text("\(size.w)×\(size.h)").tag("\(size.w)x\(size.h)").selectionDisabled(!size.fits)
                    }
                }
            }
            ForEach(info.fields) { field in self.field(index, field) }
            if info.colorable { colors(index, info) }
        } header: { Text(info.name) }
        Section {
            HStack {
                Button("Duplicate") { designer.duplicate(index) }
                Button("Remove", role: .destructive) { designer.remove(index) }
                Spacer()
                Button("Done") { designer.selected = nil }.keyboardShortcut(.defaultAction)
            }
        }
    }

    @ViewBuilder func field(_ index: Int, _ field: Inspection.Field) -> some View {
        let label = field.unit.isEmpty ? field.label : "\(field.label) (\(field.unit))"
        if field.kind == "number" {
            TextField(label, value: Binding(get: { field.number ?? 0 }, set: { number in
                designer.setOption(index, field.key, number > 0 ? .number(number) : nil, standard: field.standard)
            }), format: .number)
        } else {
            Picker(label, selection: Binding(get: { field.text ?? "" }, set: { value in
                // Ranges are numbers in a design; the rest are text.
                let chosen: OptionValue = field.kind == "range" ? .number(Double(value) ?? 0) : .text(value)
                designer.setOption(index, field.key, chosen, standard: field.standard)
            })) {
                ForEach(field.entries, id: \.self) { entry in Text(entry.last ?? "").tag(entry.first ?? "") }
            }
        }
    }

    func colors(_ index: Int, _ info: Inspection) -> some View {
        LabeledContent("Color") {
            HStack(spacing: 6) {
                ForEach(designer.catalog?.hues.keys.sorted() ?? [], id: \.self) { hue in
                    let pair = designer.catalog?.hues[hue] ?? []
                    let hex = (designer.look == .light ? pair.first : pair.last) ?? "#888888"
                    Button { designer.setOption(index, "color", .text(hue), standard: .text(info.standardHue)) } label: {
                        Circle().fill(Color(hex: hex)).frame(width: 18, height: 18)
                            .overlay { if info.hue == hue { Circle().strokeBorder(.primary, lineWidth: 2) } }
                    }
                    .buttonStyle(.plain).accessibilityLabel(hue)
                }
            }
        }
    }
}

extension Color {
    init(hex: String) {
        let value = Int(hex.dropFirst(), radix: 16) ?? 0
        self.init(.sRGB, red: Double(value >> 16) / 255, green: Double(value >> 8 & 255) / 255, blue: Double(value & 255) / 255)
    }
}
