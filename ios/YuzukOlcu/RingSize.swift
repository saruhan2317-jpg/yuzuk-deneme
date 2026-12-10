import Foundation

/// Parmak ölçüsünden yüzük numarası hesapları.
enum RingSize {
    /// Parmak genişliğinden çevre. Parmak kesiti tam daire değil, hafif yassı elips:
    /// ortalama çevre ≈ 3,08 × genişlik (Greiner 1991). Web sürümüyle aynı katsayı.
    static let widthToCircumference: Float = 3.08

    static func circumference(width: Float) -> Float { width * widthToCircumference }

    /// Türkiye ölçüsü: çevre (mm) − 40.
    static func tr(circumference c: Float) -> Float { c - 40 }

    /// ABD ölçüsü: iç çap (mm) = 11,63 + 0,8128 × ölçü.
    static func us(circumference c: Float) -> Float { (c / .pi - 11.63) / 0.8128 }

    /// Avrupa (ISO) ölçüsü: çevre mm.
    static func eu(circumference c: Float) -> Float { c }

    /// Yüzük kökte oturur ama boğumdan geçmelidir: boğum daha kalınsa ikisinin arasını öner.
    static func recommendedCircumference(base: Float, knuckle: Float?) -> Float {
        guard let k = knuckle, k > base else { return base }
        return base + (k - base) * 0.5
    }

    static func fmt(_ v: Float, _ digits: Int = 1) -> String {
        let f = NumberFormatter()
        f.locale = Locale(identifier: "tr_TR")
        f.minimumFractionDigits = digits
        f.maximumFractionDigits = digits
        return f.string(from: NSNumber(value: v)) ?? String(format: "%.\(digits)f", v)
    }
}
