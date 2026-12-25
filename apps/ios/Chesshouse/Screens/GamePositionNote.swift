// What the game viewer says about the position on the board (the web's
// components/games/position-note.tsx): the move that led to it, its verdict, and one short
// passage. That passage is, first come first served: the question after "Next mistake" (never the
// answer), the story of the move that left our line, what was better than a mistake or blunder,
// or a way back to where the game left the line. The passage always has room for two lines, so
// stepping through a game moves little below it.
import SwiftUI

// What a move was worth, and for a mistake or blunder what was better (both evaluations from
// White's point of view, like every other number on the screen, as the web shows them).
struct Judgement {
    let verdict: MoveVerdict
    var better: Better? = nil
    struct Better {
        let san: String
        let best: EvalLine  // the top line, and the played move's, both shown from White's view
        let played: EvalLine
    }
}

struct GamePositionNote: View {
    let ply: Int
    let plies: [ReplayPly]
    let side: Side  // the learner's
    let verdict: GameVerdict
    let just: Judgement?  // the verdict on the move just played
    let asking: MoveVerdict?  // reached by a mistake button: what the learner's next move was
    let onExit: () -> Void
    @Environment(Navigator.self) private var nav
    @ScaledMetric(relativeTo: .body) private var passageRoom: CGFloat = 58

