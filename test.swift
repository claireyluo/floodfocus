import Foundation

var failed = false
func check(_ ok: Bool, _ name: String) { print(ok ? "PASS" : "FAIL", name); if !ok { failed = true } }
func near(_ a: Double, _ b: Double) -> Bool { abs(a - b) < 0.002 }

// A person at a laptop. `input` says what arrives at tick i. `work: false` is plain mouse movement, which never resets the idle clock.
struct Desk {
    var s = Session(), sinceWork = 1000.0
    var settings = Settings()
    init(minutes: Int = 30, idle: Int = 180) {
        settings.set(minutes: minutes); settings.set(idleLimit: idle)
        tap(.start)
    }
    mutating func tap(_ a: Action) { s.perform(a, next: settings) }
    mutating func wait(_ seconds: Double, work: Bool = true, input: (Int) -> Input? = { _ in nil }) {
        for i in 0..<Int((seconds / 0.1).rounded()) {
            let a = input(i)
            sinceWork = a != nil && work ? 0 : sinceWork + 0.1
            s.tick(dt: 0.1, sinceWork: sinceWork, input: a)
        }
    }
}
let keys: (Int) -> Input? = { $0 % 3 == 0 ? .typing : nil }
let pad: (Int) -> Input? = { $0 % 3 == 0 ? .trackpad : nil }
let once: (Int) -> Input? = { $0 == 0 ? .trackpad : nil }

@main struct Test {
    static func main() {
        // the timer
        var d = Desk(), ok = true, falls = false, before = 0.0
        for minute in 1...29 {
            for second in 0..<60 {
                d.wait(1, input: minute % 2 == 0 ? keys : { _ in second % 50 == 0 ? .trackpad : nil })
                falls = falls || d.s.progress < before; before = d.s.progress
            }
            ok = ok && near(d.s.progress, Double(minute) / 30)
        }
        check(ok, "progress is t/30 at every minute of a 30 min session")
        check(!falls, "typing and scrolling never lower the progress")
        check(["1:00", "1:01"].contains(d.s.timeLeft), "one minute left reads about 1:00, got \(d.s.timeLeft)")
        var long = Desk(minutes: 180); check(long.s.timeLeft == "180:00", "180 min reads 180:00")
        long.wait(0.9); check(long.s.timeLeft == "180:00", "and a whole second passes before it changes")

        // idling
        d = Desk(); d.wait(179)
        check(d.s.front == 0, "front dry until the idle limit, even if nothing was touched before the start")
        check(near(d.s.progress, 179.0 / 1800), "idle time still counts towards the timer")
        d.wait(61); check(d.s.front > 0.45 && d.s.front < 0.55, "front half way after another minute")
        d.wait(61); check(d.s.front == 1, "front full 2 min after the limit")
        var film = Desk(minutes: 1, idle: 5); film.wait(4.8); let dry = film.s.front == 0; film.wait(10.4)
        check(dry && film.s.front == 1, "5 s limit: dry for 5 s, full 10 s later")

        var t = d; t.wait(4.5, input: keys); let left = t.s.front; t.wait(0.7, input: keys)
        check(left > 0 && t.s.front == 0, "typing clears a full front in about 5 s")
        t = d; t.wait(14.4, input: pad); let left2 = t.s.front; t.wait(0.9, input: pad)
        check(left2 > 0 && t.s.front == 0, "trackpad clears it in about 15 s")
        t = d; t.wait(0.1, input: keys); t.wait(4.9, work: false) { _ in .trackpad }
        check(t.s.front > 0.55 && t.s.front < 0.65, "mouse movement after a key does not keep the fast rate")

        d = Desk(); var peak = 0.0
        for _ in 0..<14 { d.wait(120, input: once); peak = max(peak, d.s.front) }
        check(peak == 0, "a reader who scrolls every 2 min stays dry")
        d = Desk()
        for _ in 0..<4 { d.wait(120, work: false, input: once) }
        check(d.s.front == 1, "mouse nudges don't stop the flood")
        t = d; t.wait(1, work: false, input: once)
        check(t.s.front > 0.9 && t.s.front < 1, "one nudge drains only a sip")

        // pause
        var p = d; p.tap(.pause); let held = p.s.progress
        p.wait(5); check(p.s.progress == held && p.s.front == 0 && p.s.settled, "pause holds the progress and drains the front by itself")
        p.wait(1000); check(p.s.progress == held && p.s.front == 0, "a long pause changes nothing")
        p.tap(.resume); p.wait(179); check(p.s.front == 0 && p.s.progress > held, "resume starts a fresh idle clock and carries on")
        p = d; p.tap(.pause); p.wait(1); p.tap(.resume); let some = p.s.front; p.wait(5)
        check(some > 0 && p.s.front == 0, "a quick pause and resume still finishes draining")

        // the end
        d = Desk(minutes: 2, idle: 5); d.wait(119.8); let full = d.s
        d.wait(0.4); check(full.progress > 0.99 && full.front == 1 && d.s.phase == .done, "done when the time is up")
        d.wait(4); check(d.s.progress == 0 && d.s.front == 0 && d.s.settled, "the popup and the front water drain by themselves within 4 s")
        d.wait(3000); check(d.s.progress == 0 && d.s.front == 0 && d.s.phase == .done, "and nothing floods again")
        d.settings.set(minutes: 10); d.tap(.start); d.wait(60)
        check(d.s.phase == .running && near(d.s.progress, 0.1), "start again, with the new settings")
        d.settings.set(minutes: 90); d.wait(60); check(near(d.s.progress, 0.2), "changing settings leaves a running session alone")
        d.tap(.end); check(d.s.phase == .ready && d.s.progress > 0.1, "ending early goes back to ready")
        d.wait(5); check(d.s.progress == 0 && d.s.front == 0 && d.s.settled, "and drains")
        d.tap(.pause); d.tap(.resume); d.tap(.end); check(d.s.phase == .ready, "buttons that don't fit the moment do nothing")

        // settings
        var s = Settings(); check(s.minutes == 30 && s.idleLimit == 30, "defaults are 30 min and 30 s")
        s.set(minutes: 0); let low = s.minutes; s.set(minutes: 1e300); check(low == 1 && s.minutes == 180, "minutes clamp to 1...180")
        s.set(idleLimit: -4); let quick = s.idleLimit; s.set(idleLimit: 170); check(quick == 5 && s.idleLimit == 180, "idle limit snaps to a step")
        let same = s
        let bad: [Any?] = [nil, "45", Double.nan, Double.infinity, [1], ["a": 1]]
        for b in bad { s.set(minutes: b); s.set(idleLimit: b) }
        check(s == same, "anything that isn't a number is ignored")
        exit(failed ? 1 : 0)
    }
}
