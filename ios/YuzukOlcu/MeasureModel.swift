import Foundation
import Combine

struct MeasureResult {
    let finger: Finger
    let source: DepthSource
    let baseWidthMM: Float
    let knuckleWidthMM: Float?
    let spreadMM: Float          // kareler arası saçılma (MAD × 1,48)
    let uncertaintyMM: Float     // genişlik için tahmini hata
    let frames: Int
    let totalFrames: Int
    let distanceMM: Float
    let sharpRatio: Float
    let depthSize: CGSize
    let videoSize: CGSize

    var baseCirc: Float { RingSize.circumference(width: baseWidthMM) }
    var knuckleCirc: Float? { knuckleWidthMM.map { RingSize.circumference(width: $0) } }
    var recommendedCirc: Float { RingSize.recommendedCircumference(base: baseCirc, knuckle: knuckleCirc) }
    var consistent: Bool { spreadMM < 0.6 }
}

final class MeasureModel: ObservableObject {
    enum Phase { case intro, camera, result }

    @Published var phase: Phase = .intro
    @Published var finger: Finger = .ring
    @Published var analysis = FrameAnalysis()
    @Published var capturing = false
    @Published var progress: Double = 0
    @Published var result: MeasureResult?
    @Published var failMessage: String?
    @Published var source: DepthSource = .none
    @Published var cameraError: String?

    let camera = CameraManager()
    private let measurer = FingerMeasurer()

    // Bunlar yalnız kamera kuyruğunda kullanılır.
    private var qFinger: Finger = .ring
    private var qCapturing = false
    private var qFrames = 0
    private var qBase: [Float] = []
    private var qKnuckle: [Float] = []
    private var qDist: [Float] = []
    private var qSharp = 0
    private var qLines = 0
    private let targetValid = 40
    private let maxFrames = 90

    init() {
        camera.onFrame = { [weak self] s in self?.handle(s) }
        camera.onConfigured = { [weak self] src, err in
            self?.source = src
            self?.cameraError = err
        }
    }

    func openCamera() {
        failMessage = nil
        phase = .camera
        let f = finger
        camera.queue.async { self.qFinger = f }
        camera.start()
    }

    func closeCamera() {
        camera.stop()
        capturing = false
        phase = .intro
    }

    func selectFinger(_ f: Finger) {
        finger = f
        camera.queue.async { self.qFinger = f }
    }

    func startCapture() {
        guard !capturing else { return }
        failMessage = nil
        capturing = true
        progress = 0
        let f = finger
        camera.queue.async {
            self.qFinger = f
            self.qFrames = 0
            self.qBase = []; self.qKnuckle = []; self.qDist = []
            self.qSharp = 0; self.qLines = 0
            self.qCapturing = true
        }
    }

    func measureAgain() {
        result = nil
        phase = .camera
        camera.start()
    }

    private func handle(_ s: FrameSample) {
        let a = measurer.analyze(s, finger: qFinger)
        var finished: MeasureResult?
        var fail: String?
        var prog: Double = 0
        if qCapturing {
            qFrames += 1
            if let b = a.baseWidthMM {
                qBase.append(b)
                if let k = a.knuckleWidthMM { qKnuckle.append(k) }
                if let z = a.distanceMM { qDist.append(z) }
                qSharp += a.baseLines.filter { $0.sharpEdges }.count
                qLines += a.baseLines.count
            }
            prog = Double(qBase.count) / Double(targetValid)
            if qBase.count >= targetValid || qFrames >= maxFrames {
                qCapturing = false
                if qBase.count >= 12, let m = median(qBase) {
                    let mad = median(qBase.map { abs($0 - m) }) ?? 0
                    let spread = mad * 1.4826
                    // Rastgele hata + LiDAR uzaklık hatası (~%1) için pay.
                    let unc = spread / Float(qBase.count).squareRoot() + 0.01 * m + 0.05
                    finished = MeasureResult(
                        finger: qFinger, source: camera.source, baseWidthMM: m,
                        knuckleWidthMM: qKnuckle.count >= 8 ? median(qKnuckle) : nil,
                        spreadMM: spread, uncertaintyMM: unc, frames: qBase.count, totalFrames: qFrames,
                        distanceMM: median(qDist) ?? 0,
                        sharpRatio: qLines > 0 ? Float(qSharp) / Float(qLines) : 0,
                        depthSize: camera.depthSize, videoSize: camera.videoSize)
                } else {
                    fail = "Parmak yeterince net ölçülemedi. Parmaklarınızı iyice açın, elinizi 20–35 cm uzakta tutun ve arkasında en az yarım metre boşluk olsun."
                }
            }
        }
        DispatchQueue.main.async {
            self.analysis = a
            if self.capturing { self.progress = min(1, prog) }
            if let r = finished {
                self.capturing = false
                self.result = r
                self.phase = .result
                self.camera.stop()
            } else if let f = fail {
                self.capturing = false
                self.failMessage = f
            }
        }
    }
}
