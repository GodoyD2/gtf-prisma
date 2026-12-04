// Capa do Trading Floor Educação só com Corleta e Sanita (dono, 04/12/2026: "deixe apenas o sanita e o corleta um do
// lado do outro... os dois da esquerda"). O recorte automático junta o Sanita e o da direita numa pessoa só, então o
// corte é à mão: some tudo à direita do contorno do Sanita (cabeça, ombro, braço cruzado e tronco). A borda esquerda da
// imagem corta o ombro do Corleta; como a dupla vai para o meio da capa, essa borda some aos poucos (alfa de 0 a 1 nos
// primeiros 70 px), sem deixar um risco reto.
// Uso: dupla entrada.png saida.png   (o recorte dos três, 648 x 848)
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

// Contorno direito do Sanita: (y, x máximo), em pixels da imagem, origem no alto.
let contorno: [(Double, Double)] = [
    (0, 438), (480, 438), (495, 462), (508, 474), (530, 484), (565, 493), (605, 505), (640, 522), (668, 540),
    (695, 548), (722, 544), (742, 530), (760, 512), (800, 500), (848, 495),
]
func xMax(_ y: Double) -> Double {
    for i in 1..<contorno.count where y <= contorno[i].0 {
        let (y0, x0) = contorno[i - 1], (y1, x1) = contorno[i]
        return x0 + (x1 - x0) * (y - y0) / max(1, y1 - y0)
    }
    return contorno.last!.1
}

let esquerda = 70.0
for y in 0..<h {
    let m = xMax(Double(y))
    for x in 0..<w {
        let i = (y * w + x) * 4
        if px[i + 3] == 0 { continue }
        let k = min(1, max(0, (m + 1.5 - Double(x)) / 3)) * min(1, Double(x) / esquerda)
        if k < 1 { for c in 0..<4 { px[i + c] = UInt8((Double(px[i + c]) * k).rounded()) } }
    }
}
let rep = NSBitmapImageRep(cgImage: ctx.makeImage()!)
try rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: args[2]))
print("ok")
