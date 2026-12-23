import FitgetKit
import SwiftUI

// The widget in place, at its true size next to everything around it. Scenes are laid out in the device's own
// points and multiplied by `scale`, like the widget itself, so they stay sharp.

/// An iPhone's Home Screen, 402 × 874 points.
struct PhoneScene: View {
    @Environment(Designer.self) private var designer

    static let screen = CGSize(width: 402, height: 874)
    static let edge: CGFloat = 32, top: CGFloat = 78, icon: CGFloat = 64
    static let across: CGFloat = (338 - 64) / 3, down: CGFloat = 98

    var body: some View {
        GeometryReader { room in
            let scale = min((room.size.height - 48) / (Self.screen.height + 20), (room.size.width - 48) / (Self.screen.width + 20), 1)
            phone(scale).frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .accessibilityElement().accessibilityLabel("The widget on an iPhone's Home Screen")
    }

    func phone(_ scale: CGFloat) -> some View {
        let size = designer.design.size
        let frame = designer.frame
        return ZStack(alignment: .topLeading) {
            Wallpaper(look: designer.look)
            status(scale)
            if let node = designer.tree() {
                WidgetPreview(node: node, look: designer.look, size: frame, scale: scale)
                    .offset(x: Self.edge * scale, y: Self.top * scale)
            }
            caption("Scriptable", scale).frame(width: frame.width * scale)
                .offset(x: Self.edge * scale, y: (Self.top + frame.height + 5) * scale)
            ForEach(free(size), id: \.self) { cell in
                AppTile(index: cell.y * 4 + cell.x, side: Self.icon * scale, look: designer.look)
                    .offset(x: (Self.edge + CGFloat(cell.x) * Self.across) * scale, y: (Self.top + CGFloat(cell.y) * Self.down) * scale)
            }
            dock(scale)
        }
        .frame(width: Self.screen.width * scale, height: Self.screen.height * scale)
        .clipShape(RoundedRectangle(cornerRadius: 56 * scale, style: .continuous))
        .padding(10 * scale)
        .background(Color.black, in: RoundedRectangle(cornerRadius: 66 * scale, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: 66 * scale, style: .continuous).strokeBorder(Color(white: 0.45), lineWidth: 1.5) }
        .shadow(color: .black.opacity(0.28), radius: 24, y: 10)
    }

    /// The places the widget leaves for apps, on six rows of four.
    func free(_ size: SizeName) -> [Cell] {
        let taken = size == .small ? (cols: 2, rows: 2) : size == .medium ? (cols: 4, rows: 2) : (cols: 4, rows: 4)
        return (0..<6).flatMap { y in (0..<4).map { Cell(x: $0, y: y) } }.filter { $0.x >= taken.cols || $0.y >= taken.rows }
    }

    func status(_ scale: CGFloat) -> some View {
        ZStack {
            Capsule().fill(.black).frame(width: 122 * scale, height: 36 * scale)
            HStack {
                Text("9:41").font(.system(size: 17 * scale, weight: .semibold)).frame(width: 110 * scale)
                Spacer()
                HStack(spacing: 5 * scale) {
                    Image(systemName: "cellularbars")
                    Image(systemName: "wifi")
                    Image(systemName: "battery.100percent")
                }
                .font(.system(size: 14 * scale, weight: .semibold)).frame(width: 110 * scale)
            }
        }
        .foregroundStyle(.white)
        .frame(width: Self.screen.width * scale, height: 36 * scale)
        .offset(y: 14 * scale)
    }

    func caption(_ text: String, _ scale: CGFloat) -> some View {
        Text(text).font(.system(size: 12 * scale, weight: .medium)).foregroundStyle(.white)
    }

    func dock(_ scale: CGFloat) -> some View {
        ZStack(alignment: .topLeading) {
            RoundedRectangle(cornerRadius: 38 * scale, style: .continuous).fill(.white.opacity(0.22))
            ForEach(0..<4, id: \.self) { index in
                AppTile(index: index + 24, side: Self.icon * scale, look: designer.look)
                    .offset(x: (Self.edge - 14 + CGFloat(index) * Self.across) * scale, y: 15 * scale)
            }
        }
        .frame(width: (Self.screen.width - 28) * scale, height: 94 * scale)
        .offset(x: 14 * scale, y: (Self.screen.height - 108) * scale)
    }
}

/// The corner of a Mac's desktop where widgets go, 980 × 640 points.
struct DesktopScene: View {
    @Environment(Designer.self) private var designer
    static let desk = CGSize(width: 980, height: 640)

