// Spotlight: every opening (name, summary) and every line (name, catalog name) in the system
// search, so "Italian" on the Home Screen finds the Italian Game. Re-indexed only when the
// lessons change (a signature of the content in UserDefaults). A result opens the opening, or
// the line's Learn, on the Openings tab (`open(_:)`, from ChesshouseApp's
// onContinueUserActivity).
import CoreSpotlight
import Foundation
import UniformTypeIdentifiers

enum Spotlight {
    private static let signatureKey = "spotlight.signature"
    private static let openingPrefix = "opening:"
    private static let linePrefix = "line:"

    // Called at launch; does nothing when the index already matches the lessons.
    @MainActor static func indexIfNeeded() {
        guard CSSearchableIndex.isIndexingAvailable() else { return }
        let openings = ContentStore.shared.openings
        guard !openings.isEmpty else { return }
        let signature = signature(openings)
        guard UserDefaults.standard.string(forKey: signatureKey) != signature else { return }
        Task.detached(priority: .utility) {
            let index = CSSearchableIndex.default()
            do {
                try await index.deleteAllSearchableItems()
                try await index.indexSearchableItems(items(openings))
                await MainActor.run {
                    UserDefaults.standard.set(signature, forKey: signatureKey)
                }
            } catch {
                // Not saved, so the next launch tries again.
            }
        }
    }

    // A Spotlight result: "opening:<slug>" or "line:<slug>/<lineId>". Unknown ids are ignored.
    @MainActor static func open(_ identifier: String) {
        let router = AppRouter.shared
        if identifier.hasPrefix(openingPrefix) {
            let slug = String(identifier.dropFirst(openingPrefix.count))
            guard ContentStore.shared.opening(slug) != nil else { return }
            router.welcomeShown = false
            router.openOpening(slug)
        } else if identifier.hasPrefix(linePrefix) {
            let key = String(identifier.dropFirst(linePrefix.count))
            guard ContentStore.shared.line(forKey: key) != nil else { return }
            router.welcomeShown = false
            router.openLine(key)
        }
    }

    // Changes whenever an opening or line is added, removed, renamed or re-summarised: a stable
    // FNV-1a hash over every indexed string (Swift's Hasher is seeded per launch, so it can't be
    // stored). The leading number versions the item layout.
    private static func signature(_ openings: [Opening]) -> String {
        var hash: UInt64 = 0xcbf2_9ce4_8422_2325
        func add(_ s: String) {
            for byte in s.utf8 {
                hash ^= UInt64(byte)
                hash &*= 0x0000_0100_0000_01B3
            }
            hash ^= 0x1F  // a separator, so "ab"+"c" differs from "a"+"bc"
            hash &*= 0x0000_0100_0000_01B3
        }
        for o in openings {
            add(o.slug); add(o.name); add(o.summary)
            for l in o.lines {
                add(l.id); add(l.name); add(l.catalogName)
            }
        }
        return "2:\(String(hash, radix: 16))"
    }

    private static func items(_ openings: [Opening]) -> [CSSearchableItem] {
        var items: [CSSearchableItem] = []
        for o in openings {
            let attrs = CSSearchableItemAttributeSet(contentType: .text)
            attrs.title = o.name
            attrs.contentDescription = o.summary
            attrs.keywords = [o.name, "chess opening", o.side == .white ? "White" : "Black"]
            items.append(
                CSSearchableItem(
                    uniqueIdentifier: openingPrefix + o.slug, domainIdentifier: "openings",
                    attributeSet: attrs))
            for l in o.lines {
                let attrs = CSSearchableItemAttributeSet(contentType: .text)
                // "Italian Game, Main line": many lines share a name like "Main line".
                attrs.title = "\(o.name), \(l.name)"
                attrs.contentDescription = l.catalogName
                attrs.keywords = [l.name, o.name, l.catalogName]
                items.append(
                    CSSearchableItem(
                        uniqueIdentifier: linePrefix + lineKey(o.slug, l.id),
                        domainIdentifier: "lines", attributeSet: attrs))
            }
        }
        return items
    }
}
