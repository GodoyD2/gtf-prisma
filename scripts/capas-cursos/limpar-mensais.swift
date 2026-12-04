// Tira do recorte das Aulas Mensais o pedaço do calendário que ficou grudado no alto da cabeça, à direita.
// Uso: limpar entrada.png saida.png
import AppKit
import CoreGraphics

let args = CommandLine.arguments
guard let src = NSImage(contentsOfFile: args[1]),
      let cg = src.cgImage(forProposedRect: nil, context: nil, hints: nil) else { fatalError("não li") }
let w = cg.width, h = cg.height
let cs = CGColorSpace(name: CGColorSpace.sRGB)!
let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: cs,
                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
let px = ctx.data!.assumingMemoryBound(to: UInt8.self)

// Contorno direito da cabeça (x máximo por linha), em pixels da imagem de 648 x 848, origem no alto.
let contorno: [(Double, Double)] = [(240, 447), (293, 447), (317, 457), (337, 462), (360, 463), (430, 465)]
func xMax(_ y: Double) -> Double? {
    guard y >= contorno.first!.0, y <= contorno.last!.0 else { return nil }
    for i in 1..<contorno.count where y <= contorno[i].0 {
        let (y0, x0) = contorno[i - 1], (y1, x1) = contorno[i]
        return x0 + (x1 - x0) * (y - y0) / max(1, y1 - y0)
    }
    return nil
}

var apagados = 0
for y in 0..<h {
    for x in 0..<w {
        let i = (y * w + x) * 4
        let a = Double(px[i + 3])
        if a == 0 { continue }
        var k = 1.0
        if let m = xMax(Double(y)) { k = min(1, max(0, (m + 2 - Double(x)) / 2)) }
        // A faixa vermelha do calendário em cima do cabelo.
        if x >= 395, x <= 470, y >= 255, y <= 300 {
            let r = Double(px[i]) / a * 255, g = Double(px[i + 1]) / a * 255, b = Double(px[i + 2]) / a * 255
            // Vira cabelo (castanho escuro) em vez de buraco.
            if r > 90, r > 1.6 * g, r > 1.6 * b {
                let cor: [Double] = [58, 44, 38]
                for c in 0..<3 { px[i + c] = UInt8((cor[c] * a / 255).rounded()) }
            }
        }
        if k < 1 {
            for c in 0..<4 { px[i + c] = UInt8((Double(px[i + c]) * k).rounded()) }
            apagados += 1
        }
    }
}
let out = ctx.makeImage()!
let rep = NSBitmapImageRep(cgImage: out)
try rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: args[2]))
print("ok, \(apagados) pixels mexidos")
