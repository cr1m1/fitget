import AppKit
import CoreImage.CIFilterBuiltins
import FitgetKit
import SwiftUI

/// After "Add to Mac" or "Send to iPhone": what happened, then the few steps only a person can do.
struct GuideView: View {
    @Environment(Designer.self) private var designer
    @Environment(\.dismiss) private var dismiss
    let guide: Guide

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    outcome
                    if case .failed = guide.delivery {} else {
                        if guide.destination == .iphone, guide.delivery != .byCode, !designer.signedIn { signInFirst }
                        switch (guide.destination, guide.delivery) {
                        case (.mac, _): macSteps
                        case (.iphone, .byCode): codeSteps
                        case (.iphone, _): phoneSteps(from: 1)
                        }
                    }
                }
                .padding(24)
            }
            .scrollBounceBehavior(.basedOnSize)
            Divider()
            HStack {
                Spacer()
                if case .failed = guide.delivery {
                    Button("Close") { dismiss() }.keyboardShortcut(.cancelAction)
                    Button("Try Again") { retry() }.keyboardShortcut(.defaultAction)
                } else {
                    Button("Done") { dismiss() }.keyboardShortcut(.defaultAction)
                }
            }
            .controlSize(.large).padding(16)
        }
        .frame(width: 540)
        .frame(maxHeight: 700)
        .fixedSize(horizontal: false, vertical: true)
    }

    var name: String { guide.design.name }
    var size: String { guide.design.size.title }

    func retry() {
        switch guide.destination {
        case .mac: designer.addToMac()
        case .iphone: designer.sendToPhone()
        }
    }

    // MARK: What happened

    var outcome: some View {
        HStack(alignment: .top, spacing: 14) {
            if case .failed(let reason) = guide.delivery {
                Image(systemName: "xmark.octagon.fill").font(.system(size: 30)).foregroundStyle(.red)
                heading(guide.destination == .mac ? "“\(name)” wasn't saved" : "“\(name)” wasn't sent", reason)
            } else if guide.delivery == .byCode {
                Image(systemName: "qrcode").font(.system(size: 30)).foregroundStyle(Color.accentColor)
                heading("Bring “\(name)” to your iPhone", "Scriptable's iCloud folder isn't on this Mac, so your iPhone's camera does the work.")
            } else if guide.destination == .mac {
                Image(systemName: "checkmark.circle.fill").font(.system(size: 30)).foregroundStyle(.green)
                heading("“\(name)” is ready for your desktop", "Now put it there. It takes three steps.")
            } else {
                Image(systemName: "checkmark.circle.fill").font(.system(size: 30)).foregroundStyle(.green)
                heading("“\(name)” is on its way to your iPhone", "iCloud needs about a minute. Already have this widget? Then you're done. Otherwise, pick up your iPhone.")
            }
        }
    }

    func heading(_ title: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.title2.weight(.semibold))
            Text(text).foregroundStyle(.secondary).textSelection(.enabled)
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    var signInFirst: some View {
        HStack(spacing: 12) {
            Image(systemName: "heart.slash").foregroundStyle(.orange)
            Text("Your iPhone needs your Google Health sign-in to show your numbers. Connect here, then send again.")
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            Button("Connect") { dismiss(); designer.connect() }
        }
        .padding(12).background(.orange.opacity(0.12), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    // MARK: Steps

    @ViewBuilder var macSteps: some View {
        StepRow(1, "Open the widget gallery", "Control-click an empty part of your desktop and choose Edit Widgets.")
        StepRow(2, "Find fitget", "Type fitget in the search field. Pick the one called fitget. Scriptable's widgets come from your iPhone and don't fit a Mac well.")
        StepRow(3, "Drag the \(size) widget to your desktop", "It shows your newest \(guide.design.size.rawValue) design. To pick another, Control-click the widget and choose Edit “fitget”.")
    }

    @ViewBuilder func phoneSteps(from first: Int) -> some View {
        StepRow(first, "Add a Scriptable widget", "Touch and hold your Home Screen. Tap Edit, then Add Widget. Search for Scriptable, swipe to the \(size) size and tap Add Widget.")
        StepRow(first + 1, "Open its settings", "Touch and hold the new widget, then tap Edit Widget.")
        StepRow(first + 2, "Fill in two fields", "Tap Script and pick fitget. Tap Parameter and type the name of this design:") {
            SettingsCard(name: name)
        }
        Text("Leave Parameter empty and the widget always shows the newest \(guide.design.size.rawValue) design you sent.")
            .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder var codeSteps: some View {
        StepRow(1, "Put fitget in Scriptable", "Install Scriptable from the App Store. Copy the script here, tap + in Scriptable on your iPhone, paste, and name it fitget. You do this once.") {
            CopyButton(title: "Copy Script") { try? Engine.phoneScript() }
        }
        StepRow(2, "Scan this with your iPhone's camera", "Tap the link that appears. The code holds the design only, never your health data.") {
            HStack(alignment: .bottom, spacing: 12) {
                if let link = designer.link(for: guide.design), let image = Self.qr(link) {
                    Image(nsImage: image).interpolation(.none).resizable().frame(width: 190, height: 190).padding(10).background(.white, in: RoundedRectangle(cornerRadius: 12))
                        .accessibilityLabel("QR code that opens this design in Scriptable")
                    CopyButton(title: "Copy Link") { link }
                }
            }
        }
        phoneSteps(from: 3)
    }

    /// CoreImage draws the code on this Mac, so the design never goes to a web service.
    static func qr(_ text: String) -> NSImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "L"
        guard let output = filter.outputImage else { return nil }
        let scaled = output.transformed(by: CGAffineTransform(scaleX: 8, y: 8))
        guard let image = CIContext().createCGImage(scaled, from: scaled.extent) else { return nil }
        return NSImage(cgImage: image, size: NSSize(width: scaled.extent.width, height: scaled.extent.height))
    }
}

/// A numbered step, with something to look at or press under it.
struct StepRow<Extra: View>: View {
    let number: Int
    let title: String
    let text: String
    let extra: Extra

    init(_ number: Int, _ title: String, _ text: String, @ViewBuilder extra: () -> Extra = { EmptyView() }) {
        self.number = number
        self.title = title
        self.text = text
        self.extra = extra()
    }

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            Text("\(number)").font(.callout.monospacedDigit().weight(.bold)).foregroundStyle(.white)
                .frame(width: 30, height: 26).background(Color.accentColor, in: Capsule())
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.headline)
                Text(text).foregroundStyle(.secondary)
                extra.padding(.top, 6)
            }
            .fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// How the iPhone's Edit Widget screen should look when it's filled in.
