// The Progress tab: today's goal, what comes back over the next two weeks, totals, "Your games"
// (when switched on) and the repertoire. Owner: `screens`. It only reads progress
// (ProgressStore.stats), never writes it.
import Charts
import SwiftUI

struct ProgressScreen: View {
    // Every line key that has a lesson, so lines from removed lessons don't count.
    @MainActor private static let knownKeys = Set(
        ContentStore.shared.openings.flatMap { o in o.lines.map { lineKey(o.slug, $0.id) } })

    private let store = ProgressStore.shared
    private let router = AppRouter.shared
    @AppStorage(Prefs.dailyGoalKey) private var goal = Prefs.dailyGoalDefault

    var body: some View {
        // Today's count and the forecast depend on the clock, so re-read it on each tick.
        let _ = Clock.shared.now
        let stats = store.stats(days: 14, known: Self.knownKeys)
        let due = store.dueKeys().filter { ContentStore.shared.line(forKey: $0) != nil }.count
        List {
            todaySection(stats, due: due)
            forecastSection(stats)
            totalsSection(stats)
            if GamesConfig.enabled { YourGamesSection() }
            repertoireSection
        }
        .warmList()
        .navigationTitle("Progress")
        .profileToolbar()
    }

    // MARK: - Today

    @ViewBuilder
    private func todaySection(_ stats: ProgressStats, due: Int) -> some View {
        let target = max(1, goal)
        let done = stats.reviewedToday
        let met = done >= target
        Section {
            VStack(alignment: .leading, spacing: 12) {
                Text(
                    done > target
                        ? "\(StatusText.plural(done, "line", "lines")) today"
                        : "\(done) of \(StatusText.plural(target, "line", "lines")) today"
                )
                .font(.display(26, relativeTo: .title2, weight: .medium))
                .foregroundStyle(Color.ch(.foreground))
                .monospacedDigit()
                GoalTicks(done: done, goal: target)
                if met {
                    Text("Goal met for today.")
                        .font(.ui(15, relativeTo: .subheadline))
                        .foregroundStyle(Color.ch(.success))
                } else {
                    Text("Your daily goal is \(StatusText.plural(target, "line", "lines")).")
                        .font(.ui(15, relativeTo: .subheadline))
                        .foregroundStyle(Color.ch(.mutedForeground))
                }
            }
            .padding(.vertical, 6)
            .accessibilityElement(children: .combine)
            .warmRow()
            if due > 0 {
                Button {
                    router.showReview()
                } label: {
                    Text("Review \(StatusText.plural(due, "line", "lines"))")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.primaryAction)
                .accessibilityIdentifier("progress-review")
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 8, leading: 0, bottom: 0, trailing: 0))
            }
        } header: {
            SectionHeading(title: "Today")
        }
    }

    // MARK: - Next 14 days

    @ViewBuilder
    private func forecastSection(_ stats: ProgressStats) -> some View {
        let total = stats.forecast.reduce(0) { $0 + $1.count }
        Section {
            if total == 0 {
                Text(
                    stats.inReview == 0
                        ? "Drill a line and it shows up here when it's due."
                        : "Nothing comes back in the next two weeks."
                )
                .font(.ui(15, relativeTo: .subheadline))
                .foregroundStyle(Color.ch(.mutedForeground))
                .padding(.vertical, 4)
                .warmRow()
            } else {
                ForecastChart(days: stats.forecast)
                    .padding(.vertical, 10)
                    .warmRow()
            }
        } header: {
            SectionHeading(
                title: "Next 14 days", subtitle: total == 0 ? nil : summary(stats.forecast))
        }
    }

    // "12 lines come back in the next week, 3 today."
    private func summary(_ days: [DayCount]) -> String {
        let week = days.prefix(7).reduce(0) { $0 + $1.count }
        let today = days.first?.count ?? 0
        let head =
            week == 0
            ? "Nothing comes back in the next week"
            : "\(StatusText.plural(week, "line comes", "lines come")) back in the next week"
        return today > 0 ? "\(head), \(today) today." : "\(head)."
    }

    // MARK: - Totals

    private func totalsSection(_ stats: ProgressStats) -> some View {
        Section {
            TotalRow(label: "Lines learned", value: stats.learned)
            TotalRow(label: "Lines in review", value: stats.inReview)
            TotalRow(label: "Openings started", value: stats.openingsStarted)
            if stats.troubleOpen > 0 {
                Button {
                    router.showReview()
                } label: {
                    TotalRow(label: "Open trouble spots", value: stats.troubleOpen, linked: true)
                }
                .buttonStyle(.plain)
                .accessibilityHint("Opens Review")
                .accessibilityIdentifier("progress-trouble")
            } else {
                TotalRow(label: "Open trouble spots", value: 0)
            }
        } header: {
            SectionHeading(title: "So far")
        }
    }

    // MARK: - Your repertoire

    private var repertoireSection: some View {
        let starred = Set(store.repertoireSlugs())
        let openings = ContentStore.shared.openings
        return Section {
            ForEach(ShelfID.allCases, id: \.self) { shelf in
                let names = shelf.items(openings).filter { starred.contains($0.slug) }.map(\.name)
                Button {
                    router.tab = .openings
                } label: {
                    HStack(spacing: 12) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(shelfTitle(shelf))
                                .font(.ui(13, relativeTo: .caption))
                                .foregroundStyle(Color.ch(.mutedForeground))
                            if names.isEmpty {
                                Text("Nothing starred yet")
                                    .font(.ui(15, relativeTo: .subheadline))
                                    .foregroundStyle(Color.ch(.faintForeground))
                            } else {
                                Text(names.joined(separator: ", "))
                                    .font(.display(20, relativeTo: .title3, weight: .medium))
                                    .foregroundStyle(Color.ch(.foreground))
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                        }
                        Spacer(minLength: 0)
                        Image(systemName: "chevron.right")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(Color.ch(.faintForeground))
                            .accessibilityHidden(true)
                    }
                    .padding(.vertical, 2)
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityElement(children: .combine)
                .accessibilityHint("Opens Openings")
                .warmRow()
            }
        } header: {
            SectionHeading(title: "Your repertoire")
        }
    }
}

