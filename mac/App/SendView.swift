import AppKit
import CoreImage.CIFilterBuiltins
import FitgetKit
import SwiftUI

/// Sends the design through iCloud, or shows a QR code that opens it in Scriptable.
struct SendView: View {
    @Environment(Designer.self) private var designer
    @Environment(\.dismiss) private var dismiss
    @State private var sent = false

    var body: some View {
        VStack(spacing: 16) {
            Text("Send to iPhone").font(.title2.weight(.semibold))
            if designer.library.phone.exists {
                Text(sent ? sentNote : "fitget puts the design and the latest script in Scriptable's iCloud folder\(designer.signedIn ? ", with your login the first time" : "").")
                    .multilineTextAlignment(.center).foregroundStyle(.secondary)
                HStack {
                    Button(sent ? "Done" : "Cancel") { dismiss() }
                    if !sent { Button("Send") { sent = designer.sendToPhone() }.buttonStyle(.borderedProminent) }
                }
            } else {
                Text("Scriptable's iCloud folder isn't on this Mac. Scan this with your iPhone's camera to open the design in Scriptable.")
                    .multilineTextAlignment(.center).foregroundStyle(.secondary)
                if let link = designer.link(), let image = Self.qr(link) {
                    Image(nsImage: image).interpolation(.none).resizable().frame(width: 220, height: 220)
                    Button("Copy link") { NSPasteboard.general.clearContents(); NSPasteboard.general.setString(link, forType: .string) }
                }
                Button("Done") { dismiss() }
            }
        }
        .padding(24)
        .frame(width: 420)
    }

    var sentNote: String {
        "Sent. iCloud brings it to Scriptable in about a minute. On your iPhone, add a \(designer.design.size.rawValue) Scriptable widget, "
            + "choose Edit Widget, set Script to fitget and type \(designer.design.name) as the Parameter."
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