struct SettingsCard: View {
    let name: String

    var body: some View {
        VStack(spacing: 0) {
            row("Script", "fitget", filled: true)
            Divider().padding(.leading, 14)
            row("When Interacting", "Open App", filled: false)
            Divider().padding(.leading, 14)
            HStack {
                Text("Parameter")
                Spacer()
                CopyButton(title: "Copy") { name }
                Text(name).fontWeight(.semibold).foregroundStyle(Color.accentColor).textSelection(.enabled)
            }
            .padding(.horizontal, 14).padding(.vertical, 9)
        }
        .background(.quaternary.opacity(0.5), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .frame(maxWidth: 400)
    }

    func row(_ label: String, _ value: String, filled: Bool) -> some View {
        HStack {
            Text(label)
            Spacer()
            Text(value).fontWeight(filled ? .semibold : .regular).foregroundStyle(filled ? AnyShapeStyle(Color.accentColor) : AnyShapeStyle(.secondary))
        }
        .padding(.horizontal, 14).padding(.vertical, 11)
        .opacity(filled ? 1 : 0.6)
    }
}

/// Copies text and says so.
struct CopyButton: View {
    let title: String
    let text: () -> String?
    @State private var copied = false

    var body: some View {
        Button {
            guard let text = text() else { return }
            NSPasteboard.general.clearContents()
            copied = NSPasteboard.general.setString(text, forType: .string)
        } label: { Label(copied ? "Copied" : title, systemImage: copied ? "checkmark" : "doc.on.doc") }
            .controlSize(.small)
            .task(id: copied) {
                guard copied else { return }
                try? await Task.sleep(for: .seconds(2))
                copied = false
            }
    }
}