    private var mine: Bool { ply > 0 && ((ply - 1) % 2 == 0) == (side == .white) }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: 12) {
                    heading
                    Spacer(minLength: 0)
                    practise
                }
                VStack(alignment: .leading, spacing: 8) {
                    heading
                    practise
                }
            }
            passage
                .frame(maxWidth: .infinity, minHeight: passageRoom, alignment: .topLeading)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // "9...♕b6?", and under it "Mistake", or more quietly "Your opponent's move: mistake".
    private var heading: some View {
        VStack(alignment: .leading, spacing: 2) {
            if ply > 0 {
                let glyph = just.flatMap { GameReplayView.glyph($0.verdict) } ?? ""
                FigurineText(size: 26, relativeTo: .title2) { f in
                    let number = Text(verbatim: "\(Figurine.number(index: ply - 1)) ")
                        .foregroundStyle(Color.ch(.mutedForeground))
                    return Text("\(number)\(f.move(plies[ply - 1].san))\(Text(verbatim: glyph))")
                }
                .foregroundStyle(mine ? Color.ch(.primary) : Color.ch(.foreground))
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(InsightText.spokenNumbered(ply - 1, plies[ply - 1].san))
            } else {
                Text("The starting position").foregroundStyle(Color.ch(.mutedForeground))
            }
            Text(word ?? " ")
                .font(.ui(15, relativeTo: .subheadline, weight: .medium))
                .foregroundStyle(
                    !mine
                        ? Color.ch(.mutedForeground)
                        : just?.verdict == .mistake || just?.verdict == .blunder
                            ? Color.ch(.destructive) : Color.ch(.mutedForeground)
                )
                .accessibilityHidden(word == nil)
        }
        .font(.display(26, relativeTo: .title2, weight: .medium))
    }

    private var word: String? {
        just.map {
            let w = GameReplayView.word($0.verdict)
            return mine ? w : "Your opponent's move: \(w.lowercased())"
        }
    }

    private var exit: Int? {
        verdict.leftPly.flatMap { ply == $0 || ply == $0 + 1 ? $0 : nil }
    }

    // At the learner's own exit, except while they're thinking about it.
    @ViewBuilder private var practise: some View {
        if let exit, asking == nil, verdict.leftBy == .you, let key = verdict.lineKey {
            Button("Practise move \(InsightText.moveNo(exit))") {
                nav.push(.practice(key, ply: exit))
            }
            .buttonStyle(.secondaryAction)
            .fixedSize()
        }
    }

    @ViewBuilder private var passage: some View {
        if let asking {
            story { f in
                Text(
                    "You played \(InsightText.numbered(ply, plies[ply].san, f)) here, \(Self.aSlip(asking)). What would you play instead?"
                )
            }
            .accessibilityLabel(Self.question(ply, plies[ply].san, asking))
        } else if let exit, let played = verdict.played, let expected = verdict.expected {
            let better = ply > exit ? just?.better : nil
            let yours = verdict.leftBy == .you
            story(quiet: !yours) { f in
                let ours = InsightText.numbered(exit, expected, f)
                    .foregroundStyle(Color.ch(.primary))
                let move = InsightText.numbered(exit, played, f)
                // On the position after it the move itself is the heading, so a verdict takes
                // the place of naming it again.
                guard let better else {
                    return yours
                        ? Text("Here you played \(move). The line plays \(ours).")
                        : Text("Your opponent left the book here with \(move).")
                }
                let tail = Self.better(better, exit, yours, f)
                return yours
                    ? Text("The line plays \(ours). \(tail)")
                    : Text("Your opponent left the book here. \(tail)")
            }
            .accessibilityLabel(Self.spokenExit(exit, played, expected, yours, better))
        } else if let better = just?.better {
            story(quiet: !mine) { f in Self.better(better, ply - 1, mine, f) }
                .accessibilityLabel(Self.spokenBetter(better, ply - 1))
        } else if verdict.leftPly != nil {
            Button(action: onExit) {
                Text("Go to where the game left the line")
                    .font(.ui(16, relativeTo: .callout, weight: .medium))
                    .foregroundStyle(Color.ch(.primary))
                    .multilineTextAlignment(.leading)
                    .frame(minHeight: 44, alignment: .leading)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        } else {
            Text(
                verdict.lineKey != nil
                    ? "This game never left the line."
                    : "This game doesn't follow one of our lines."
            )
            .font(.ui(15, relativeTo: .subheadline))
            .foregroundStyle(Color.ch(.mutedForeground))
            .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func story(quiet: Bool = false, _ content: @escaping (Figurine) -> Text) -> some View {
        FigurineText(size: 19, relativeTo: .body, content)
            .prose(19)
            .foregroundStyle(quiet ? Color.ch(.mutedForeground) : Color.ch(.foreground))
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityElement(children: .ignore)
            .id(ply)
            .transition(.opacity)
    }

    // MARK: - Words

    static func aSlip(_ v: MoveVerdict) -> String {
        "\(v == .inaccuracy ? "an" : "a") \(GameReplayView.word(v).lowercased())"
    }

    static func question(_ ply: Int, _ san: String, _ v: MoveVerdict) -> String {
        "You played \(InsightText.spokenNumbered(ply, san)) here, \(aSlip(v)). What would you play instead?"
    }

    // "Better was 9...♘f6 (+0.2 instead of −1.1)."
    private static func better(_ b: Judgement.Better, _ ply: Int, _ mine: Bool, _ f: Figurine)
        -> Text
    {
        var move = InsightText.numbered(ply, b.san, f)
        if mine { move = move.foregroundStyle(Color.ch(.primary)) }
        return Text(
            "Better was \(move) (\(MoveVerdicts.evalText(b.best)) instead of \(MoveVerdicts.evalText(b.played)))."
        )
    }

    private static func spokenBetter(_ b: Judgement.Better, _ ply: Int) -> String {
        "Better was \(InsightText.spokenNumbered(ply, b.san)) (\(spoken(b.best)) instead of \(spoken(b.played)))."
    }

    private static func spokenExit(
        _ ply: Int, _ played: String, _ expected: String, _ yours: Bool, _ better: Judgement.Better?
    ) -> String {
        let move = InsightText.spokenNumbered(ply, played)
        let story =
            yours
            ? "Here you played \(move). The line plays \(InsightText.spokenNumbered(ply, expected))."
            : "Your opponent left the book here with \(move)."
        return better.map { "\(story) \(spokenBetter($0, ply))" } ?? story
    }

    // A mate in words ("Black mates in 2"), not "#−2"; a number with its minus spoken.
    private static func spoken(_ line: EvalLine) -> String {
        if line.mate != nil { return MoveVerdicts.words(line) }
        return MoveVerdicts.evalText(line).replacingOccurrences(of: "\u{2212}", with: "minus ")
    }
}
