// Small pieces the screens share: status wording (the web's lib/status.ts), an opening's key
// position (lib/summaries.ts), the star button and the warm list styling.
import SwiftUI
import UIKit

// MARK: - Wording

enum StatusText {
    // The web's statusLabel. It writes "Learning · back in 10 min"; the middle dot is the kind of
    // meta string the copy rules rule out, so the app uses a comma.
    static func label(_ s: LineStatus, now: Date) -> String {
        switch s {
        case .new: "New"
        case .due: "Due now"
        case .scheduled(let due, let state):
            "\(state == .learning ? "Learning, back" : "Review") \(inTime(due, now: now))"
        }
    }

    static func inTime(_ when: Date, now: Date) -> String {
        let mins = Int((when.timeIntervalSince(now) / 60).rounded())
        if mins < 60 { return "in \(max(1, mins)) min" }
        let hours = Int((Double(mins) / 60).rounded())
        if hours < 24 { return "in \(hours) h" }
        let days = Int((Double(hours) / 24).rounded())
        if days < 45 { return "in \(days) day\(days == 1 ? "" : "s")" }
        return "in \(Int((Double(days) / 30).rounded())) months"
    }

    // "3 lines, 2 sidelines, beginner"; the sideline count only when there are some.
    static func lineCount(_ o: Opening) -> String {
        let sides = o.lines.filter { $0.kind == .sideline }.count
        let mains = o.lines.count - sides
        return [
            mains == 1 ? "1 line" : "\(mains) lines",
            sides == 0 ? nil : sides == 1 ? "1 sideline" : "\(sides) sidelines",
            o.level.rawValue,
        ].compactMap { $0 }.joined(separator: ", ")
    }

    static func plural(_ n: Int, _ one: String, _ many: String) -> String {
        "\(n) \(n == 1 ? one : many)"
    }
}

// Lines drilled at least once and lines due, for an opening (the web's openingProgress).
struct OpeningProgress {
    let drilled: Int
    let due: Int
    let total: Int

    @MainActor init(_ o: Opening, _ store: ProgressStore) {
        var drilled = 0
        var due = 0
        for l in o.lines {
            switch store.status(lineKey(o.slug, l.id)) {
            case .new: break
            case .due:
                drilled += 1
                due += 1
            case .scheduled: drilled += 1
            }
        }
        self.drilled = drilled
        self.due = due
        total = o.lines.count
    }

    var label: String {
        drilled == 0 ? "Not started" : due > 0 ? "\(due) due" : "\(drilled) of \(total) drilled"
    }
}

// MARK: - Key position

// The position that defines the opening (after 3.♗c4 for the Italian): the first main line up
// to its family ply, with the defining move as an arrow.
struct KeyPosition {
    let fen: String
    let sans: [String]
    let arrow: Arrow?

    init(_ o: Opening) {
        let first = o.lines.first { $0.kind != .sideline } ?? o.lines.first
        let steps = Array((first?.steps ?? []).prefix(max(1, first?.familyPly ?? 1)))
        sans = steps.map(\.san)
        if let last = steps.last {
            fen = last.fenAfter
            arrow = Arrow(uci: last.uci, color: .G)
        } else {
            // The content build never emits an opening without moves; an empty board if it did.
            fen = "8/8/8/8/8/8/8/8 w - - 0 1"
            arrow = nil
        }
    }
}

extension Arrow {
    // The from and to squares of a UCI move as an arrow (the web's uciSquares).
    init(uci: String, color: ArrowColor) {
        self.init(
            from: String(uci.prefix(2)), to: String(uci.dropFirst(2).prefix(2)), color: color)
    }
}

extension Opening {
    // "An opening for White", "An answer to 1.e4", "An answer to 1.d4".
    var role: String {
        side == .white
            ? "An opening for White" : against == .e4 ? "An answer to 1.e4" : "An answer to 1.d4"
    }
}

// MARK: - Star

struct StarButton: View {
    let opening: Opening
    private let store = ProgressStore.shared

