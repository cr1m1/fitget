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
    /// The widget as drawn for a frame, or nil with a note that says why there is none.
    var node: Node?
    var frame = CGSize.zero
    var note: String?
}

/// Draws with the same engine as the phone. Each refresh fetches only what's new and falls back to saved history.
struct Provider: AppIntentTimelineProvider {
    func placeholder(in _: Context) -> Entry { Entry(date: .now) }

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
        do {
            let engine = try Engine(host: SystemHost())
            // The chosen design, else the newest of this size, else the built-in one, so a new widget always shows something.
            let chosen = configuration.design?.design
            guard let design = try chosen ?? saved.last(where: { $0.size == size }) ?? engine.catalog().defaults[size.rawValue] else {
                return Entry(date: .now, note: "Make a \(size.rawValue) design in fitget.")
            }
            guard engine.isSignedIn else {
                return Entry(date: .now, node: try engine.draw(design, frame: context.displaySize), frame: context.displaySize, note: "Sample data. Connect in fitget.")
            }
            var history = try? await engine.load(design, maxAge: fetch ? 15 * 60_000 : 1e15, inWidget: true)
            if history == nil { history = try? await engine.load(design, maxAge: 1e15, inWidget: true) }
            // Made-up numbers would look real here, so without any history the widget says so instead.
            guard let history else { return Entry(date: .now, note: "Can't reach Google Health. Open fitget to refresh.") }
            return Entry(date: .now, node: try engine.draw(design, history: history, frame: context.displaySize), frame: context.displaySize)
        } catch {
            return Entry(date: .now, note: error.localizedDescription)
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
            GeometryReader { room in
                // The desktop and Notification Center can give a widget another size than it was drawn for. It's scaled to fit, never cut off.
                let scale = min(room.size.width / max(entry.frame.width, 1), room.size.height / max(entry.frame.height, 1))
                NodeView(node: node, look: look, scale: scale)
                    .frame(width: entry.frame.width * scale, height: entry.frame.height * scale, alignment: .topLeading)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            .overlay(alignment: .bottom) {
                if let note = entry.note {
                    Text(note).font(.system(size: 10, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.7).foregroundStyle(.white)
                        .padding(.horizontal, 9).padding(.vertical, 4).background(.black.opacity(0.7), in: Capsule()).padding(6)
                }
            }
            .containerBackground(for: .widget) { Rectangle().fill(node.background(look)) }
        } else {
            VStack(spacing: 8) {
                Image(systemName: "heart.text.square").font(.title2)
                Text(entry.note ?? "fitget").font(.callout).multilineTextAlignment(.center)
            }
            .foregroundStyle(.secondary).padding()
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