    var body: some View {
        GeometryReader { room in
            let scale = min((room.size.width - 48) / Self.desk.width, (room.size.height - 48) / Self.desk.height, 1.4)
            desk(scale).frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .accessibilityElement().accessibilityLabel("The widget on a Mac's desktop")
    }

    func desk(_ scale: CGFloat) -> some View {
        ZStack(alignment: .topLeading) {
            Wallpaper(look: designer.look)
            menuBar(scale)
            if let node = designer.tree() {
                WidgetPreview(node: node, look: designer.look, size: designer.frame, scale: scale)
                    .shadow(color: .black.opacity(0.2), radius: 6 * scale, y: 2 * scale)
                    .offset(x: 20 * scale, y: 50 * scale)
            }
            window(scale).offset(x: 430 * scale, y: 76 * scale)
            dock(scale)
        }
        .frame(width: Self.desk.width * scale, height: Self.desk.height * scale)
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(.black.opacity(0.35), lineWidth: 1) }
        .shadow(color: .black.opacity(0.25), radius: 20, y: 8)
    }

    func menuBar(_ scale: CGFloat) -> some View {
        HStack(spacing: 18 * scale) {
            Image(systemName: "apple.logo")
            Text("Finder").fontWeight(.bold)
            ForEach(["File", "Edit", "View", "Go"], id: \.self) { Text($0) }
            Spacer()
            Image(systemName: "wifi")
            Image(systemName: "battery.100percent")
            Text("9:41")
        }
        .font(.system(size: 13 * scale, weight: .medium)).foregroundStyle(.white)
        .padding(.horizontal, 16 * scale)
        .frame(width: Self.desk.width * scale, height: 30 * scale)
        .background(.black.opacity(0.18))
    }

    /// A window to compare the widget's size with.
    func window(_ scale: CGFloat) -> some View {
        let light = designer.look == .light
        return VStack(alignment: .leading, spacing: 12 * scale) {
            HStack(spacing: 8 * scale) {
                ForEach([Color.red, .yellow, .green], id: \.self) { Circle().fill($0.opacity(0.85)).frame(width: 12 * scale, height: 12 * scale) }
            }
            ForEach(0..<8, id: \.self) { line in
                Capsule().fill(.primary.opacity(0.1)).frame(width: (line % 3 == 2 ? 280 : 450) * scale, height: 9 * scale)
            }
            Spacer(minLength: 0)
        }
        .padding(16 * scale)
        .frame(width: 520 * scale, height: 400 * scale, alignment: .topLeading)
        .background(light ? Color(white: 0.97) : Color(white: 0.16), in: RoundedRectangle(cornerRadius: 16 * scale, style: .continuous))
        .shadow(color: .black.opacity(0.3), radius: 18 * scale, y: 8 * scale)
        .environment(\.colorScheme, light ? .light : .dark)
    }

    func dock(_ scale: CGFloat) -> some View {
        HStack(spacing: 10 * scale) { ForEach(0..<9, id: \.self) { AppTile(index: $0 + 3, side: 48 * scale, look: designer.look) } }
            .padding(8 * scale)
            .background(.white.opacity(0.25), in: RoundedRectangle(cornerRadius: 20 * scale, style: .continuous))
            .frame(width: Self.desk.width * scale)
            .offset(y: (Self.desk.height - 74) * scale)
    }
}

struct Wallpaper: View {
    let look: Look

    var body: some View {
        let colors: [Color] = look == .light ? [Color(hex: "#7fb2e5"), Color(hex: "#a9a4e0"), Color(hex: "#f0b9a8")] : [Color(hex: "#141c3a"), Color(hex: "#2b2350"), Color(hex: "#4a2a4e")]
        LinearGradient(colors: colors, startPoint: .topLeading, endPoint: .bottomTrailing)
    }
}

/// A made-up app icon, so the widget has neighbours that follow the appearance too.
struct AppTile: View {
    let index: Int
    let side: CGFloat
    let look: Look

    static let symbols = [
        "message.fill", "camera.fill", "map.fill", "music.note", "envelope.fill", "calendar", "cloud.sun.fill", "clock.fill",
        "book.fill", "cart.fill", "gamecontroller.fill", "photo.fill",
    ]
    static let hues: [Color] = [.green, .gray, .teal, .pink, .blue, .red, .cyan, .orange, .brown, .indigo, .purple, .mint]

    var body: some View {
        let hue = Self.hues[index % Self.hues.count]
        RoundedRectangle(cornerRadius: side * 0.24, style: .continuous)
            .fill(look == .light ? AnyShapeStyle(hue.gradient) : look == .dark ? AnyShapeStyle(Color(white: 0.13).gradient) : AnyShapeStyle(.white.opacity(0.14)))
            .overlay {
                Image(systemName: Self.symbols[index % Self.symbols.count]).font(.system(size: side * 0.42, weight: .medium))
                    .foregroundStyle(look == .dark ? hue : .white)
            }
            .frame(width: side, height: side)
    }
}
