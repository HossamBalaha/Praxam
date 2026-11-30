// Task.swift — runs through `swift` (the runtime registry's Swift entry).
// Convention: camelCase variables, PascalCase types.

import Foundation

/// One task on the board.
struct Task {
    /// The task title.
    let title: String
    /// True once the task is finished.
    var done: Bool
}

/// Render one task row.
func RenderTask(_ task: Task) -> String {
    // The checkbox marker.
    let marker = task.done ? "x" : " "
    return "[\(marker)] \(task.title)"
}

// The demo entry point.
var tasks = [
    Task(title: "Add .diff support", done: true),
    Task(title: "Audit every language", done: true),
    Task(title: "Ship v0.2.0", done: false),
]
for task in tasks {
    print(RenderTask(task))
}
