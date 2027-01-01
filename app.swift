import AppKit
import WebKit

// Clear, borderless, on every desktop. It can't take the keyboard, so typing always stays in the user's own app.
func clearWindow(_ frame: NSRect, level: NSWindow.Level, _ web: WKWebView) -> NSPanel {
    let window = NSPanel(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
    window.isOpaque = false
    window.backgroundColor = .clear
    window.hasShadow = false
    window.hidesOnDeactivate = false
    window.isReleasedWhenClosed = false
    window.level = level
    window.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenAuxiliary]
    web.setValue(false, forKey: "drawsBackground")
    window.contentView = web
    window.setFrame(frame, display: false)
    return window
}

// The water over the whole screen. Clicks go through it, and it is only shown while it has water.
final class Overlay {
    let web = WKWebView()
    let window: NSPanel
    var sent = ""
    private var lastWet = Date.distantPast

    init(pages: URL, frame: NSRect) {
        window = clearWindow(frame, level: .statusBar, web)
        window.ignoresMouseEvents = true
        web.loadFileURL(pages.appendingPathComponent("desktop.html"), allowingReadAccessTo: pages)
    }
    func update(_ water: Double, present: (NSWindow) -> Void) {
        if water > 0 {
            lastWet = Date()
            if !window.isVisible { present(window) }
        } else if window.isVisible && Date().timeIntervalSince(lastWet) > 0.5 {   // let the page draw its last frames
            window.orderOut(nil)
        }
        let message = String(format: "setWater(%.4f)", water)   // finer steps than this are under a tenth of a pixel
        if !web.isLoading && message != sent {
            sent = message
            web.evaluateJavaScript(message)
        }
    }
}

// The popup's three sizes, in the order a click goes through them.
enum PopupSize {
    case normal, small, mini
    var points: NSSize {
        switch self {
        case .normal: NSSize(width: 320, height: 440)
        case .small: NSSize(width: 160, height: 220)
        case .mini: NSSize(width: 176, height: 60)
        }
    }
    var next: PopupSize {
        switch self {
        case .normal: .small
        case .small: .mini
        case .mini: .normal
        }
    }
    // Where no state has a button, or one within 6 points, best first. From the top left, like the page.
    var clear: [NSRect] {
        switch self {
        case .normal: [NSRect(x: 16, y: 236, width: 288, height: 98), NSRect(x: 80, y: 152, width: 160, height: 182),
                       NSRect(x: 80, y: 16, width: 160, height: 90), NSRect(x: 16, y: 16, width: 288, height: 24)]
        case .small: [NSRect(x: 8, y: 118, width: 144, height: 36), NSRect(x: 42, y: 8, width: 76, height: 146),
                      NSRect(x: 8, y: 8, width: 144, height: 12)]
        case .mini: [NSRect(x: 12, y: 8, width: 152, height: 44)]
        }
    }
    // The spot in there that goes under the pointer.
    var spot: NSPoint {
        switch self {
        case .normal: NSPoint(x: 160, y: 260)
        case .small: NSPoint(x: 80, y: 128)
        case .mini: NSPoint(x: 88, y: 30)
        }
    }
    // The top right corner that puts an empty part under the pointer, the whole popup on screen if that can be.
    func corner(under pointer: NSPoint, on area: NSRect) -> NSPoint {
        let reach = NSRect(x: points.width - (area.maxX - pointer.x), y: points.height - (pointer.y - area.minY),
                           width: area.width - points.width, height: area.height - points.height)
        let room = clear.lazy.map { $0.intersection(reach) }.first { !$0.isEmpty } ?? clear[0]
        let x = min(max(spot.x, room.minX), room.maxX), y = min(max(spot.y, room.minY), room.maxY)
        return NSPoint(x: pointer.x - x + points.width, y: pointer.y + y)
    }
}

final class PopupView: WKWebView {
    var lastDown: NSEvent?
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func mouseDown(with event: NSEvent) {
        lastDown = event
        super.mouseDown(with: event)
    }
    override func mouseMoved(with event: NSEvent) { super.mouseMoved(with: event); hover(event) }
    override func mouseExited(with event: NSEvent) { super.mouseExited(with: event); evaluateJavaScript("hover(-1,-1)") }
    private func hover(_ event: NSEvent) {
        let at = convert(event.locationInWindow, from: nil)
        evaluateJavaScript("hover(\(at.x),\(at.y))")
    }
}

