import FitgetKit
import SwiftUI

/// The selected block's settings, or the whole widget's when nothing is selected.
struct InspectorView: View {
    @Environment(Designer.self) private var designer

    var body: some View {
        Form {
            if let index = designer.selected, let info = designer.inspection() {
                BlockSettings(index: index, info: info)
            } else {
                WidgetSettings()
            }
        }
        .formStyle(.grouped)
    }
}

struct WidgetSettings: View {
    @Environment(Designer.self) private var designer
    @State private var name = ""
    @FocusState private var naming: Bool

    var body: some View {
        Section("Widget") {
            TextField("Name", text: $name).focused($naming)
                .onSubmit { designer.rename(name) }
                .onChange(of: naming) { if !naming, name != designer.design.name { designer.rename(name) } }
                .onChange(of: designer.design.name, initial: true) { name = designer.design.name }
        }
        Section("Theme") {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 4), count: 4), spacing: 12) {
                ForEach(designer.catalog?.themeOrder ?? [], id: \.self) { id in
                    if let theme = designer.catalog?.themes[id] { swatch(id, theme) }
                }
            }
            .padding(.vertical, 4)
            if designer.design.theme == "auto" { Text("Automatic follows light and dark mode.").font(.caption).foregroundStyle(.secondary) }
            if designer.design.theme == "glass" { Text("Glass lets your wallpaper through. It needs iOS 27.2 or newer.").font(.caption).foregroundStyle(.secondary) }
        }
    }

    func swatch(_ id: String, _ theme: Catalog.Theme) -> some View {
        let on = designer.design.theme == id
        return Button { designer.setTheme(id) } label: {
            VStack(spacing: 5) {
                Circle().fill(fill(theme)).frame(width: 34, height: 34)
                    .overlay { Circle().strokeBorder(.secondary.opacity(0.4), lineWidth: 1) }
                    .padding(3)
                    .overlay { Circle().strokeBorder(Color.accentColor, lineWidth: 2.5).opacity(on ? 1 : 0) }
                Text(theme.name == "Automatic" ? "Auto" : theme.name).font(.caption).foregroundStyle(on ? .primary : .secondary)
            }
            .frame(maxWidth: .infinity).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityLabel(theme.name).accessibilityAddTraits(on ? .isSelected : [])
    }

    func fill(_ theme: Catalog.Theme) -> AnyShapeStyle {
        if let colors = theme.colors { return AnyShapeStyle(LinearGradient(colors: colors.map { Color(hex: $0) }, startPoint: .top, endPoint: .bottom)) }
        if theme.transparent == true { return AnyShapeStyle(.gray.opacity(0.25)) }
        let stops: [SwiftUI.Gradient.Stop] = [.init(color: .white, location: 0.5), .init(color: Color(white: 0.1), location: 0.5)]
        return AnyShapeStyle(LinearGradient(stops: stops, startPoint: .leading, endPoint: .trailing))
    }
}

struct BlockSettings: View {
    @Environment(Designer.self) private var designer
    let index: Int
    let info: Inspection

    var body: some View {
        Section {
            if info.sizes.count > 1 { sizes }
            ForEach(info.fields) { field in self.field(field) }
            if info.colorable { colors }
        } header: {
            VStack(alignment: .leading, spacing: 3) {
                Text(info.name).font(.headline).foregroundStyle(.primary)
                Text(info.about).font(.callout).fontWeight(.regular).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            .textCase(nil).padding(.bottom, 4)
        }
        Section {
            HStack {
                Button("Duplicate") { designer.duplicate(index) }
                Button("Remove", role: .destructive) { designer.remove(index) }
                Spacer()
                Button("Done") { designer.select(nil) }.keyboardShortcut(.defaultAction)
            }
        }
    }

    /// Sizes as pictures of the cells they cover.
    var sizes: some View {
        LabeledContent("Size") {
            HStack(spacing: 6) {
                let item = designer.design.items[index]
                ForEach(info.sizes, id: \.self) { size in
                    let on = size.w == item.w && size.h == item.h
                    Button { designer.resize(index, w: size.w, h: size.h) } label: {
                        Grid(horizontalSpacing: 1.5, verticalSpacing: 1.5) {
                            ForEach(0..<size.h, id: \.self) { _ in
                                GridRow { ForEach(0..<size.w, id: \.self) { _ in RoundedRectangle(cornerRadius: 1.5).frame(width: 6, height: 6) } }
                            }
                        }
                        .foregroundStyle(on ? AnyShapeStyle(.white) : AnyShapeStyle(.primary))
                        .frame(width: 36, height: 36)
                        .background(on ? AnyShapeStyle(Color.accentColor) : AnyShapeStyle(.quaternary), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain).disabled(!size.fits).opacity(size.fits ? 1 : 0.35)
                    .help(size.fits ? "\(size.w) × \(size.h) cells" : "\(size.w) × \(size.h) cells. No room for this size.")
                    .accessibilityLabel("\(size.w) by \(size.h)").accessibilityAddTraits(on ? .isSelected : [])
                }
            }
        }
    }

    @ViewBuilder func field(_ field: Inspection.Field) -> some View {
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

    var colors: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Color")
            HStack(spacing: 5) {
                ForEach(designer.catalog?.hues.keys.sorted() ?? [], id: \.self) { hue in
                    let pair = designer.catalog?.hues[hue] ?? []
                    let hex = (designer.look == .light ? pair.first : pair.last) ?? "#888888"
                    Button { designer.setOption(index, "color", .text(hue), standard: .text(info.standardHue)) } label: {
                        Circle().fill(Color(hex: hex)).frame(width: 18, height: 18).padding(3)
                            .overlay { Circle().strokeBorder(.primary, lineWidth: 2).opacity(info.hue == hue ? 1 : 0) }
                    }
                    .buttonStyle(.plain).accessibilityLabel(hue).accessibilityAddTraits(info.hue == hue ? .isSelected : []).help(hue.capitalized)
                }
            }
        }
    }
}
