// Any JSON value, decoded without a schema. Stored progress and network rows are untrusted, so
// ProgressRules reads them through this and keeps only what is well formed, exactly as
// progress.ts does with `unknown` (a malformed file starts fresh instead of failing to decode).
import Foundation

enum JSONValue: Decodable, Equatable, Sendable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() {
            self = .null
        } else if let b = try? c.decode(Bool.self) {
            self = .bool(b)
        } else if let n = try? c.decode(Double.self) {
            self = .number(n)
        } else if let s = try? c.decode(String.self) {
            self = .string(s)
        } else if let a = try? c.decode([JSONValue].self) {
            self = .array(a)
        } else {
            self = .object(try c.decode([String: JSONValue].self))
        }
    }

    static func parse(_ raw: String) -> JSONValue? {
        guard let data = raw.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(JSONValue.self, from: data)
    }

    var string: String? {
        if case .string(let s) = self { return s }
        return nil
    }

    var number: Double? {
        if case .number(let n) = self { return n }
        return nil
    }

    var bool: Bool? {
        if case .bool(let b) = self { return b }
        return nil
    }

    // A plain object (JS: truthy, typeof "object", not an array).
    var object: [String: JSONValue]? {
        if case .object(let o) = self { return o }
        return nil
    }

    // JS `Number.isInteger(v)`, as an Int.
    var integer: Int? {
        guard let n = number, n.isFinite, n.rounded() == n, abs(n) < 9e15 else { return nil }
        return Int(n)
    }

    subscript(key: String) -> JSONValue? { object?[key] }
}
