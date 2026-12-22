import FitgetKit
import SwiftUI
import UniformTypeIdentifiers

/// Walks through making a Google Cloud client, then checks the downloaded file at once.
struct SetupView: View {
    @Environment(Designer.self) private var designer
    @Environment(\.dismiss) private var dismiss
    @State private var problem: String?
    @State private var choosing = false

    static let steps: [(String, String, URL?)] = [
        ("Create a project", "In Google Cloud, create a project for fitget.", URL(string: "https://console.cloud.google.com/projectcreate")),
        ("Turn on the Google Health API", "Search for it in the API Library and turn it on.", URL(string: "https://console.cloud.google.com/apis/library")),
        ("Set up the consent screen", "Choose External, add yourself as a test user, and add the four Google Health read-only scopes.", URL(string: "https://console.cloud.google.com/auth/overview")),
        ("Create a Desktop app client", "Under Clients, choose Create client, then Desktop app.", URL(string: "https://console.cloud.google.com/auth/clients")),
        ("Download its JSON", "Then drop the file here, or choose it.", nil),
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Set up Google sign-in").font(.title2.weight(.semibold))
            Text("fitget signs in with your own Google Cloud client, so your health data only goes between Google and your devices.")
                .foregroundStyle(.secondary)
            ForEach(Array(Self.steps.enumerated()), id: \.offset) { number, step in
                HStack(alignment: .top, spacing: 10) {
                    Text("\(number + 1)").font(.callout.monospacedDigit().weight(.semibold)).frame(width: 22, height: 22)
                        .background(.quaternary, in: Circle())
                    VStack(alignment: .leading, spacing: 2) {
                        if let url = step.2 { Link(step.0, destination: url).font(.body.weight(.medium)) } else { Text(step.0).font(.body.weight(.medium)) }
                        Text(step.1).font(.callout).foregroundStyle(.secondary)
                    }
                }
            }
            if let scopes = designer.catalog?.scopes {
                Text(scopes.joined(separator: "\n")).font(.caption.monospaced()).textSelection(.enabled)
                    .padding(8).frame(maxWidth: .infinity, alignment: .leading).background(.quaternary.opacity(0.5), in: RoundedRectangle(cornerRadius: 8))
            }
            RoundedRectangle(cornerRadius: 12).strokeBorder(style: StrokeStyle(lineWidth: 1.5, dash: [6, 4])).foregroundStyle(.secondary)
                .frame(height: 80)
                .overlay { Button("Choose the client file…") { choosing = true } }
                .dropDestination(for: URL.self) { urls, _ in
                    urls.first.map(use) != nil
                }
            if let problem { Text(problem).foregroundStyle(.red) }
            HStack {
                Spacer()
                Button("Cancel") { dismiss() }
                Button("Sign in with Google") { dismiss(); Task { await designer.signIn() } }
                    .buttonStyle(.borderedProminent).disabled(designer.client == nil)
            }
        }
        .padding(24)
        .frame(width: 520)
        .fileImporter(isPresented: $choosing, allowedContentTypes: [.json]) { result in
            if case .success(let url) = result { use(url) }
        }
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
