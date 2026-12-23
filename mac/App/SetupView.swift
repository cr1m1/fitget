import FitgetKit
import SwiftUI
import UniformTypeIdentifiers

/// Walks through making a Google Cloud client, then checks the downloaded file at once.
struct SetupView: View {
    @Environment(Designer.self) private var designer
    @Environment(\.dismiss) private var dismiss
    @State private var problem: String?
    @State private var choosing = false
    @State private var hovering = false

    static func console(_ path: String) -> URL { URL(string: "https://console.cloud.google.com/\(path)") ?? URL(fileURLWithPath: "/") }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Connect Google Health").font(.title2.weight(.semibold))
                        Text("fitget uses your own Google Cloud project, so your health data only goes between Google and your devices. It takes about five minutes, once.")
                            .foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    }
                    steps
                    if let problem {
                        Label(problem, systemImage: "exclamationmark.triangle.fill").foregroundStyle(.white).fixedSize(horizontal: false, vertical: true)
                            .padding(12).frame(maxWidth: .infinity, alignment: .leading)
                            .background(Color(red: 0.78, green: 0.16, blue: 0.14), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    }
                }
                .padding(24)
            }
            Divider()
            HStack {
                Spacer()
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                Button("Sign in with Google") { dismiss(); Task { await designer.signIn() } }
                    .keyboardShortcut(.defaultAction).disabled(designer.client == nil)
            }
            .controlSize(.large).padding(16)
        }
        .frame(width: 560, height: 680)
        .fileImporter(isPresented: $choosing, allowedContentTypes: [.json]) { result in
            if case .success(let url) = result { use(url) }
        }
    }

    @ViewBuilder var steps: some View {
        StepRow(1, "Create a project", "Any name works.") { Link("Open Google Cloud", destination: Self.console("projectcreate")) }
        StepRow(2, "Turn on the Google Health API", "Choose Enable on its page.") { Link("Find it in the API Library", destination: Self.console("apis/library/browse?q=google%20health%20api")) }
        StepRow(3, "Set up the consent screen", "Choose External, then add your own Google account as a test user.") { Link("Open Google Auth Platform", destination: Self.console("auth/overview")) }
        StepRow(4, "Add four permissions", "Choose Add or remove scopes, paste these under Manually add scopes, and save.") {
            HStack(spacing: 14) {
                CopyButton(title: "Copy Permissions") { designer.catalog?.scopes.joined(separator: ",\n") }
                Link("Open Data access", destination: Self.console("auth/scopes"))
            }
        }
        StepRow(5, "Create a client", "Choose Create client, then the type Desktop app. Download its JSON file.") { Link("Open Clients", destination: Self.console("auth/clients")) }
        StepRow(6, "Give fitget the file", "It checks the file right away.") { drop }
    }

    var drop: some View {
        let ready = designer.client != nil
        return VStack(spacing: 8) {
            Label(ready ? "Your client is ready. Sign in now." : "Drop the JSON file here", systemImage: ready ? "checkmark.circle.fill" : "arrow.down.doc")
                .fontWeight(.medium).foregroundStyle(ready ? AnyShapeStyle(.green) : AnyShapeStyle(.primary))
            Button(ready ? "Choose Another…" : "Choose File…") { choosing = true }
        }
        .frame(maxWidth: .infinity).padding(.vertical, 18)
        .background(hovering ? Color.accentColor.opacity(0.15) : .clear, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(style: StrokeStyle(lineWidth: 1.5, dash: [6, 4]))
                .foregroundStyle(hovering ? AnyShapeStyle(Color.accentColor) : AnyShapeStyle(.secondary))
        }
        .dropDestination(for: URL.self) { urls, _ in
            urls.first.map(use) != nil
        } isTargeted: { hovering = $0 }
    }

    func use(_ url: URL) {
        let access = url.startAccessingSecurityScopedResource()
        defer { if access { url.stopAccessingSecurityScopedResource() } }
        do {
            try designer.useClient(file: try String(contentsOf: url, encoding: .utf8))
            problem = nil
        } catch {
            problem = error.localizedDescription
        }
    }
}
