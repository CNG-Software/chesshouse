// Arithmetic on whole rows of numbers, for the diagram reader (BoardFinder, BoardReader,
// TileNet). On Apple's systems each function is one Accelerate call, which runs at full speed in
// a Debug build too, where a plain Swift loop is ten times slower or worse. Elsewhere (the unit
// tests on Linux) the plain loop below it gives the same numbers.
//
// Everything works on `n` numbers from each pointer. `out` may be the same pointer as an input,
// never a shifted one.
import Foundation

#if canImport(Accelerate)
    import Accelerate
#endif

typealias Numbers = UnsafePointer<Double>
typealias Room = UnsafeMutablePointer<Double>

enum Vec {
    // a * ka + b * kb
    static func mix(_ a: Numbers, _ ka: Double, _ b: Numbers, _ kb: Double, _ out: Room, _ n: Int) {
        #if canImport(Accelerate)
            withUnsafePointer(to: ka) { ka in
                withUnsafePointer(to: kb) { kb in
                    vDSP_vsmsmaD(a, 1, ka, b, 1, kb, out, 1, vDSP_Length(n))
                }
            }
        #else
            times(n) { out[$0] = a[$0] * ka + b[$0] * kb }
        #endif
    }

    // a * x + b * y
    static func blend(
        _ a: Numbers, _ x: Numbers, _ b: Numbers, _ y: Numbers, _ out: Room, _ n: Int
    ) {
        #if canImport(Accelerate)
            vDSP_vmmaD(a, 1, x, 1, b, 1, y, 1, out, 1, vDSP_Length(n))
        #else
            times(n) { out[$0] = a[$0] * x[$0] + b[$0] * y[$0] }
        #endif
    }

    static func add(_ a: Numbers, _ b: Numbers, _ out: Room, _ n: Int) {
        #if canImport(Accelerate)
            vDSP_vaddD(a, 1, b, 1, out, 1, vDSP_Length(n))
        #else
            times(n) { out[$0] = a[$0] + b[$0] }
        #endif
    }

    static func subtract(_ a: Numbers, _ b: Numbers, _ out: Room, _ n: Int) {
        #if canImport(Accelerate)
            vDSP_vsubD(b, 1, a, 1, out, 1, vDSP_Length(n))  // Accelerate takes them reversed
        #else
            times(n) { out[$0] = a[$0] - b[$0] }
        #endif
    }

    static func divide(_ a: Numbers, _ b: Numbers, _ out: Room, _ n: Int) {
        #if canImport(Accelerate)
            vDSP_vdivD(b, 1, a, 1, out, 1, vDSP_Length(n))  // reversed too
        #else
            times(n) { out[$0] = a[$0] / b[$0] }
        #endif
    }

    static func add(_ a: Numbers, _ k: Double, _ out: Room, _ n: Int) {
        #if canImport(Accelerate)
            withUnsafePointer(to: k) { vDSP_vsaddD(a, 1, $0, out, 1, vDSP_Length(n)) }
        #else
            times(n) { out[$0] = a[$0] + k }
        #endif
    }

    static func scale(_ a: Numbers, _ k: Double, _ out: Room, _ n: Int) {
        #if canImport(Accelerate)
            withUnsafePointer(to: k) { vDSP_vsmulD(a, 1, $0, out, 1, vDSP_Length(n)) }
        #else
            times(n) { out[$0] = a[$0] * k }
        #endif
    }

    static func divide(_ a: Numbers, _ k: Double, _ out: Room, _ n: Int) {
        #if canImport(Accelerate)
            withUnsafePointer(to: k) { vDSP_vsdivD(a, 1, $0, out, 1, vDSP_Length(n)) }
        #else
            times(n) { out[$0] = a[$0] / k }
        #endif
    }

    static func clip(_ a: Numbers, _ low: Double, _ high: Double, _ out: Room, _ n: Int) {
        #if canImport(Accelerate)
            withUnsafePointer(to: low) { low in
                withUnsafePointer(to: high) { high in
                    vDSP_vclipD(a, 1, low, high, out, 1, vDSP_Length(n))
                }
            }
        #else
            times(n) { out[$0] = min(high, max(low, a[$0])) }
        #endif
    }

    // `k` where a >= limit, -k elsewhere.
    static func side(_ a: Numbers, of limit: Double, _ k: Double, _ out: Room, _ n: Int) {
        #if canImport(Accelerate)
            withUnsafePointer(to: limit) { limit in
                withUnsafePointer(to: k) { vDSP_vlimD(a, 1, limit, $0, out, 1, vDSP_Length(n)) }
            }
        #else
            times(n) { out[$0] = a[$0] >= limit ? k : -k }
        #endif
    }

    // The part after the point, of numbers from 0.
    static func fraction(_ a: Numbers, _ out: Room, _ n: Int) {
        #if canImport(Accelerate)
            vDSP_vfracD(a, 1, out, 1, vDSP_Length(n))
        #else
            times(n) { out[$0] = a[$0] - a[$0].rounded(.down) }
        #endif
    }

    static func fill(_ out: Room, _ k: Double, _ n: Int) {
        #if canImport(Accelerate)
            withUnsafePointer(to: k) { vDSP_vfillD($0, out, 1, vDSP_Length(n)) }
        #else
            times(n) { out[$0] = k }
        #endif
    }

    // table[index], the indexes being whole numbers inside the table.
    static func pick(_ table: Numbers, _ index: Numbers, _ out: Room, _ n: Int) {
        #if canImport(Accelerate)
            vDSP_vindexD(table, index, 1, out, 1, vDSP_Length(n))
        #else
            times(n) { out[$0] = table[Int(index[$0])] }
        #endif
    }

