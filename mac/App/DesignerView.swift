import FitgetKit
import SwiftUI

/// The whole window: designs and blocks on the left, the widget in the middle, its settings on the right.
struct DesignerView: View {
    @Environment(Designer.self) private var designer
    @State private var showInspector = true

    var body: some View {
        @Bindable var designer = designer
        NavigationSplitView {
            LibraryView().navigationSplitViewColumnWidth(min: 300, ideal: 300, max: 440)
        } detail: {
            if let problem = designer.problem {
                ContentUnavailableView("fitget can't draw widgets", systemImage: "exclamationmark.triangle", description: Text(problem))
            } else {
                StageView().navigationSplitViewColumnWidth(min: 420, ideal: 700)
            }
        }
        .navigationSplitViewStyle(.balanced)
        .navigationTitle(designer.design.name)
        .navigationSubtitle(designer.isSaved ? "Saved" : "Not saved")
        .inspector(isPresented: $showInspector) {
            InspectorView().inspectorColumnWidth(min: 250, ideal: 270, max: 340)
        }
        .toolbar { tools }
        .sheet(isPresented: $designer.showSetup) { SetupView() }
        .sheet(item: $designer.guide) { GuideView(guide: $0) }
    }

    @ToolbarContentBuilder var tools: some ToolbarContent {
        ToolbarItem(placement: .principal) {
            Picker("Widget size", selection: Binding(get: { designer.design.size }, set: { designer.resizeWidget($0) })) {
                ForEach(SizeName.allCases) { Text($0.title).tag($0) }
            }
            .pickerStyle(.segmented).fixedSize().help("The widget's size")
        }
        ToolbarItemGroup(placement: .primaryAction) {
            Button { designer.undo() } label: { Label("Undo", systemImage: "arrow.uturn.backward") }.disabled(!designer.canUndo).help("Undo")
            Button { designer.redo() } label: { Label("Redo", systemImage: "arrow.uturn.forward") }.disabled(!designer.canRedo).help("Redo")
        }
        ToolbarItem(placement: .primaryAction) {
            Button { designer.addToMac() } label: { Label("Add to Mac", systemImage: "desktopcomputer").labelStyle(.titleAndIcon).padding(.horizontal, 4) }
                .disabled(designer.isEmpty).help("Save this design and put it on your desktop")
        }
        ToolbarItem(placement: .primaryAction) {
            Button { designer.sendToPhone() } label: { Label("Send to iPhone", systemImage: "iphone").labelStyle(.titleAndIcon).padding(.horizontal, 4) }
                .buttonStyle(.borderedProminent).disabled(designer.isEmpty).help("Save this design and send it to your iPhone")
        }
        ToolbarItem(placement: .primaryAction) {
            Button { showInspector.toggle() } label: { Label("Settings", systemImage: "sidebar.trailing") }.help("Show or hide settings")
        }
    }
}

/// A sentence at the top of the canvas. Problems are red and stay; news leaves after a few seconds.
struct NoticeView: View {
    @Environment(Designer.self) private var designer
    let notice: Notice

    var body: some View {
        let bad = notice.kind == .problem
        HStack(spacing: 10) {
            Image(systemName: bad ? "exclamationmark.triangle.fill" : "checkmark.circle.fill")
                .foregroundStyle(bad ? AnyShapeStyle(.white) : AnyShapeStyle(.green))
            Text(notice.text).fontWeight(.medium).fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
            if notice.canUndo { Button("Undo") { designer.undo() }.controlSize(.small) }
            Button { designer.notice = nil } label: { Image(systemName: "xmark").fontWeight(.semibold) }
                .buttonStyle(.plain).accessibilityLabel("Dismiss")
        }
        .foregroundStyle(bad ? AnyShapeStyle(.white) : AnyShapeStyle(.primary))
        .padding(.horizontal, 14).padding(.vertical, 10)
        .background(bad ? AnyShapeStyle(Color(red: 0.78, green: 0.16, blue: 0.14)) : AnyShapeStyle(.regularMaterial), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .shadow(color: .black.opacity(0.2), radius: 12, y: 4)
        .frame(maxWidth: 520)
        .task(id: notice.id) {
            guard !bad else { return }
            try? await Task.sleep(for: .seconds(6))
            if designer.notice?.id == notice.id { designer.notice = nil }
        }
    }
}