// MARK: - Your games

// "Your games" (Screens/YourGamesView.swift): an invitation to link Chess.com, or the top line of
// the analysis of the cached games. It never reads Chess.com itself; the games are read when the
// learner opens "Your games" or refreshes there.
private struct YourGamesSection: View {
    private let store = ProgressStore.shared
    private let model = YourGamesModel.shared
    @Environment(Navigator.self) private var nav

    var body: some View {
        let username = store.chessCom?.username
        Section {
            if let username {
                let top = model.summary(for: username)?.openings.first
                Text(
                    top.map(InsightText.results)
                        ?? "Linked to Chess.com as \(username). See where your games leave the lines you've learned."
                )
                .prose(18)
                .foregroundStyle(Color.ch(.foreground))
                .fixedSize(horizontal: false, vertical: true)
                .padding(.vertical, 4)
                .warmRow()
                link(top == nil ? "See your games" : "See all")
            } else {
                Text(
                    "Link your Chess.com account to see where your games leave the lines you've learned."
                )
                .font(.ui(15, relativeTo: .subheadline))
                .foregroundStyle(Color.ch(.mutedForeground))
                .fixedSize(horizontal: false, vertical: true)
                .padding(.vertical, 4)
                .warmRow()
                link("Link your Chess.com account")
            }
        } header: {
            SectionHeading(title: "Your games")
        }
        // The cached games, analysed, for the top sentence: no request to Chess.com.
        .task(id: username) { if let username { model.showCached(username) } }
    }

