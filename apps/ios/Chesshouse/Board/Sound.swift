// The ONE place sound is made (the twin of apps/web/lib/sound.ts). Wooden piece sounds are
// synthesised, so there are no audio files and nothing to license: a short band-passed noise
// burst with a very fast decay for a move (a capture is lower and fuller), and a falling sine
// for a wrong move. The three sounds are rendered once, with the web's exact filter and
// envelope numbers, then played through AVAudioEngine.
//
// The session is `.ambient`: it mixes with other audio and the silent switch mutes it. The
// setting is @AppStorage("sound"), on by default.
import AVFoundation

enum SoundKind: Sendable, CaseIterable {
    case move, capture, wrong
}

@MainActor
enum Sound {
    static func play(_ kind: SoundKind) {
        guard UserDefaults.standard.object(forKey: "sound") as? Bool ?? true else { return }
        SoundEngine.shared.play(kind)
    }
}

@MainActor
private final class SoundEngine {
    static let shared = SoundEngine()

    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let format = AVAudioFormat(standardFormatWithSampleRate: 44_100, channels: 1)!
    private var buffers: [SoundKind: AVAudioPCMBuffer] = [:]
    private var ready = false

    private func setUp() {
        ready = true
        try? AVAudioSession.sharedInstance().setCategory(.ambient)
        for kind in SoundKind.allCases { buffers[kind] = Self.render(kind, format: format) }
        engine.attach(player)
        engine.connect(player, to: engine.mainMixerNode, format: format)
        engine.prepare()
    }

    func play(_ kind: SoundKind) {
        if !ready { setUp() }
        guard let buffer = buffers[kind] else { return }
        // A route change or an interruption stops the engine; start it again on demand.
        if !engine.isRunning {
            try? AVAudioSession.sharedInstance().setActive(true)
            guard (try? engine.start()) != nil else { return }
        }
        // A new sound cuts the previous one short, like quick moves on a real board.
        player.scheduleBuffer(buffer, at: nil, options: .interrupts)
        player.play()
    }

    // MARK: - Synthesis (lib/sound.ts's numbers)

    private static func render(_ kind: SoundKind, format: AVAudioFormat) -> AVAudioPCMBuffer? {
        let rate = format.sampleRate
        let duration: Double
        switch kind {
        case .move: duration = 0.055 + 0.02
        case .capture: duration = 0.085 + 0.02
        case .wrong: duration = 0.18
        }
        let frames = AVAudioFrameCount(rate * duration)
        guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames),
            let out = buffer.floatChannelData?[0]
        else { return nil }
        buffer.frameLength = frames

        if kind == .wrong {
            // A soft, low thud: a sine falling 190 -> 90 Hz over 120ms, gain up to 0.22 in 8ms
            // and back down by 160ms (exponential ramps, as WebAudio's).
            var phase = 0.0
            for i in 0..<Int(frames) {
                let t = Double(i) / rate
                let f = t < 0.12 ? 190 * pow(90.0 / 190.0, t / 0.12) : 90
                phase += 2 * .pi * f / rate
                out[i] = Float(sin(phase) * envelope(t, peak: 0.22, attack: 0.008, end: 0.16))
            }
            return buffer
        }

        // Wood on wood: white noise through a band-pass (WebAudio's biquad "bandpass", the
        // RBJ constant-0dB form), then a 3ms attack and a very fast exponential decay.
        let capture = kind == .capture
        let centre = capture ? 1250.0 : 1900.0
        let q = capture ? 1.6 : 2.4
        let peak = capture ? 0.55 : 0.4
        let decay = capture ? 0.085 : 0.055
        let w0 = 2 * .pi * centre / rate
        let alpha = sin(w0) / (2 * q)
        let a0 = 1 + alpha
        let b0 = alpha / a0
        let b2 = -alpha / a0
        let a1 = -2 * cos(w0) / a0
        let a2 = (1 - alpha) / a0
        var x1 = 0.0
        var x2 = 0.0
        var y1 = 0.0
        var y2 = 0.0
        for i in 0..<Int(frames) {
            let x = Double.random(in: -1...1)
            let y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2
            x2 = x1
            x1 = x
            y2 = y1
            y1 = y
            let t = Double(i) / rate
            out[i] = Float(y * envelope(t, peak: peak, attack: 0.003, end: decay))
        }
        return buffer
    }

    // WebAudio's setValueAtTime(0.0001) then exponentialRampToValueAtTime(peak, attack) then
    // exponentialRampToValueAtTime(0.0001, end).
    private static func envelope(_ t: Double, peak: Double, attack: Double, end: Double) -> Double {
        let floor = 0.0001
        if t < attack { return floor * pow(peak / floor, t / attack) }
        if t < end { return peak * pow(floor / peak, (t - attack) / (end - attack)) }
        return 0
    }
}