    static func sum(_ a: Numbers, _ n: Int) -> Double {
        var total = 0.0
        #if canImport(Accelerate)
            vDSP_sveD(a, 1, &total, vDSP_Length(n))
        #else
            times(n) { total += a[$0] }
        #endif
        return total
    }

    static func widen(_ a: UnsafePointer<Float>, _ out: Room, _ n: Int) {
        #if canImport(Accelerate)
            vDSP_vspdp(a, 1, out, 1, vDSP_Length(n))
        #else
            times(n) { out[$0] = Double(a[$0]) }
        #endif
    }

    static func narrow(_ a: Numbers, _ out: UnsafeMutablePointer<Float>, _ n: Int) {
        #if canImport(Accelerate)
            vDSP_vdpsp(a, 1, out, 1, vDSP_Length(n))
        #else
            times(n) { out[$0] = Float(a[$0]) }
        #endif
    }

    // Each number as a Float keeps it: what storing it in the website's Float32Array does.
    static func roundToFloat(_ a: Room, _ n: Int) {
        withUnsafeTemporaryAllocation(of: Float.self, capacity: max(1, min(n, 4096))) { some in
            guard let floats = some.baseAddress else { return }
            var at = 0
            while at < n {
                let count = min(some.count, n - at)
                narrow(a + at, floats, count)
                widen(floats, a + at, count)
                at += count
            }
        }
    }

    // `a` has `rows` rows of `columns`; `out` gets `columns` rows of `rows`.
    static func transpose(_ a: Numbers, rows: Int, columns: Int, _ out: Room) {
        #if canImport(Accelerate)
            vDSP_mtransD(a, 1, out, 1, vDSP_Length(columns), vDSP_Length(rows))
        #else
            times(rows) { r in times(columns) { c in out[c * rows + r] = a[r * columns + c] } }
        #endif
    }

    // The matrix product of a (rows x inner) and b (inner x columns).
    static func product(
        _ a: Numbers, _ b: Numbers, _ out: Room, rows: Int, inner: Int, columns: Int
    ) {
        #if canImport(Accelerate)
            vDSP_mmulD(
                a, 1, b, 1, out, 1, vDSP_Length(rows), vDSP_Length(columns), vDSP_Length(inner))
        #else
            times(rows) { r in
                let row = out + r * columns
                memset(row, 0, columns * MemoryLayout.stride(ofValue: row[0]))
                times(inner) { i in
                    let k = a[r * inner + i]
                    if k == 0 { return }  // the finder's weights are mostly zeros
                    let from = b + i * columns
                    times(columns) { row[$0] += k * from[$0] }
                }
            }
        #endif
    }

    // MARK: The networks' numbers, which are Floats

    static func product(
        _ a: UnsafePointer<Float>, _ b: UnsafePointer<Float>, _ out: UnsafeMutablePointer<Float>,
        rows: Int, inner: Int, columns: Int
    ) {
        #if canImport(Accelerate)
            vDSP_mmul(
                a, 1, b, 1, out, 1, vDSP_Length(rows), vDSP_Length(columns), vDSP_Length(inner))
        #else
            times(rows) { r in
                let row = out + r * columns
                memset(row, 0, columns * MemoryLayout.stride(ofValue: row[0]))
                times(inner) { i in
                    let k = a[r * inner + i]
                    let from = b + i * columns
                    times(columns) { row[$0] += k * from[$0] }
                }
            }
        #endif
    }

    static func add(
        _ a: UnsafePointer<Float>, _ k: Float, _ out: UnsafeMutablePointer<Float>, _ n: Int
    ) {
        #if canImport(Accelerate)
            withUnsafePointer(to: k) { vDSP_vsadd(a, 1, $0, out, 1, vDSP_Length(n)) }
        #else
            times(n) { out[$0] = a[$0] + k }
        #endif
    }

    static func larger(
        _ a: UnsafePointer<Float>, _ b: UnsafePointer<Float>, _ out: UnsafeMutablePointer<Float>,
        _ n: Int
    ) {
        #if canImport(Accelerate)
            vDSP_vmax(a, 1, b, 1, out, 1, vDSP_Length(n))
        #else
            times(n) { out[$0] = max(a[$0], b[$0]) }
        #endif
    }

    // max(0, a), reading every `from`th number and writing every `to`th.
    static func positive(
        _ a: UnsafePointer<Float>, every from: Int = 1, _ out: UnsafeMutablePointer<Float>,
        every to: Int = 1, _ n: Int
    ) {
        #if canImport(Accelerate)
            var zero: Float = 0
            vDSP_vthr(a, from, &zero, out, to, vDSP_Length(n))
        #else
            times(n) { out[$0 * to] = max(0, a[$0 * from]) }
        #endif
    }
}

// A block of memory for `count` numbers, zero at first, freed with its owner.
final class Scratch<Number> where Number: BinaryFloatingPoint {
    let at: UnsafeMutablePointer<Number>
    let count: Int

    init(_ count: Int) {
        self.count = count
        at = .allocate(capacity: max(1, count))
        clear()
    }

    deinit { at.deallocate() }

    // As bytes: filling with a number goes through each of them in a Debug build.
    func clear() { memset(at, 0, max(1, count) * MemoryLayout<Number>.stride) }
}

// Calls `body` with 0 ..< n. A `for` over a range is slow in a Debug build, and the inner loops
// here run hundreds of thousands of times a picture.
@inline(__always)
func times(_ n: Int, _ body: (Int) -> Void) {
    var i = 0
    while i < n {
        body(i)
        i += 1
    }
}
