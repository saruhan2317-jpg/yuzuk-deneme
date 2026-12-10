import Vision
import CoreVideo
import simd

enum Finger: String, CaseIterable, Identifiable {
    case index, middle, ring, little
    var id: String { rawValue }
    var title: String {
        switch self {
        case .index: return "İşaret"
        case .middle: return "Orta"
        case .ring: return "Yüzük"
        case .little: return "Serçe"
        }
    }
    var joints: (VNHumanHandPoseObservation.JointName, VNHumanHandPoseObservation.JointName) {
        switch self {
        case .index: return (.indexMCP, .indexPIP)
        case .middle: return (.middleMCP, .middlePIP)
        case .ring: return (.ringMCP, .ringPIP)
        case .little: return (.littleMCP, .littlePIP)
        }
    }
}

/// Parmağın üzerinde, parmağa dik bir ölçü çizgisi.
struct LineResult {
    let a: SIMD2<Float>      // sol kenar (görüntü pikseli)
    let b: SIMD2<Float>      // sağ kenar
    let widthPx: Float
    let widthMM: Float
    let zMM: Float           // parmak yüzeyine uzaklık
    let sharpEdges: Bool     // iki kenar da görüntüde net bulundu mu
}

struct FrameAnalysis {
    var handFound = false
    var hint = "Elinizi kameraya gösterin"
    var distanceMM: Float?
    var baseLines: [LineResult] = []
    var knuckleLines: [LineResult] = []
    var baseWidthMM: Float?
    var knuckleWidthMM: Float?
    var videoW: Float = 1
    var videoH: Float = 1
    var ok: Bool { baseWidthMM != nil }
}

func median(_ v: [Float]) -> Float? {
    guard !v.isEmpty else { return nil }
    let s = v.sorted()
    let m = s.count / 2
    return s.count % 2 == 1 ? s[m] : (s[m - 1] + s[m]) / 2
}

/// Parlaklık (Y) düzlemine okuma erişimi.
private struct Luma {
    let w: Int, h: Int, bpr: Int
    let base: UnsafeRawPointer
    @inline(__always) func px(_ x: Int, _ y: Int) -> Float {
        let xx = min(max(x, 0), w - 1), yy = min(max(y, 0), h - 1)
        return Float(base.load(fromByteOffset: yy * bpr + xx, as: UInt8.self))
    }
    func at(_ p: SIMD2<Float>) -> Float {
        let x0 = Int(floor(p.x)), y0 = Int(floor(p.y))
        let fx = p.x - Float(x0), fy = p.y - Float(y0)
        let a = px(x0, y0) * (1 - fx) + px(x0 + 1, y0) * fx
        let b = px(x0, y0 + 1) * (1 - fx) + px(x0 + 1, y0 + 1) * fx
        return a * (1 - fy) + b * fy
    }
}

/// Derinlik haritasına okuma erişimi (metre).
private struct Depth {
    let w: Int, h: Int, bpr: Int
    let base: UnsafeRawPointer
    @inline(__always) func at(_ x: Int, _ y: Int) -> Float {
        guard x >= 0, y >= 0, x < w, y < h else { return .nan }
        return base.load(fromByteOffset: y * bpr + x * 4, as: Float32.self)
    }
}

/// Bir karede parmağı bulur ve genişliğini milimetre cinsinden ölçer.
///
/// Yöntem: Vision ile eklem noktaları -> parmağa dik çizgiler -> derinlik haritasında
/// parmağın arka plandan ayrıldığı yer (kaba kenar) -> tam çözünürlüklü görüntüde en güçlü
/// parlaklık geçişi (ince kenar). Piksel genişliği, LiDAR uzaklığı ve odak uzaklığıyla mm'ye çevrilir.
final class FingerMeasurer {
    private let request: VNDetectHumanHandPoseRequest = {
        let r = VNDetectHumanHandPoseRequest()
        r.maximumHandCount = 1
        return r
    }()

