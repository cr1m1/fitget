import FitgetKit
import SwiftUI

@main
struct FitgetApp: App {
    @State private var designer = Designer()

    var body: some Scene {
        // One window: there is one design being edited.
        Window("fitget", id: "main") {
            DesignerView()
                .environment(designer)
                .frame(minWidth: 1060, minHeight: 640)
                .task { await designer.refresh() }
        }
        .defaultSize(width: 1280, height: 820)
        .windowResizability(.contentMinSize)
        .windowToolbarStyle(.unified)
        .commands { DesignCommands(designer: designer) }
    }
}

/// Every action in the window is in the menus too, with the usual shortcuts.
struct DesignCommands: Commands {
    let designer: Designer

    var body: some Commands {
        CommandGroup(replacing: .newItem) {
            Menu("New Widget") {
                ForEach(SizeName.allCases) { size in Button(size.title) { designer.startEmpty(size) } }
            }
        }
        CommandGroup(replacing: .undoRedo) {
            Button("Undo") { designer.undo() }.keyboardShortcut("z").disabled(!designer.canUndo)
            Button("Redo") { designer.redo() }.keyboardShortcut("z", modifiers: [.command, .shift]).disabled(!designer.canRedo)
        }
        CommandGroup(replacing: .saveItem) {
            Button("Save") { designer.saveQuietly() }.keyboardShortcut("s").disabled(designer.isEmpty)
            Divider()
            Button("Add to Mac…") { designer.addToMac() }.keyboardShortcut("m", modifiers: [.command, .shift]).disabled(designer.isEmpty)
            Button("Send to iPhone…") { designer.sendToPhone() }.keyboardShortcut("i", modifiers: [.command, .shift]).disabled(designer.isEmpty)
        }
        CommandMenu("Widget") {
            ForEach(Array(SizeName.allCases.enumerated()), id: \.element) { index, size in
                Button(size.title) { designer.resizeWidget(size) }.keyboardShortcut(KeyEquivalent(Character("\(index + 1)")))
            }
            Divider()
            Button("Duplicate Block") { designer.selected.map(designer.duplicate) }.keyboardShortcut("d").disabled(designer.selected == nil)
            Button("Remove Block") { designer.selected.map(designer.remove) }.disabled(designer.selected == nil)
            Divider()
            Button("Refresh Data") { Task { await designer.refresh() } }.keyboardShortcut("r").disabled(!designer.signedIn || designer.loading)
        }
    }
}
