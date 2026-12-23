// OpeningSearch: word-by-word, case-, accent- and punctuation-insensitive matching across
// opening, line and catalog names.
import XCTest

@testable import ChesshouseCore

final class OpeningSearchTests: XCTestCase {
    private typealias F = Fixtures

    private let italian = F.opening(
        "italian-game", name: "Italian Game",
        lines: [
            F.line("main", name: "Giuoco Piano", catalogName: "Italian Game: Giuoco Pianissimo"),
            F.line("evans", name: "Evans Gambit", catalogName: "Italian Game: Evans Gambit"),
            F.line(
                "two-knights", name: "Against the Two Knights",
                catalogName: "Italian Game: Two Knights Defense, Modern Bishop's Opening"),
        ])
    private let grunfeld = F.opening(
        "grunfeld-defense", name: "Grünfeld Defense",
        lines: [F.line("exchange", name: "Exchange Variation", catalogName: "Grünfeld Defense")])
    private let reti = F.opening(
        "reti-opening", name: "Réti Opening",
        lines: [F.line("kia", name: "King's Indian setup", catalogName: "Zukertort Opening")])

    private func ids(_ o: Opening, _ q: String) -> [String] {
        OpeningSearch.matchingLines(o, query: q).map(\.id)
    }

    func testEmptyQueryMatchesEveryOpeningAndNoLine() {
        for q in ["", "   ", "\n\t "] {
            XCTAssertTrue(OpeningSearch.matches(italian, query: q), "'\(q)'")
            XCTAssertEqual(ids(italian, q), [], "'\(q)'")
        }
    }

    func testOpeningName() {
        XCTAssertTrue(OpeningSearch.matches(italian, query: "Italian"))
        XCTAssertTrue(OpeningSearch.matches(italian, query: "ital"))
        XCTAssertTrue(OpeningSearch.matches(italian, query: "game"))
        XCTAssertFalse(OpeningSearch.matches(italian, query: "sicilian"))
    }

    func testCase() {
        for q in ["ITALIAN GAME", "italian game", "iTaLiAn"] {
            XCTAssertTrue(OpeningSearch.matches(italian, query: q), q)
        }
        XCTAssertEqual(ids(italian, "EVANS"), ["evans"])
    }

    func testAccents() {
        for q in ["grunfeld", "Grunfeld", "GRÜNFELD", "grünfeld"] {
            XCTAssertTrue(OpeningSearch.matches(grunfeld, query: q), q)
        }
        for q in ["reti", "Réti", "RETI", "réti opening"] {
            XCTAssertTrue(OpeningSearch.matches(reti, query: q), q)
        }
        // Accents in the query are ignored too.
        XCTAssertTrue(OpeningSearch.matches(italian, query: "ítalian"))
        XCTAssertFalse(OpeningSearch.matches(reti, query: "grunfeld"))
    }

    func testSurroundingWhitespace() {
        XCTAssertTrue(OpeningSearch.matches(italian, query: "  italian  "))
        XCTAssertEqual(ids(italian, " evans\n"), ["evans"])
        XCTAssertEqual(OpeningSearch.trimmed("  two knights \t"), "two knights")
        // Whitespace inside the query is kept: "italiangame" doesn't match.
        XCTAssertFalse(OpeningSearch.matches(italian, query: "italiangame"))
    }

    func testNormalized() {
        XCTAssertEqual(OpeningSearch.normalized("Queen's Gambit"), "queens gambit")
        XCTAssertEqual(OpeningSearch.normalized("Queen\u{2019}s Gambit"), "queens gambit")
        XCTAssertEqual(OpeningSearch.normalized("Caro-Kann Defense"), "caro kann defense")
        XCTAssertEqual(OpeningSearch.normalized("Against 1.e4"), "against 1 e4")
        XCTAssertEqual(
            OpeningSearch.normalized("  Grünfeld:  Exchange, (Modern)  "),
            "grunfeld exchange modern")
        XCTAssertEqual(OpeningSearch.normalized("Réti"), "reti")
        XCTAssertEqual(OpeningSearch.normalized("-.' "), "")
    }

