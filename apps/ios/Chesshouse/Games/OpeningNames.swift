// Names a game's positions from the Lichess openings catalog (CC0): the deepest named position a
// game reached is its opening ("Caro-Kann Defense: Advance Variation, Short Variation"). The
// Swift twin of apps/web/lib/opening-names.ts, proven equal by the "opening" parity vectors.
//
// The names come from catalog-names.json ({epd: full name}), which scripts/export-ios.ts writes
// into the app bundle from the same catalog the website serves at /data/catalog. A position is
// keyed by its EPD as chess.js writes it (ReplayPly.epd: the en-passant square only when a pawn
// can take there), so a transposition finds its name too. No chess rules here. Pure Foundation,
// Linux-safe: the tests load the exported file by path.
import Foundation

struct OpeningNames: Sendable {
    let names: [String: String]  // epd -> full Lichess name

    init(names: [String: String]) {
        self.names = names
    }

    // The exported map, or nil when the file is missing or isn't a {string: string} object.
    static func load(_ url: URL?) -> OpeningNames? {
        guard let url, let data = try? Data(contentsOf: url),
            let names = try? JSONDecoder().decode([String: String].self, from: data)
        else { return nil }
        return OpeningNames(names: names)
    }

    // The app bundle's copy, read once on first use (about 3,900 names). nil without the file
    // (run `pnpm --filter @chesshouse/ios generate`); the screens then show no names.
    static let shared: OpeningNames? = load(
        Bundle.main.url(forResource: "catalog-names", withExtension: "json"))

    // The name of one position, by its EPD.
    func name(_ epd: String) -> String? { names[epd] }

    // The deepest named position among `plies` (ply is 1-based: the move after which it's
    // named), or nil when none is named. `upTo` limits the search to the first `upTo` plies.
    func openingOf(plies: [ReplayPly], upTo: Int? = nil) -> (name: String, ply: Int)? {
        let count = max(0, min(plies.count, upTo ?? plies.count))
        for i in stride(from: count - 1, through: 0, by: -1) {
            if let name = names[plies[i].epd] { return (name, i + 1) }
        }
        return nil
    }

    // "Sicilian Defense: Najdorf Variation" -> "Sicilian Defense" (the Opening filter's
    // families), like opening-names.ts's familyOf.
    static func family(of name: String) -> String {
        let head = name.split(separator: ":", omittingEmptySubsequences: false).first ?? ""
        return head.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