    func analyze(_ s: FrameSample, finger: Finger) -> FrameAnalysis {
        var out = FrameAnalysis()
        out.videoW = Float(CVPixelBufferGetWidth(s.video))
        out.videoH = Float(CVPixelBufferGetHeight(s.video))

        let handler = VNImageRequestHandler(cvPixelBuffer: s.video, orientation: .up, options: [:])
        do { try handler.perform([request]) } catch { return out }
        guard let obs = request.results?.first else { return out }
        let (j1, j2) = finger.joints
        guard let p1 = try? obs.recognizedPoint(j1), let p2 = try? obs.recognizedPoint(j2),
              p1.confidence > 0.3, p2.confidence > 0.3 else {
            out.hint = "Parmağınız tam görünmüyor"
            return out
        }
        out.handFound = true

        let W = out.videoW, H = out.videoH
        let mcp = SIMD2<Float>(Float(p1.location.x) * W, Float(1 - p1.location.y) * H)
        let pip = SIMD2<Float>(Float(p2.location.x) * W, Float(1 - p2.location.y) * H)
        let seg = pip - mcp
        let segLen = simd_length(seg)
        guard segLen > 20 else { out.hint = "Elinizi biraz yaklaştırın"; return out }
        let d = seg / segLen
        let n = SIMD2<Float>(-d.y, d.x)

        CVPixelBufferLockBaseAddress(s.video, .readOnly)
        CVPixelBufferLockBaseAddress(s.depth, .readOnly)
        defer {
            CVPixelBufferUnlockBaseAddress(s.depth, .readOnly)
            CVPixelBufferUnlockBaseAddress(s.video, .readOnly)
        }
        guard let yBase = CVPixelBufferGetBaseAddressOfPlane(s.video, 0),
              let dBase = CVPixelBufferGetBaseAddress(s.depth) else { return out }
        let luma = Luma(w: CVPixelBufferGetWidthOfPlane(s.video, 0), h: CVPixelBufferGetHeightOfPlane(s.video, 0),
                        bpr: CVPixelBufferGetBytesPerRowOfPlane(s.video, 0), base: UnsafeRawPointer(yBase))
        let depth = Depth(w: CVPixelBufferGetWidth(s.depth), h: CVPixelBufferGetHeight(s.depth),
                          bpr: CVPixelBufferGetBytesPerRow(s.depth), base: UnsafeRawPointer(dBase))

        // Yüzüğün oturduğu yer: parmak kökü ile ilk boğum arasının ortası.
        for t in stride(from: Float(0.30), through: 0.62, by: 0.08) {
            if let r = measureLine(at: mcp + seg * t, d: d, n: n, luma: luma, depth: depth, fx: s.fx) {
                out.baseLines.append(r)
            }
        }
        // Boğum (yüzüğün geçmesi gereken en kalın yer).
        for t in [Float(0.92), 0.97, 1.02] {
            if let r = measureLine(at: mcp + seg * t, d: d, n: n, luma: luma, depth: depth, fx: s.fx) {
                out.knuckleLines.append(r)
            }
        }

        out.distanceMM = median(out.baseLines.map { $0.zMM }) ?? depthMM(depth, at: mcp + seg * 0.45, videoW: W, videoH: H)
        if out.baseLines.count >= 3 { out.baseWidthMM = median(out.baseLines.map { $0.widthMM }) }
        if out.knuckleLines.count >= 2 { out.knuckleWidthMM = median(out.knuckleLines.map { $0.widthMM }) }

        if let z = out.distanceMM, z < 170 {
            out.hint = "Biraz uzaklaştırın"
        } else if let z = out.distanceMM, z > 450 {
            out.hint = "Biraz yaklaştırın"
        } else if out.baseWidthMM == nil {
            out.hint = "Parmaklarınızı açın, arkada boşluk olsun"
        } else {
            out.hint = "Hazır, sabit tutun"
        }
        return out
    }

    private func depthMM(_ depth: Depth, at p: SIMD2<Float>, videoW: Float, videoH: Float) -> Float? {
        let sx = Float(depth.w) / videoW, sy = Float(depth.h) / videoH
        let cx = Int(p.x * sx), cy = Int(p.y * sy)
        var v: [Float] = []
        for dy in -1...1 { for dx in -1...1 {
            let z = depth.at(cx + dx, cy + dy)
            if z.isFinite && z > 0.05 { v.append(z * 1000) }
        } }
        return v.count >= 5 ? median(v) : nil
    }

    private func measureLine(at P: SIMD2<Float>, d: SIMD2<Float>, n: SIMD2<Float>,
                             luma: Luma, depth: Depth, fx: Float) -> LineResult? {
        let W = Float(luma.w), H = Float(luma.h)
        guard P.x > 8, P.y > 8, P.x < W - 8, P.y < H - 8 else { return nil }
        guard let z0 = depthMM(depth, at: P, videoW: W, videoH: H), z0 > 80, z0 < 800 else { return nil }
        let sx = Float(depth.w) / W, sy = Float(depth.h) / H
        let depthPx = 1 / sx                       // bir derinlik pikseli kaç görüntü pikseli
        let pxPerMM = fx / z0
        let maxT = 16 * pxPerMM                    // merkezden en fazla 16 mm

        // Parmak boyunca kısa bir şeritte ortalama parlaklık (gürültüyü azaltır).
        func strip(_ q: SIMD2<Float>) -> Float {
            var s: Float = 0
            for k in -3...3 { s += luma.at(q + d * (Float(k) * 1.5)) }
            return s / 7
        }

        func edge(_ sign: Float) -> (Float, Bool)? {
            var t: Float = 0, lastIn: Float = 0, outRun: Float = 0
            while t < maxT {
                let q = P + n * (t * sign)
                let z = depth.at(Int(q.x * sx), Int(q.y * sy)) * 1000
                if z.isFinite && z > 0 && abs(z - z0) < 25 {
                    lastIn = t; outRun = 0
                } else {
                    outRun += 1
                    if outRun > 2.5 * depthPx { break }
                }
                t += 1
            }
            if t >= maxT { return nil }            // komşu parmağa değiyor olabilir
            let coarse = lastIn + 0.5 * depthPx
            var best = coarse, bestG: Float = 0
            var tt = max(2, coarse - 2.5 * depthPx)
            let end = coarse + 2.5 * depthPx
            while tt <= end {
                let g = abs(strip(P + n * ((tt + 1.5) * sign)) - strip(P + n * ((tt - 1.5) * sign)))
                if g > bestG { bestG = g; best = tt }
                tt += 0.5
            }
            return bestG >= 6 ? (best, true) : (coarse, false)
        }

        guard let le = edge(-1), let re = edge(1) else { return nil }
        let l = le.0, r = re.0, ls = le.1, rs = re.1
        let px = l + r
        // Kenarlar parmak ekseninin olduğu derinlikte: yüzey + yarıçap.  w = px*(z0 + w/2)/fx
        let denom = 1 - px / (2 * fx)
        guard denom > 0.5 else { return nil }
        let w = px * z0 / fx / denom
        guard w > 9, w < 28 else { return nil }
        return LineResult(a: P - n * l, b: P + n * r, widthPx: px, widthMM: w, zMM: z0, sharpEdges: ls && rs)
    }
}