    func testPunctuationOnBothSides() {
        let qg = F.opening("queens-gambit", name: "Queen's Gambit")
        let caro = F.opening(
            "caro-kann-defense", name: "Caro-Kann Defense",
            lines: [
                F.line(
                    "advance", name: "Advance Variation",
                    catalogName: "Caro-Kann Defense: Advance Variation, Short Variation")
            ])
        let london = F.opening(
            "london-system", name: "London System",
            lines: [
                F.line(
                    "main", name: "Against 1...d5",
                    catalogName: "Queen's Pawn Game: Accelerated London System")
            ])
        for q in ["queens gambit", "Queen's Gambit", "queen’s gambit", "QUEENS"] {
            XCTAssertTrue(OpeningSearch.matches(qg, query: q), q)
        }
        for q in ["caro kann", "Caro-Kann", "caro-kann defense", "CARO KANN DEFENSE ADVANCE"] {
            XCTAssertTrue(OpeningSearch.matches(caro, query: q), q)
        }
        XCTAssertEqual(ids(caro, "advance variation short"), ["advance"])
        XCTAssertEqual(ids(london, "1 d5"), ["main"])
        XCTAssertEqual(ids(london, "1...d5"), ["main"])
        XCTAssertEqual(ids(london, "queens pawn"), ["main"])
        XCTAssertTrue(OpeningSearch.contains("Caro-Kann Defense", "caro kann"))
        XCTAssertTrue(OpeningSearch.contains("Caro Kann", "caro-kann"))
        // A word is a substring of the text: joining two words across a hyphen doesn't match,
        // and punctuation alone matches nothing.
        XCTAssertFalse(OpeningSearch.matches(caro, query: "carokann"))
        XCTAssertFalse(OpeningSearch.contains("Caro-Kann Defense", "-"))
        XCTAssertFalse(OpeningSearch.matches(qg, query: "'"))
        XCTAssertEqual(ids(caro, "--"), [])
    }

    func testWordByWord() {
        let caro = F.opening(
            "caro-kann-defense", name: "Caro-Kann Defense",
            lines: [
                F.line(
                    "advance", name: "Advance Variation",
                    catalogName: "Caro-Kann Defense: Advance Variation, Short Variation"),
                F.line(
                    "classical", name: "Classical Variation",
                    catalogName: "Caro-Kann Defense: Classical Variation"),
            ])
        // Every word, in any order, each as a substring.
        for q in ["caro kann advance", "advance caro", "kann adv", "short caro-kann", "ADV  var"] {
            XCTAssertEqual(ids(caro, q), ["advance"], q)
            XCTAssertTrue(OpeningSearch.matches(caro, query: q), q)
        }
        XCTAssertEqual(ids(caro, "caro variation"), ["advance", "classical"])
        XCTAssertTrue(
            OpeningSearch.contains("Caro-Kann Defense: Advance Variation", "advance kann"))
        // One missing word is no match.
        XCTAssertEqual(ids(caro, "caro kann exchange"), [])
        XCTAssertFalse(OpeningSearch.matches(caro, query: "caro exchange"))
        // The words must all be in one text: the opening's name has "defense", only the line's
        // name has "classical" (its catalog name has both).
        XCTAssertFalse(OpeningSearch.contains("Caro-Kann Defense", "defense classical"))
        XCTAssertFalse(OpeningSearch.contains("Classical Variation", "defense classical"))
        XCTAssertEqual(ids(caro, "defense classical"), ["classical"])
        // A repeated word needs to appear only once.
        XCTAssertEqual(ids(caro, "short short"), ["advance"])
    }

    func testLineAndCatalogNames() {
        // A line's own name.
        XCTAssertTrue(OpeningSearch.matches(italian, query: "giuoco piano"))
        XCTAssertEqual(ids(italian, "giuoco piano"), ["main"])
        // Only the full catalog name says "Pianissimo" or "Modern Bishop".
        XCTAssertEqual(ids(italian, "pianissimo"), ["main"])
        XCTAssertEqual(ids(italian, "modern bishop"), ["two-knights"])
        XCTAssertTrue(OpeningSearch.matches(reti, query: "zukertort"))
        // The opening's name is in every catalog name, so every line matches it.
        XCTAssertEqual(ids(italian, "italian"), ["main", "evans", "two-knights"])
        // A query only the opening's name has matches no line.
        XCTAssertTrue(OpeningSearch.matches(reti, query: "réti"))
        XCTAssertEqual(ids(reti, "réti"), [])
        XCTAssertEqual(ids(italian, "caro"), [])
    }

    // The real lessons: the accented names are found without accents.
    @MainActor
    func testRealLessons() {
        let real = ContentStore(url: RepoFiles.openingsJSON).openings
        func found(_ q: String) -> [String] {
            real.filter { OpeningSearch.matches($0, query: q) }.map(\.slug)
        }
        XCTAssertTrue(found("grunfeld").contains("grunfeld-defense"))
        XCTAssertTrue(found("reti").contains("reti-opening"))
        XCTAssertTrue(found("QUEEN'S GAMBIT").contains("queens-gambit"))
        XCTAssertTrue(found("queens gambit").contains("queens-gambit"))
        XCTAssertTrue(found("caro kann").contains("caro-kann-defense"))
        XCTAssertTrue(found("kings indian").contains("kings-indian-defense"))
        XCTAssertTrue(found("indian kings").contains("kings-indian-defense"))
        XCTAssertEqual(found("").count, real.count)
        XCTAssertEqual(found("no opening is called this"), [])
    }
}
