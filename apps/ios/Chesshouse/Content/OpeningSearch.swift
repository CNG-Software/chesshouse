// Finding openings and lines by name (the Search tab): word by word, and case-, accent- and
// punctuation-insensitive, so "grunfeld" finds the Grünfeld, "reti" the Réti, "queens gambit" the
// Queen's Gambit and "caro kann advance" the Caro-Kann's Advance Variation. Pure, so it runs on
// Linux too.
import Foundation

enum OpeningSearch {
    // The query as matched: surrounding whitespace dropped.
    static func trimmed(_ query: String) -> String {
        query.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    // Both sides of a comparison go through this: lower case, no accents, apostrophes dropped
    // ("Queen's" → "queens"), any other punctuation or whitespace run one space ("Caro-Kann" →
    // "caro kann", "1.e4" → "1 e4"), no space at either end.
    static func normalized(_ text: String) -> String {
        let folded = text.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil)
        var out = ""
        var space = false
        for scalar in folded.unicodeScalars {
            let p = scalar.properties
            if apostrophes.contains(scalar) || p.generalCategory == .nonspacingMark { continue }
            if p.isAlphabetic || p.numericType != nil {
                if space && !out.isEmpty { out.append(" ") }
                space = false
                out.unicodeScalars.append(contentsOf: String(scalar).lowercased().unicodeScalars)
            } else {
                space = true
            }
        }
        return out
    }

    private static let apostrophes: Set<Unicode.Scalar> = [
        "'", "\u{2018}", "\u{2019}", "`", "\u{2BC}",
    ]

    // Word by word: every word of the query appears somewhere in the text, in any order, each as
    // a substring ("caro kann advance" and "kann adv" both find "Caro-Kann Defense: Advance
    // Variation"). A query that is only punctuation matches nothing.
    static func contains(_ text: String, _ query: String) -> Bool {
        let words = normalized(query).split(separator: " ")
        guard !words.isEmpty else { return false }
        let t = normalized(text)
        return words.allSatisfy { t.contains($0) }
    }

    // An empty query matches everything.
    static func matches(_ o: Opening, query: String) -> Bool {
        let q = trimmed(query)
        guard !q.isEmpty else { return true }
        return contains(o.name, q) || !matchingLines(o, query: q).isEmpty
    }

    // The opening's lines whose name or full catalog name matches (none for an empty query).
    static func matchingLines(_ o: Opening, query: String) -> [Line] {
        let q = trimmed(query)
        guard !q.isEmpty else { return [] }
        return o.lines.filter { contains($0.name, q) || contains($0.catalogName, q) }
    }
}
