import AppKit

let app = NSApplication.shared
let flood = FloodApp(pages: Bundle.main.resourceURL!)
app.delegate = flood
app.setActivationPolicy(.accessory)
app.run()
