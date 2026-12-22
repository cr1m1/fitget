import FitgetKit
import SwiftUI

/// The whole window: blocks and designs on the left, the widget in the middle, its settings on the right.
struct DesignerView: View {
    @Environment(Designer.self) private var designer
    @State private var showSetup = false
    @State private var showSend = false

    var body: some View {
        @Bindable var designer = designer
        NavigationSplitView {
            LibraryView().navigationSplitViewColumnWidth(min: 260, ideal: 300, max: 380)
        } detail: {
            if let problem = designer.problem {
                ContentUnavailableView("fitget can't draw widgets", systemImage: "exclamationmark.triangle", description: Text(problem))
            } else {
                StageView()
            }
        }
        .inspector(isPresented: .constant(true)) {
            InspectorView().inspectorColumnWidth(min: 240, ideal: 270, max: 340)
        }
        .toolbar {
            ToolbarItem(placement: .navigation) {
                TextField("Name", text: Binding(get: { designer.design.name }, set: { designer.rename($0) }))
                    .textFieldStyle(.roundedBorder).frame(width: 180)
                    .accessibilityIdentifier("name")
            }
            ToolbarItem(placement: .principal) {
                Picker("Widget size", selection: Binding(get: { designer.design.size }, set: { designer.resizeWidget($0) })) {
                    ForEach(SizeName.allCases) { Text($0.title).tag($0) }
                }
                .pickerStyle(.segmented).frame(width: 220)
            }
            ToolbarItemGroup(placement: .primaryAction) {
                Button { designer.undo() } label: { Label("Undo", systemImage: "arrow.uturn.backward") }.disabled(!designer.canUndo)
                Button { designer.redo() } label: { Label("Redo", systemImage: "arrow.uturn.forward") }.disabled(!designer.canRedo)
                Button("Save") { designer.save() }
                if designer.signedIn {
                    Button { Task { await designer.refresh() } } label: { Label("Refresh data", systemImage: "arrow.clockwise") }.disabled(designer.loading)
                } else if designer.client == nil {
                    Button("Set up Google sign-in") { showSetup = true }
                } else {
                    Button("Sign in with Google") { Task { await designer.signIn() } }
                }
                Button("Send to iPhone") { showSend = true }.buttonStyle(.borderedProminent)
            }
        }
        .overlay(alignment: .bottom) {
            if let message = designer.message {
                Text(message)
                    .padding(.horizontal, 14).padding(.vertical, 8)
                    .background(.thickMaterial, in: Capsule())
                    .padding(.bottom, 64)
                    .onTapGesture { designer.message = nil }
                    .task(id: message) {
                        try? await Task.sleep(for: .seconds(5))
                        if designer.message == message { designer.message = nil }
                    }
            }
        }
        .sheet(isPresented: $showSetup) { SetupView() }
        .sheet(isPresented: $showSend) { SendView() }
    }
}