    private func link(_ title: String) -> some View {
        Button {
            nav.push(.yourGames)
        } label: {
            HStack(spacing: 10) {
                Text(title)
                    .font(.ui(17, relativeTo: .body, weight: .medium))
                    .foregroundStyle(Color.ch(.primary))
                Spacer(minLength: 8)
                Image(systemName: "chevron.right")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(Color.ch(.faintForeground))
                    .accessibilityHidden(true)
            }
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("progress-your-games")
        .warmRow()
    }
}

// MARK: - Parts

// "For White", "Against 1.e4", "Against 1.d4": the repertoire panel's names for the shelves.
private func shelfTitle(_ id: ShelfID) -> String {
    switch id {
    case .white: "For White"
    case .e4: "Against 1.e4"
    case .d4: "Against 1.d4"
    }
}

// One tick per line of the daily goal, filled up to today's count (the lesson's ply-tick look).
private struct GoalTicks: View {
    let done: Int
    let goal: Int
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        HStack(spacing: 3) {
            ForEach(0..<goal, id: \.self) { i in
                RoundedRectangle(cornerRadius: 2)
                    .fill(i < done ? Color.ch(.primary) : Color.ch(.muted))
                    .overlay {
                        if i >= done {
                            RoundedRectangle(cornerRadius: 2).stroke(
                                Color.ch(.border), lineWidth: 1)
                        }
                    }
                    .frame(height: 8)
            }
        }
        .animation(reduceMotion ? nil : .easeOut(duration: 0.3), value: done)
        .accessibilityHidden(true)  // the count above says it
    }
}

// A total: its name and a tabular count, with a chevron when it leads somewhere.
private struct TotalRow: View {
    let label: String
    let value: Int
    var linked = false

    var body: some View {
        HStack(spacing: 10) {
            Text(label)
                .font(.ui(17, relativeTo: .body))
                .foregroundStyle(Color.ch(.foreground))
            Spacer(minLength: 8)
            Text("\(value)")
                .font(.ui(17, relativeTo: .body, weight: .medium))
                .monospacedDigit()
                .foregroundStyle(linked ? Color.ch(.primary) : Color.ch(.mutedForeground))
            if linked {
                Image(systemName: "chevron.right")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(Color.ch(.faintForeground))
                    .accessibilityHidden(true)
            }
        }
        .frame(minHeight: 44)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .warmRow()
    }
}

// Lines coming back each day: flat brass bars, weekday initials, a few whole-number ticks.
private struct ForecastChart: View {
    let days: [DayCount]

    var body: some View {
        let top = max(1, days.map(\.count).max() ?? 0)
        Chart(days) { d in
            BarMark(
                x: .value("Day", d.day, unit: .day),
                y: .value("Lines", d.count),
                width: .ratio(0.6)
            )
            .foregroundStyle(Color.ch(.primary))
            .cornerRadius(3)
            .accessibilityLabel(dayName(d.day))
            .accessibilityValue(StatusText.plural(d.count, "line", "lines"))
        }
        .chartYScale(domain: 0...top)
        .chartXAxis {
            AxisMarks(values: days.map(\.day)) { value in
                AxisValueLabel(centered: true) {
                    if let day = value.as(Date.self) {
                        Text(day, format: .dateTime.weekday(.narrow))
                            .font(.ui(12, relativeTo: .caption2))
                            .foregroundStyle(Color.ch(.mutedForeground))
                    }
                }
            }
        }
        .chartYAxis {
            AxisMarks(position: .leading, values: ticks(top)) { _ in
                AxisGridLine(stroke: StrokeStyle(lineWidth: 0.5))
                    .foregroundStyle(Color.ch(.border))
                AxisValueLabel()
                    .font(.ui(12, relativeTo: .caption2))
                    .foregroundStyle(Color.ch(.mutedForeground))
            }
        }
        .frame(height: 170)
    }

    // Whole numbers only: 0, the top, and a middle when there's room for one.
    private func ticks(_ top: Int) -> [Int] {
        top < 2 ? [0, top] : top % 2 == 0 ? [0, top / 2, top] : [0, top]
    }

    private func dayName(_ day: Date) -> String {
        // The forecast starts today (on the progress clock, which DEBUG builds may shift).
        if day == days.first?.day { return "Today" }
        if days.count > 1 && day == days[1].day { return "Tomorrow" }
        return day.formatted(.dateTime.weekday(.wide).day().month(.wide))
    }
}
