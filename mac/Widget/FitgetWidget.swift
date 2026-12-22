import AppIntents
import FitgetKit
import SwiftUI
import WidgetKit

/// A design the widget can show, from the designs saved in the Mac app.
struct DesignEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Design"
    static let defaultQuery = DesignQuery()
    let id: String
    let design: Design
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(design.name)", subtitle: "\(design.size.title)") }
}

struct DesignQuery: EntityQuery {
    func entities(for identifiers: [String]) async throws -> [DesignEntity] {
        all().filter { identifiers.contains($0.id) }
    }

    func suggestedEntities() async throws -> [DesignEntity] { all() }

    func all() -> [DesignEntity] { Library().designs().map { DesignEntity(id: $0.id, design: $0) } }
}

struct ChooseDesign: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Choose a design"
    static let description = IntentDescription("Pick one of the designs saved in fitget.")
    @Parameter(title: "Design") var design: DesignEntity?
}

struct Entry: TimelineEntry {
    let date: Date
    let node: Node?
    let note: String?
}

/// Draws with the same engine as the phone. Each refresh fetches only what's new and falls back to saved history.
struct Provider: AppIntentTimelineProvider {
    func placeholder(in _: Context) -> Entry { Entry(date: .now, node: nil, note: nil) }

    func snapshot(for configuration: ChooseDesign, in context: Context) async -> Entry {
        await entry(for: configuration, in: context, fetch: false)
    }

    func timeline(for configuration: ChooseDesign, in context: Context) async -> Timeline<Entry> {
        let entry = await entry(for: configuration, in: context, fetch: !context.isPreview)
        return Timeline(entries: [entry], policy: .after(.now.addingTimeInterval(30 * 60)))
    }

    func entry(for configuration: ChooseDesign, in context: Context, fetch: Bool) async -> Entry {
        let size: SizeName = switch context.family {
        case .systemSmall: .small
        case .systemLarge, .systemExtraLarge: .large
        default: .medium
        }
        let saved = Library().designs()
        let design = configuration.design?.design ?? saved.last(where: { $0.size == size })
        guard let design else { return Entry(date: .now, node: nil, note: "Make a \(size.rawValue) design in fitget and save it.") }
        do {
            let engine = try Engine(host: SystemHost())
            var history: String?
            var note: String?
            if engine.isSignedIn {
                history = try? await engine.load(design, maxAge: fetch ? 15 * 60_000 : 1e15, inWidget: true)
                if history == nil { history = try? await engine.load(design, maxAge: 1e15, inWidget: true) }
            } else {
                note = "Sample data. Sign in with Google in fitget."
            }
            let node = try engine.draw(design, history: history, frame: context.displaySize)
            return Entry(date: .now, node: node, note: note)
        } catch {
            return Entry(date: .now, node: nil, note: error.localizedDescription)
        }
    }
}

struct EntryView: View {
    var entry: Entry
    @Environment(\.colorScheme) private var scheme
    @Environment(\.widgetRenderingMode) private var mode

    var look: Look { mode == .accented || mode == .vibrant ? .tinted : scheme == .dark ? .dark : .light }

    var body: some View {
        if let node = entry.node {
            NodeView(node: node, look: look)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .overlay(alignment: .bottomTrailing) {
                    if let note = entry.note { Text(note).font(.system(size: 9)).foregroundStyle(.secondary).padding(6) }
                }
                .containerBackground(for: .widget) { Rectangle().fill(node.background(look)) }
        } else {
            Text(entry.note ?? "fitget").font(.callout).foregroundStyle(.secondary).multilineTextAlignment(.center).padding()
                .containerBackground(.background, for: .widget)
        }
    }
}

@main
struct FitgetWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "fitget", intent: ChooseDesign.self, provider: Provider()) { EntryView(entry: $0) }
            .configurationDisplayName("fitget")
            .description("Your Google Health data, drawn the way you designed it.")
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
            .contentMarginsDisabled()
    }
}
