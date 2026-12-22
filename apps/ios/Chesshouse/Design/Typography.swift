// The site's type, natively: Newsreader for headings and every move explanation, Inter for the
// interface (CLAUDE.md "Fonts"). Both are variable fonts registered in Info.plist, so sizes go
// through `.custom(_:size:relativeTo:)` and scale with Dynamic Type.
import SwiftUI
import UIKit

extension Font {
    // Headings and names (font-display).
    static func display(
        _ size: CGFloat, relativeTo style: Font.TextStyle = .title, weight: Font.Weight = .regular
    ) -> Font {
        .custom("Newsreader", size: size, relativeTo: style).weight(weight)
    }

    // Move explanations and other reading text (font-serif, about 20px on the site).
    static func prose(_ size: CGFloat = 20, relativeTo style: Font.TextStyle = .body) -> Font {
        .custom("Newsreader", size: size, relativeTo: style)
    }

    // The interface (font-sans).
    static func ui(
        _ size: CGFloat = 17, relativeTo style: Font.TextStyle = .body,
        weight: Font.Weight = .regular
    ) -> Font {
        .custom("Inter", size: size, relativeTo: style).weight(weight)
    }
}

// Reading text: Newsreader with the site's 1.6 line height (about 0.5em of extra leading),
// the spacing scaled with Dynamic Type along with the size.
struct ProseStyle: ViewModifier {
    let size: CGFloat
    @ScaledMetric private var leading: CGFloat

    init(size: CGFloat) {
        self.size = size
        _leading = ScaledMetric(wrappedValue: size * 0.5, relativeTo: .body)
    }

    func body(content: Content) -> some View {
        content
            .font(.prose(size))
            .lineSpacing(leading)
            .fixedSize(horizontal: false, vertical: true)
    }
}

extension View {
    func prose(_ size: CGFloat = 20) -> some View { modifier(ProseStyle(size: size)) }
}

// UIKit fonts for the navigation bar titles (SwiftUI has no font hook for them). Looked up by
// family, so the variable font's internal instance names don't matter.
enum UIFonts {
    static func family(_ name: String, size: CGFloat, weight: UIFont.Weight = .regular) -> UIFont {
        let descriptor = UIFontDescriptor(fontAttributes: [
            .family: name, .traits: [UIFontDescriptor.TraitKey.weight: weight],
        ])
        return UIFont(descriptor: descriptor, size: size)
    }

    // Large and inline navigation titles in Newsreader, scaled with Dynamic Type.
    @MainActor static func applyNavigationTitles() {
        let large = UIFontMetrics(forTextStyle: .largeTitle).scaledFont(
            for: family("Newsreader", size: 36, weight: .medium))
        let inline = UIFontMetrics(forTextStyle: .headline).scaledFont(
            for: family("Newsreader", size: 19, weight: .semibold))
        let bar = UINavigationBar.appearance()
        bar.largeTitleTextAttributes = [.font: large]
        bar.titleTextAttributes = [.font: inline]
    }
}
