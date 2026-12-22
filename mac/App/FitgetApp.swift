import FitgetKit
import SwiftUI

@main
struct FitgetApp: App {
    @State private var designer = Designer()

    var body: some Scene {
        WindowGroup("fitget") {
            DesignerView()
                .environment(designer)
                .frame(minWidth: 980, minHeight: 620)
        }
        .windowToolbarStyle(.unified)
        .commands {
            CommandGroup(replacing: .undoRedo) {
                Button("Undo") { designer.undo() }.keyboardShortcut("z").disabled(!designer.canUndo)
                Button("Redo") { designer.redo() }.keyboardShortcut("z", modifiers: [.command, .shift]).disabled(!designer.canRedo)
            }
            CommandGroup(replacing: .saveItem) {
                Button("Save") { designer.save() }.keyboardShortcut("s")
            }
        }
    }
}