final class FloodApp: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    // Only the time since the last input of each kind. No key contents, no event taps, no permission.
    static let kinds: [(type: CGEventType, input: Input, isWork: Bool)] = [
        (.keyDown, .typing, true),
        (.scrollWheel, .trackpad, true),
        (.leftMouseDown, .trackpad, true),
        (.rightMouseDown, .trackpad, true),
        (.leftMouseDragged, .trackpad, true),
        (.mouseMoved, .trackpad, false),
    ]

    var session = Session()
    var settings = Settings()
    var front: Overlay?            // exists from the start of a session until it is over and dry
    let popup: NSPanel
    let popupWeb: PopupView
    var popupShown = false
    var size = PopupSize.normal
    var placed = false
    var visits: [PopupSize: (corner: NSPoint, click: NSPoint)] = [:]   // where each size was, and where in it the click landed
    var popupSent = ""
    var present: (NSWindow) -> Void = { $0.orderFrontRegardless() }   // the only way anything gets on screen
    var mouse: () -> NSPoint = { NSEvent.mouseLocation }
    var bar: NSStatusItem?
    let pages: URL
    var ticker: Timer?
    var last = 0.0
    // Keep App Nap from stalling an app that is never frontmost.
    let activity = ProcessInfo.processInfo.beginActivity(options: .userInitiatedAllowingIdleSystemSleep, reason: "study timer")

    init(pages: URL) {
        self.pages = pages
        popupWeb = PopupView()
        popup = clearWindow(NSRect(origin: .zero, size: PopupSize.normal.points), level: .init(rawValue: NSWindow.Level.statusBar.rawValue + 1), popupWeb)
        super.init()
        popupWeb.navigationDelegate = self
        popupWeb.addTrackingArea(NSTrackingArea(rect: .zero, options: [.activeAlways, .inVisibleRect, .mouseMoved, .mouseEnteredAndExited], owner: popupWeb))
        popupWeb.configuration.userContentController.add(self, name: "flood")
        popupWeb.loadFileURL(pages.appendingPathComponent("popup.html"), allowingReadAccessTo: pages)
        NotificationCenter.default.addObserver(self, selector: #selector(screenChanged), name: NSApplication.didChangeScreenParametersNotification, object: nil)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        let duck = NSImage(contentsOf: pages.appendingPathComponent("duck.png"))
        duck?.size = NSSize(width: 22, height: 19)
        item.button?.image = duck
        item.button?.imagePosition = .imageLeading
        item.button?.font = .monospacedDigitSystemFont(ofSize: 13, weight: .medium)
        item.button?.setAccessibilityLabel("flood focus")
        item.button?.target = self
        item.button?.action = #selector(togglePopup)
        bar = item
        DispatchQueue.main.async { self.showPopup() }   // once the menu bar has made room for the duck
    }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        showPopup()
        return false
    }

    // MARK: popup

    func showPopup() {
        if let area = NSScreen.screens.first?.visibleFrame, !placed {
            // under the menu bar item, or in the corner if the item is hidden
            let item = bar?.button?.window?.frame ?? .zero
            let middle = area.minX < item.minX && item.maxX <= area.maxX ? item.midX : area.maxX
            popup.setFrameOrigin(NSPoint(x: min(middle + popup.frame.width / 2, area.maxX - 8) - popup.frame.width, y: area.maxY - 6 - popup.frame.height))
        }
        place(size)
        present(popup)
        popupShown = true
        refresh()
    }
    // A click gives the pointer. The next size goes back to where it was if the pointer is on an empty part of it
    // there, and otherwise moves one under the pointer. Always all on one screen.
    func place(_ new: PopupSize, under pointer: NSPoint? = nil) {
        var corner = NSPoint(x: popup.frame.maxX, y: popup.frame.maxY)
        let points = new.points
        if let pointer, let area = NSScreen.screens.first(where: { $0.frame.contains(pointer) })?.visibleFrame ?? NSScreen.screens.first?.visibleFrame {
            func inside(_ c: NSPoint, _ width: Double) -> NSPoint { NSPoint(x: pointer.x - c.x + width, y: c.y - pointer.y) }
            visits[size] = (corner, inside(corner, size.points.width))
            if let old = visits[new], case let at = inside(old.corner, points.width),
               new.clear.contains(where: { $0.contains(at) }) || hypot(at.x - old.click.x, at.y - old.click.y) <= 3 {
                corner = old.corner
            } else {
                corner = new.corner(under: pointer, on: area)
            }
        }
        size = new
        var frame = NSRect(x: corner.x - points.width, y: corner.y - points.height, width: points.width, height: points.height)
        let screen = NSScreen.screens.first { $0.frame.contains(NSPoint(x: frame.midX, y: frame.midY)) } ?? NSScreen.screens.first
        if let area = screen?.visibleFrame {
            frame.origin.x = min(max(frame.minX, area.minX), area.maxX - points.width)
            frame.origin.y = max(min(frame.minY, area.maxY - points.height), area.minY)
        }
        popup.setFrame(frame, display: true)
        placed = true
    }
    func hidePopup() {
        popup.orderOut(nil)
        popupShown = false
        popupSent = ""
        popupWeb.evaluateJavaScript("sleepWater()")
    }
    @objc func togglePopup() { popupShown ? hidePopup() : showPopup() }

    // Everything the popup can say: {action: a name} or {minutes: n} or {idleLimit: n}. size comes with at: [x, y], the click in the page.
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any] else { return }
        if let minutes = body["minutes"] {
            settings.set(minutes: minutes)   // no setting is saved, so the next launch is back at the defaults
        }
        if let limit = body["idleLimit"] {
            settings.set(idleLimit: limit)
        }
        let name = body["action"] as? String ?? ""
        switch name {
        case "loaded": popupSent = ""
        case "drag": if let down = popupWeb.lastDown { popup.performDrag(with: down) }
        case "size":
            let bounds = NSRect(origin: .zero, size: popup.frame.size)
            if session.phase != .ready, let at = body["at"] as? [Double], at.count == 2, bounds.contains(NSPoint(x: at[0], y: at[1])) {
                place(size.next, under: NSPoint(x: popup.frame.minX + at[0], y: popup.frame.maxY - at[1]))
            }
        case "hide": hidePopup()
        case "quit": NSApp.terminate(nil)
        default:
            if let action = Action(rawValue: name) {
                session.perform(action, next: settings)
                if session.phase == .running && front == nil {
                    front = Overlay(pages: pages, frame: NSScreen.screens.first?.frame ?? .zero)
                    front!.web.navigationDelegate = self
                }
                startTicking()
                if session.phase == .ready && size != .normal {   // the settings only come at full size
                    let pointer = mouse()   // under it, so a second click on "end" doesn't land on a setting
                    place(.normal, under: popup.frame.contains(pointer) ? pointer : nil)
                }
            }
        }
        refresh()
    }
    func webViewWebContentProcessDidTerminate(_ web: WKWebView) {
        if web === front?.web { front!.sent = "" }
        web.reload()
    }

    // MARK: the clock. It only runs while something can change.

    func startTicking() {
        guard ticker == nil else { return }
        last = ProcessInfo.processInfo.systemUptime
        let timer = Timer(timeInterval: 0.1, repeats: true) { [unowned self] _ in tick() }
        RunLoop.main.add(timer, forMode: .common)
        ticker = timer
    }
    func tick() {
        let now = ProcessInfo.processInfo.systemUptime
        let dt = min(now - last, 0.5)
        last = now
        var sinceWork = Double.infinity
        var input: Input?
        for k in FloodApp.kinds {
            let age = CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: k.type)
            if k.isWork { sinceWork = min(sinceWork, age) }
            if age < dt + 0.05 && input != .typing { input = k.input }
        }
        let was = session.phase
        session.tick(dt: dt, sinceWork: sinceWork, input: input)
        if was == .running && session.phase == .done { showPopup() }
        refresh()
        if session.settled && front?.window.isVisible != true {
            ticker?.invalidate()
            ticker = nil
            if session.phase != .paused { front = nil }
        } else if session.phase == .running && session.front == 0 {
            ticker?.fireDate = Date(timeIntervalSinceNow: 0.25)   // dry, so there is nothing to drain and no hurry
        }
    }

    // MARK: showing the state

    func refresh() {
        front?.update(session.front, present: present)

        let title = session.phase == .running || session.phase == .paused ? " " + session.timeLeft : ""
        if let button = bar?.button, button.title != title { button.title = title }

        guard popupShown else { return }
        let shown = session.phase == .ready ? settings : session.settings
        let state: [String: Any] = [
            "phase": session.phase.rawValue, "left": session.timeLeft, "progress": (session.progress * 1000).rounded() / 1000,
            "minutes": shown.minutes, "idleLimit": shown.idleLimit, "idleSteps": Settings.idleSteps,
        ]
        let json = String(decoding: try! JSONSerialization.data(withJSONObject: state, options: .sortedKeys), as: UTF8.self)
        if !popupWeb.isLoading && json != popupSent {
            popupSent = json
            popupWeb.evaluateJavaScript("show(\(json))")
        }
    }
    @objc func screenChanged() {
        guard let screen = NSScreen.screens.first else { return }
        front?.window.setFrame(screen.frame, display: true)
        popupShown ? showPopup() : refresh()
    }
}
