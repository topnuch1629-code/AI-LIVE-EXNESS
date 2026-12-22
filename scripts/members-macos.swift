// A named, background-only macOS app attributes Drive permission to this exporter.
// No credential or email data passes through the launcher.
import Foundation
import AppKit

let root = FileManager.default.homeDirectoryForCurrentUser
    .appendingPathComponent("Library/Application Support/AI Arena Trades Members")
let status = root.appendingPathComponent("last-run.local")
func finish(_ state: String) -> Never {
    let stamp = ISO8601DateFormatter().string(from: Date())
    try? "\(stamp) \(state)\n".write(to: status, atomically: true, encoding: .utf8)
    exit(state == "ok" ? 0 : 1)
}
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
do {
    let config = try Data(contentsOf: root.appendingPathComponent("settings.local"))
    let args = try JSONDecoder().decode([String].self, from: config)
    guard args.count == 4 else { finish("settings") }
    // Verify the exact configured folder via the app before running the export.
    let dir = URL(fileURLWithPath: args[3], isDirectory: true)
    _ = try FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil, options: .skipsHiddenFiles)
    let job = Process()
    job.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
    job.arguments = [root.appendingPathComponent("sync_members.py").path] + args
    job.currentDirectoryURL = root
    job.environment = ProcessInfo.processInfo.environment.merging(["PATH": "/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"]) { _, new in new }
    job.standardOutput = FileHandle.nullDevice
    let errors = Pipe()
    job.standardError = errors
    try job.run()
    job.waitUntilExit()
    let message = String(decoding: errors.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
    if job.terminationStatus == 0 { finish("ok") }
    for name in ["ValueError","PermissionError","CalledProcessError","TimeoutExpired","RuntimeError","FileNotFoundError"] {
        if message.contains(name) { finish(name) }
    }
    finish("export")
} catch {
    finish("access")
}
