import SwiftUI
import AVFoundation
import UIKit

/// Kamera görüntüsü + üzerine çizilen ölçü çizgileri.
final class PreviewUIView: UIView {
    override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
    var previewLayer: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
    private let baseLayer = CAShapeLayer()
    private let knuckleLayer = CAShapeLayer()

    override init(frame: CGRect) {
        super.init(frame: frame)
        previewLayer.videoGravity = .resizeAspectFill
        for (l, c) in [(baseLayer, UIColor(red: 0.85, green: 0.72, blue: 0.38, alpha: 1)),
                       (knuckleLayer, UIColor(white: 1, alpha: 0.55))] {
            l.strokeColor = c.cgColor
            l.lineWidth = 3
            l.lineCap = .round
            l.fillColor = nil
            layer.addSublayer(l)
        }
    }
    required init?(coder: NSCoder) { fatalError() }

    override func layoutSubviews() {
        super.layoutSubviews()
        baseLayer.frame = bounds
        knuckleLayer.frame = bounds
        if let c = previewLayer.connection {
            if #available(iOS 17.0, *) {
                if c.isVideoRotationAngleSupported(90) { c.videoRotationAngle = 90 }
            } else if c.isVideoOrientationSupported {
                c.videoOrientation = .portrait
            }
        }
    }

    func show(_ a: FrameAnalysis) {
        setNeedsLayout()
        baseLayer.path = path(a.baseLines, a)
        knuckleLayer.path = path(a.knuckleLines, a)
    }

    private func path(_ lines: [LineResult], _ a: FrameAnalysis) -> CGPath? {
        guard !lines.isEmpty else { return nil }
        let p = UIBezierPath()
        for l in lines {
            let pa = previewLayer.layerPointConverted(fromCaptureDevicePoint: CGPoint(x: CGFloat(l.a.x / a.videoW), y: CGFloat(l.a.y / a.videoH)))
            let pb = previewLayer.layerPointConverted(fromCaptureDevicePoint: CGPoint(x: CGFloat(l.b.x / a.videoW), y: CGFloat(l.b.y / a.videoH)))
            p.move(to: pa)
            p.addLine(to: pb)
        }
        return p.cgPath
    }
}

struct CameraPreview: UIViewRepresentable {
    let session: AVCaptureSession
    let analysis: FrameAnalysis

    func makeUIView(context: Context) -> PreviewUIView {
        let v = PreviewUIView()
        v.previewLayer.session = session
        return v
    }

    func updateUIView(_ v: PreviewUIView, context: Context) {
        v.show(analysis)
    }
}
