// The learner's record at the top of "Your games" (the web's components/games/games-record.tsx):
// wins, draws and losses overall, as White and as Black, each as a flat three-part bar with the
// numbers in words, then their best and worst opening once every game is loaded and named
// (GameInsights.record). Tapping a line shows its games in the list below.
import SwiftUI

struct GamesRecordSection: View {
    let tally: GamesRecord
    let openings: YourGamesModel.OpeningsState
    let partial: Bool  // the load failed: these are only the games saved on this phone
    let query: GamesQuery  // what the list shows now
    let show: (GamesQuery) -> Void  // the list, with exactly these filters
    // Best and worst keep this much room while they're worked out, so the list doesn't jump.
    @ScaledMetric(relativeTo: .subheadline) private var room: CGFloat = 88

    var body: some View {
        Section {
            line("Overall", tally.all, GamesQuery())
            line("As White", tally.white, GamesQuery(colour: .white))
            line("As Black", tally.black, GamesQuery(colour: .black))
            if openings == .ready, let best = tally.best, let worst = tally.worst {
                opening("Best", best)
                opening("Worst", worst)
            } else {
                Text(noOpenings)
                    .font(.ui(15, relativeTo: .subheadline))
                    .foregroundStyle(Color.ch(.mutedForeground))
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, minHeight: room, alignment: .leading)
                    .warmRow()
            }
        } footer: {
            if partial {
                Text("Your record, from the games saved on this phone.")
                    .font(.ui(13, relativeTo: .caption))
                    .foregroundStyle(Color.ch(.mutedForeground))
            }
        }
    }

    // Why there's no best and worst opening (the web's WAITING).
    private var noOpenings: String {
        switch openings {
        case .loading: "Your best and worst openings appear here once every game is loaded."
        case .naming: "Finding your best and worst openings…"
        case .ready:
            "No best or worst opening yet. It takes two openings with at least \(GameInsights.recordMinGames) games each and different scores."
        case .unnamed:
            "Couldn't load the opening names, so your best and worst openings can't be shown."
        }
    }

    // Tapping the line the list already follows widens it to every game again.
    private func pick(_ q: GamesQuery) { show(isOn(q) ? GamesQuery() : q) }

    private func isOn(_ q: GamesQuery) -> Bool {
        var now = query
        now.page = 1
        return q == now
    }

    private func line(_ name: String, _ t: Tally, _ q: GamesQuery) -> some View {
        let on = isOn(q)
        return Button {
            pick(q)
        } label: {
            VStack(alignment: .leading, spacing: 8) {
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        title(name).fixedSize()
                        Spacer(minLength: 0)
                        numbers(t).fixedSize()
                    }
                    VStack(alignment: .leading, spacing: 2) {
                        title(name)
                        numbers(t)
                    }
                }
                TallyBar(tally: t)
            }
            .padding(.vertical, 4)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(name): \(GamesWords.tally(t))")
        .accessibilityHint("Shows these games")
        .accessibilityAddTraits(on ? .isSelected : [])
        // "Overall" narrows nothing, so it is never tinted.
        .listRowBackground(Color.ch(on && q.filtered ? .muted : .card))
    }

    private func title(_ name: String) -> some View {
        Text(name)
            .font(.ui(15, relativeTo: .subheadline, weight: .medium))
            .foregroundStyle(Color.ch(.foreground))
    }

    private func numbers(_ t: Tally) -> some View {
        Text(GamesWords.tally(t))
            .font(.ui(14, relativeTo: .footnote).monospacedDigit())
            .foregroundStyle(Color.ch(.mutedForeground))
    }

    // "Best: Caro-Kann Defense as Black, 14 of 20 points"
    private func opening(_ which: String, _ o: OpeningRecord) -> some View {
        let q = GamesQuery(colour: o.color == .white ? .white : .black, opening: o.family)
        let on = isOn(q)
        let name = Text("\(o.family) as \(o.color == .white ? "White" : "Black")")
            .foregroundStyle(Color.ch(.foreground))
        return Button {
            pick(q)
        } label: {
            Text("\(which): \(name), \(GamesWords.points(o))")
                .font(.ui(15, relativeTo: .subheadline).monospacedDigit())
                .foregroundStyle(Color.ch(.mutedForeground))
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityHint("Shows these games")
        .accessibilityAddTraits(on ? .isSelected : [])
        .accessibilityIdentifier("record-\(which.lowercased())")
        .listRowBackground(Color.ch(on ? .muted : .card))
    }
}

// Wins, draws and losses as shares of one flat bar, in that order. The words beside it say the
// same, so the colours never carry it alone.
private struct TallyBar: View {
    let tally: Tally
    private static let gap: CGFloat = 2

    var body: some View {
        let parts: [(count: Int, color: Color)] = [
            (tally.wins, .ch(.success)), (tally.draws, .ch(.faintForeground)),
            (tally.losses, .ch(.destructive)),
        ].filter { $0.0 > 0 }
        GeometryReader { geo in
            let room = max(0, geo.size.width - Self.gap * CGFloat(parts.count - 1))
            HStack(spacing: Self.gap) {
                ForEach(Array(parts.enumerated()), id: \.offset) { _, p in
                    Rectangle().fill(p.color)
                        .frame(width: room * CGFloat(p.count) / CGFloat(max(1, tally.games)))
                }
            }
        }
        .frame(height: 8)
        .background(parts.isEmpty ? Color.ch(.secondary) : Color.clear)
        .clipShape(RoundedRectangle(cornerRadius: 2))
        .accessibilityHidden(true)
    }
}
