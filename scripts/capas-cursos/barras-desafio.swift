// Tira do recorte do Desafio as barras do gráfico que ficavam na frente da camiseta. A capa sai em preto e branco,
// então o trabalho é na luminância: em cada linha abaixo do pescoço, uma abertura e um fechamento horizontais (janela
// mais larga que uma barra) apagam as faixas verticais claras e escuras estreitas, e o pixel vira o cinza que sobra.
// Uso: barras entrada.png saida.png [y inicial] [janela]
import AppKit
import CoreGraphics

let args = CommandLine.arguments
guard let src = NSImage(contentsOfFile: args[1]),
      let cg = src.cgImage(forProposedRect: nil, context: nil, hints: nil) else { fatalError("não li") }
let y0 = args.count > 3 ? Int(args[3])! : 600
let jan = args.count > 4 ? Int(args[4])! : 24 // meia janela
let w = cg.width, h = cg.height
let cs = CGColorSpace(name: CGColorSpace.sRGB)!
let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: cs,
                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
let px = ctx.data!.assumingMemoryBound(to: UInt8.self)

func lum(_ x: Int, _ y: Int) -> Double? {
    let i = (y * w + x) * 4
    let a = Double(px[i + 3])
    if a < 128 { return nil }
    let r = Double(px[i]) / a * 255, g = Double(px[i + 1]) / a * 255, b = Double(px[i + 2]) / a * 255
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
func filtro(_ v: [Double?], _ f: (Double, Double) -> Double) -> [Double?] {
    (0..<v.count).map { x in
        guard v[x] != nil else { return nil }
        var m: Double? = nil
        for k in max(0, x - jan)...min(v.count - 1, x + jan) { if let a = v[k] { m = m.map { f($0, a) } ?? a } }
        return m
    }
}

// Antes: a barra alta do lado direito ficava na frente do ombro. Abaixo de yE, à direita do eixo do corpo (cx + d),
// o ombro direito vira o espelho do esquerdo, que está limpo, com uma faixa de 24 px de transição.
let yE = 560, cx = 330, d = 96
for y in yE..<h {
    for x in (cx + d)..<w {
        let xe = 2 * cx - x
        guard xe >= 0 else { for k in 0..<4 { px[(y * w + x) * 4 + k] = 0 }; continue }
        let t = min(1, Double(x - cx - d) / 24) * min(1, Double(y - yE) / 24)
        let i = (y * w + x) * 4, ie = (y * w + xe) * 4
        for k in 0..<4 { px[i + k] = UInt8((Double(px[i + k]) * (1 - t) + Double(px[ie + k]) * t).rounded()) }
    }
}

var mexidos = 0
for y in y0..<h {
    let l = (0..<w).map { lum($0, y) }
    let aberto = filtro(filtro(l, min), max)          // sem as faixas claras
    let limpo = filtro(filtro(aberto, max), min)      // e sem as escuras
    let peso = min(1, Double(y - y0) / 20)             // entra aos poucos, para não marcar uma linha
    for x in 0..<w {
        guard let a0 = l[x], let c = limpo[x], abs(c - a0) > 6 else { continue }
        let i = (y * w + x) * 4
        let a = Double(px[i + 3])
        let r = Double(px[i]) / a * 255, g = Double(px[i + 1]) / a * 255, b = Double(px[i + 2]) / a * 255
        let novo = [r, g, b].map { $0 + (c - $0) * peso }
        for k in 0..<3 { px[i + k] = UInt8(min(255, max(0, (novo[k] * a / 255).rounded()))) }
        mexidos += 1
    }
}
let rep = NSBitmapImageRep(cgImage: ctx.makeImage()!)
try rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: args[2]))
print("ok, \(mexidos) pixels refeitos")
