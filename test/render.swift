import AppKit
import SwiftUI

struct Tone: Decodable { var hex: String; var alpha: Double }
struct Paint: Decodable { var light: Tone; var dark: Tone }
struct FontSpec: Decodable { var size: Double; var weight: String; var rounded: Bool }
struct Extent: Decodable { var width: CGFloat; var height: CGFloat }
struct Gradient2: Decodable { var colors: [Paint] }
struct Progress2: Decodable { var value, thickness: CGFloat; var progressColor, trackColor: Paint }
enum Step: Decodable {
    case word(String), number(CGFloat)
    init(from d: Decoder) throws { let c = try d.singleValueContainer(); if let n = try? c.decode(CGFloat.self) { self = .number(n) } else { self = .word(try c.decode(String.self)) } }
    var n: CGFloat { if case .number(let v) = self { v } else { 0 } }
}
struct Op: Decodable { var kind: String; var steps: [[Step]]; var alpha: Double; var width: CGFloat? }
struct Drawing: Decodable { var width, height: CGFloat; var ops: [Op] }
struct Node: Decodable {
    var drawing: Drawing?
    var progress: Progress2?
    var backgroundGradient: Gradient2?
    var type: String
    var children: [Node]?
    var axis, align, value, symbol: String?
    var spacing, length, cornerRadius, minimumScaleFactor: CGFloat?
    var lineLimit: Int?
    var padding: [Double]?
    var size: SizeOrNumber?
    var imageSize: Extent?
    var backgroundColor, textColor, tintColor: Paint?
    var font: FontSpec?
    var addAccessoryWidgetBackground: Bool?
}
enum SizeOrNumber: Decodable {
    case extent(Extent), number(Double)
    init(from d: Decoder) throws {
        let c = try d.singleValueContainer()
        if let n = try? c.decode(Double.self) { self = .number(n) } else { self = .extent(try c.decode(Extent.self)) }
    }
}
struct Job: Decodable { var name: String; var size: [Double]; var look: String; var widget: Node }

struct NodeView: View {
    var node: Node
    var look: String

    // Clear and lock looks follow Apple's accented mode: everything white, opacity kept.
    func color(_ p: Paint) -> Color {
        let t = look == "light" ? p.light : p.dark
        if look == "clear" || look == "lock" { return .white.opacity(t.alpha) }
        let v = Int(t.hex.dropFirst(), radix: 16)!
        return Color(.sRGB, red: Double(v >> 16) / 255, green: Double(v >> 8 & 255) / 255, blue: Double(v & 255) / 255, opacity: t.alpha)
    }
    static let weights: [String: Font.Weight] = ["regular": .regular, "medium": .medium, "semibold": .semibold, "bold": .bold]

    @ViewBuilder var kids: some View {
        ForEach(Array((node.children ?? []).enumerated()), id: \.offset) { NodeView(node: $1, look: look) }
    }

    var body: some View {
        switch node.type {
        case "text":
            Text(node.value!)
                .font(.system(size: node.font!.size, weight: Self.weights[node.font!.weight]!, design: node.font!.rounded ? .rounded : .default))
                .foregroundStyle(color(node.textColor!))
                .lineLimit(node.lineLimit == 0 ? nil : node.lineLimit)
                .minimumScaleFactor(node.minimumScaleFactor ?? 1)
        case "image" where node.drawing != nil:
            Canvas { context, _ in
                for op in node.drawing!.ops {
                    var path = Path()
                    for step in op.steps {
                        guard case .word(let kind) = step[0] else { continue }
                        let v = step.dropFirst().map(\.n)
                        switch kind {
                        case "M": path.move(to: CGPoint(x: v[0], y: v[1]))
                        case "L": path.addLine(to: CGPoint(x: v[0], y: v[1]))
                        case "R": path.addRoundedRect(in: CGRect(x: v[0], y: v[1], width: v[2], height: v[3]), cornerSize: CGSize(width: v[4], height: v[4]))
                        default: path.addEllipse(in: CGRect(x: v[0], y: v[1], width: v[2], height: v[3]))
                        }
                    }
                    let shade = GraphicsContext.Shading.color(color(node.tintColor!).opacity(op.alpha))
                    if op.kind == "fill" { context.fill(path, with: shade) } else { context.stroke(path, with: shade, lineWidth: op.width!) }
                }
            }
            .frame(width: node.imageSize!.width, height: node.imageSize!.height)
        case "image":
            Image(systemName: node.symbol!).resizable().aspectRatio(contentMode: .fit).fontWeight(.semibold)
                .frame(width: node.imageSize?.width, height: node.imageSize?.height)
                .foregroundStyle(node.tintColor.map(color) ?? .white)
        case "spacer":
            if let l = node.length { Color.clear.frame(width: l, height: l).fixedSize() } else { Spacer(minLength: 0) }
        default: stack
        }
    }

