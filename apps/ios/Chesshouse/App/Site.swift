// The website, for links the app shares (a line's page after a perfect drill).
import Foundation

enum Site {
    static let url = URL(string: "https://chesshouse.cngsoftware.com")!

    enum Mode: String { case learn, drill }

    // /openings/<slug>/<line>/<learn|drill>, the site's line pages.
    static func lineURL(slug: String, lineId: String, mode: Mode) -> URL {
        url.appendingPathComponent("openings").appendingPathComponent(slug)
            .appendingPathComponent(lineId).appendingPathComponent(mode.rawValue)
    }
}
