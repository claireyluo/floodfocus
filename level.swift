// All of the session logic. Pure: no windows, clocks or event reads, so test.swift can drive it.
import Foundation

struct Settings: Equatable {
    static let idleSteps = [5, 30, 60, 120, 180, 300, 600]   // seconds
    private(set) var minutes = 30
    private(set) var idleLimit = 30

    // Messages from the popup come through these. Anything that isn't a number is ignored.
    mutating func set(minutes value: Any?) {
        guard let n = (value as? NSNumber)?.doubleValue, n.isFinite else { return }
        minutes = Int(min(180, max(1, n)))
    }
    mutating func set(idleLimit value: Any?) {
        guard let n = (value as? NSNumber)?.doubleValue, n.isFinite else { return }
        idleLimit = Settings.idleSteps.min { abs(Double($0) - n) < abs(Double($1) - n) }!
    }
}

enum Phase: String { case ready, running, paused, done }
enum Action: String { case start, pause, resume, end }
enum Input { case typing, trackpad }   // trackpad covers the mouse too

let burst = 0.5            // seconds of pumping bought by one input
let frontDrain = 5.0       // seconds of typing that empties a full front
let trackpadSlowdown = 3.0
let selfDrain = 4.0        // seconds for full water to run out by itself

struct Session: Equatable {
    private(set) var phase = Phase.ready
    private(set) var settings = Settings()     // as they were when this session started
    private(set) var elapsed = 0.0
    private(set) var idle = 0.0                // seconds since the last work: key, scroll, click or drag
    private(set) var progress = 0.0            // the popup's water: how much of the session has gone, then drains
    private(set) var front = 0.0               // over the app windows: rises while idle
    private var typingPump = 0.0               // seconds of pumping left from the last key
    private var trackpadPump = 0.0             // kept apart so the mouse can't extend the fast rate

    var duration: Double { Double(settings.minutes) * 60 }
    var riseTime: Double { min(120, 2 * Double(settings.idleLimit)) }
    var timeLeft: String { let s = Int((duration - elapsed).rounded(.up)); return String(format: "%d:%02d", s / 60, s % 60) }
    private var goal: Double { phase == .running || phase == .paused ? elapsed / duration : 0 }
    var settled: Bool { phase != .running && front == 0 && progress == goal }   // nothing moves until the next action

    mutating func perform(_ action: Action, next: Settings) {
        switch (action, phase) {
        case (.start, .ready), (.start, .done):
            settings = next
            elapsed = 0
            run()
        case (.resume, .paused): run()
        case (.pause, .running): phase = .paused
        case (.end, .running), (.end, .paused), (.end, .done): phase = .ready
        default: break
        }
    }
    private mutating func run() {
        phase = .running
        idle = 0
        typingPump = front > 0 ? front * frontDrain + burst : 0   // finish pumping out whatever was still draining
        trackpadPump = 0
    }

    // `sinceWork` is the system's own idle time. Ours also restarts with the session and grows only by dt, so sleep doesn't count.
    mutating func tick(dt: Double, sinceWork: Double, input: Input?) {
        if phase == .running {
            elapsed = min(duration, elapsed + dt)
            if elapsed == duration { phase = .done }
        }
        progress = max(goal, progress - dt / selfDrain)
        guard phase == .running else {
            front = max(0, front - dt / selfDrain)
            return
        }
        idle = min(sinceWork, idle + dt)
        switch input {
        case .typing: typingPump = max(typingPump, burst)
        case .trackpad: trackpadPump = burst
        case nil: break
        }
        if typingPump > 0 || trackpadPump > 0 {
            let fast = min(dt, typingPump)
            let work = fast + max(0, min(dt, trackpadPump) - fast) / trackpadSlowdown   // in seconds of typing
            front = max(0, front - work / frontDrain)
            typingPump = max(0, typingPump - dt)
            trackpadPump = max(0, trackpadPump - dt)
        } else if idle >= Double(settings.idleLimit) {
            front = min(1, front + dt / riseTime)
        }
    }
}