    var body: some View {
        let on = store.inRepertoire(opening.slug)
        Button {
            store.toggleRepertoire(opening.slug)
            Haptics.play(.move)
        } label: {
            Image(systemName: on ? "star.fill" : "star")
                .font(.system(size: 19, weight: .regular))
                .foregroundStyle(on ? Color.ch(.primary) : Color.ch(.faintForeground))
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
                .contentTransition(.symbolEffect(.replace))
        }
        .buttonStyle(.borderless)
        // The web's star: "<name> in my repertoire", announced as on or off.
        .accessibilityLabel("\(opening.name) in my repertoire")
        .accessibilityValue(on ? "On" : "Off")
        .accessibilityHint(on ? "Remove from my repertoire" : "Add to my repertoire")
        .accessibilityIdentifier("star-\(opening.slug)")
        .sensoryFeedback(.selection, trigger: on)
    }
}

// MARK: - Look

extension View {
    // Inset grouped lists on the site's warm surfaces instead of the system greys.
    func warmList() -> some View {
        listStyle(.insetGrouped)
            .scrollContentBackground(.hidden)
            .background(Color.ch(.background))
    }

    func warmRow() -> some View { listRowBackground(Color.ch(.card)) }

    // A list section heading in Newsreader, sentence case (no all-caps section headers).
    func sectionTitle() -> some View {
        font(.display(24, relativeTo: .title2, weight: .medium))
            .foregroundStyle(Color.ch(.foreground))
            .textCase(nil)
    }
}

// A section header: a Newsreader title with an optional quiet line under it.
struct SectionHeading: View {
    let title: String
    var subtitle: String? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).sectionTitle()
            if let subtitle {
                Text(subtitle).font(.ui(14, relativeTo: .footnote))
                    .foregroundStyle(Color.ch(.mutedForeground))
            }
        }
        .textCase(nil)
        .padding(.top, 10)
        .padding(.bottom, 4)
        .listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 0, trailing: 4))
        .accessibilityAddTraits(.isHeader)
    }
}

// Full-width brass action (the site's default Button) and its quieter sibling, both ≥44pt.
struct PrimaryActionStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.ui(16, relativeTo: .body, weight: .semibold))
            .foregroundStyle(Color.ch(.primaryForeground))
            .padding(.horizontal, 18)
            .frame(minHeight: 46)
            .background(Color.ch(.primary), in: Capsule())
            .opacity(isEnabled ? (configuration.isPressed ? 0.85 : 1) : 0.5)
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.97 : 1)
    }
}

struct SecondaryActionStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.ui(16, relativeTo: .body, weight: .medium))
            .foregroundStyle(Color.ch(.foreground))
            .padding(.horizontal, 18)
            .frame(minHeight: 46)
            .background(
                configuration.isPressed ? Color.ch(.secondary) : Color.ch(.muted), in: Capsule()
            )
            .opacity(isEnabled ? 1 : 0.5)
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.97 : 1)
    }
}

extension ButtonStyle where Self == PrimaryActionStyle {
    static var primaryAction: PrimaryActionStyle { PrimaryActionStyle() }
}
extension ButtonStyle where Self == SecondaryActionStyle {
    static var secondaryAction: SecondaryActionStyle { SecondaryActionStyle() }
}

// "Plans from here": the brass rule and the plans, at the end of Learn and in drill results.
struct PlansBlock: View {
    let plans: String

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            Rectangle().fill(Color.ch(.primary)).frame(width: 2)
            VStack(alignment: .leading, spacing: 6) {
                Text("Plans from here").font(.display(24, relativeTo: .title2, weight: .medium))
                    .accessibilityAddTraits(.isHeader)
                Text(plans).prose(18).foregroundStyle(Color.ch(.foreground).opacity(0.9))
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }
}

// A row of actions that wraps to a column when it doesn't fit (large Dynamic Type sizes).
struct ActionRow<Content: View>: View {
    @ViewBuilder let content: () -> Content
    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 10) { content() }
            VStack(alignment: .leading, spacing: 10) { content() }
        }
    }
}

// VoiceOver announcements, the native twin of the web's aria-live="polite" regions: queued
// behind whatever VoiceOver is saying rather than cutting it off.
enum Announce {
    static func say(_ text: String) {
        guard UIAccessibility.isVoiceOverRunning, !text.isEmpty else { return }
        UIAccessibility.post(
            notification: .announcement,
            argument: NSAttributedString(
                string: text, attributes: [.accessibilitySpeechQueueAnnouncement: true]))
    }
}
