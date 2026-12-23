// Device preferences that aren't learner progress (so they live in UserDefaults through
// @AppStorage and don't sync): the daily goal, hiding moves while drilling, and whether the
// first run has been seen. Progress itself goes through ProgressStore only.
import Foundation

enum Prefs {
    static let dailyGoalKey = "prefs.dailyGoal"
    static let dailyGoalDefault = 5
    static let dailyGoalChoices = [3, 5, 10, 20]

    static let hideDrillMovesKey = "prefs.hideDrillMoves"  // Bool, default false

    static let welcomedKey = "prefs.welcomed"  // Bool, default false: the first run is still due
}