    var stack: some View {
        let p = node.padding ?? [0, 0, 0, 0]
        var extent: Extent?
        if case .extent(let e)? = node.size { extent = e }
        let vertical = node.type == "widget" || node.axis == "v"
        let across: VerticalAlignment = node.align == "bottom" ? .bottom : node.align == "center" ? .center : .top
        let ring = node.progress
        return Group {
            if vertical { VStack(alignment: .leading, spacing: node.spacing) { kids } }
            else { HStack(alignment: across, spacing: node.spacing) { kids } }
        }
        .padding(EdgeInsets(top: p[0], leading: p[1], bottom: p[2], trailing: p[3]))
        .frame(width: positive(extent?.width), height: positive(extent?.height), alignment: ring != nil ? .center : vertical ? .topLeading : .leading)
        .overlay {
            if let ring {
                Circle().inset(by: ring.thickness / 2).stroke(color(ring.trackColor), lineWidth: ring.thickness)
                Circle().inset(by: ring.thickness / 2).trim(from: 0, to: ring.value / 100)
                    .stroke(color(ring.progressColor), style: StrokeStyle(lineWidth: ring.thickness, lineCap: .round)).rotationEffect(.degrees(-90))
            }
        }
        .background(node.type == "widget" ? .clear : node.backgroundColor.map(color) ?? .clear)
        .clipShape(RoundedRectangle(cornerRadius: node.cornerRadius ?? 0, style: .continuous))
    }
}

@MainActor func render(_ job: Job, to folder: URL) throws {
    let (w, h) = (job.size[0], job.size[1])
    let lock = job.look == "lock", clear = job.look == "clear"
    let surface: Color = lock ? .clear : clear ? .white.opacity(0.18) : job.look == "light" ? .white : Color(white: 0.098)
    let wallpaper = LinearGradient(colors: [Color(red: 0.25, green: 0.45, blue: 0.75), Color(red: 0.12, green: 0.16, blue: 0.35)], startPoint: .top, endPoint: .bottom)
    let gradient = clear ? nil : job.widget.backgroundGradient.map { g in
        LinearGradient(colors: g.colors.map { NodeView(node: job.widget, look: "light").color($0) }, startPoint: .top, endPoint: .bottom)
    }
    let view = NodeView(node: job.widget, look: job.look)
        .frame(width: w, height: h, alignment: lock ? .center : .leading)
        .background(gradient.map(AnyShapeStyle.init) ?? AnyShapeStyle(surface))
        .background(job.widget.addAccessoryWidgetBackground == true ? Color.white.opacity(0.2) : .clear)
        .clipShape(RoundedRectangle(cornerRadius: lock ? (w == h ? 36 : 0) : 24, style: .continuous))
        .padding(14).background(wallpaper)
        .environment(\.colorScheme, job.look == "light" ? .light : .dark)
    let renderer = ImageRenderer(content: view)
    renderer.scale = 3
    let png = NSBitmapImageRep(cgImage: renderer.cgImage!).representation(using: .png, properties: [:])!
    try png.write(to: folder.appending(path: job.name + ".png"))
}

let folder = URL(filePath: CommandLine.arguments[1])
/// Scriptable sizes a stack automatically in any direction set to zero.
func positive(_ n: CGFloat?) -> CGFloat? { n.flatMap { $0 > 0 ? $0 : nil } }
struct Input: Decodable { var jobs: [Job]; var symbols: [String] }
let input = try JSONDecoder().decode(Input.self, from: Data(contentsOf: folder.appending(path: "jobs.json")))
let jobs = input.jobs
func symbols(_ node: Node) -> [String] { [node.symbol].compactMap { $0 } + (node.children ?? []).flatMap(symbols) }
for name in Set(input.symbols + jobs.flatMap { symbols($0.widget) }) where NSImage(systemSymbolName: name, accessibilityDescription: nil) == nil { print("MISSING SYMBOL \(name)") }
try MainActor.assumeIsolated { for job in jobs { try render(job, to: folder) } }
print("\(jobs.count) previews in \(folder.path())")
