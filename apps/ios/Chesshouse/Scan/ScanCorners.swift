// The four corner handles laid over a picture, in the picture's own pixels (the twin of the
// site's lib/corners.ts). They move freely, past each other too, so which handle is which corner
// is worked out from where they are. Pure.
import Foundation

enum ScanCorners {
    static let leastSide = 32.0  // closer corners show no squares

    // The handles' numbers clockwise around their middle, from the top left one.
    static func clockwise(_ points: [ScanPoint]) -> [Int] {
        guard !points.isEmpty else { return [] }
        let n = Double(points.count)
        let cx = points.reduce(0) { $0 + $1.x } / n
        let cy = points.reduce(0) { $0 + $1.y } / n
        let angles = points.map { atan2($0.y - cy, $0.x - cx) }
        let round = points.indices.sorted { (angles[$0], $0) < (angles[$1], $1) }
        // Nearest the top left along the diagonal, which holds wherever on the page the board is.
        let near = round.map { points[$0].x + points[$0].y }
        let first = near.indices.min { near[$0] < near[$1] } ?? 0
        return Array(round[first...] + round[..<first])
    }

    // The corners for the reader: top left, top right, bottom right, bottom left.
    static func ordered(_ points: [ScanPoint]) -> [ScanPoint] {
        clockwise(points).map { points[$0] }
    }

    // Whether they can be a board's: four sides of a sensible length, bending outwards at each
    // corner.
    static func boardShaped(_ points: [ScanPoint]) -> Bool {
        guard points.count == 4 else { return false }
        let q = ordered(points)
        return q.indices.allSatisfy { i in
            let (a, b, c) = (q[i], q[(i + 1) % 4], q[(i + 2) % 4])
            let side = hypot(b.x - a.x, b.y - a.y)
            let turn = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
            return side >= leastSide && turn / side >= leastSide / 2  // c's distance from the side
        }
    }

    static func keptInside(_ points: [ScanPoint], width: Int, height: Int) -> [ScanPoint] {
        points.map {
            ScanPoint(
                x: min(Double(width), max(0, $0.x)), y: min(Double(height), max(0, $0.y)))
        }
    }

    // All moved together, keeping their shape at the picture's edges.
    static func movedTogether(
        _ points: [ScanPoint], by d: ScanPoint, width: Int, height: Int
    ) -> [ScanPoint] {
        func shift(_ by: Double, _ values: [Double], _ most: Int) -> Double {
            guard let low = values.min(), let high = values.max() else { return 0 }
            return min(Double(most) - high, max(-low, by))
        }
        let dx = shift(d.x, points.map(\.x), width)
        let dy = shift(d.y, points.map(\.y), height)
        return points.map { ScanPoint(x: $0.x + dx, y: $0.y + dy) }
    }
}
