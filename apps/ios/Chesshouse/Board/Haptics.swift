// The app's haptics, the native twin of the site's navigator.vibrate on a wrong drill move:
// a light tap for a move, the error pattern for a wrong move, success for a perfect drill.
import UIKit

enum HapticKind: Sendable {
    case move, wrong, perfect
}

@MainActor
enum Haptics {
    private static let impact = UIImpactFeedbackGenerator(style: .light)
    private static let notification = UINotificationFeedbackGenerator()

    static func play(_ kind: HapticKind) {
        switch kind {
        case .move: impact.impactOccurred()
        case .wrong: notification.notificationOccurred(.error)
        case .perfect: notification.notificationOccurred(.success)
        }
    }
}
