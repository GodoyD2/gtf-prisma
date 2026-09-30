// Refaz a capa do documento de trade idea a partir do vídeo da marca.
//
//   ffmpeg -ss 4 -i app/midia/hero.mp4 -frames:v 1 -vf "crop=1920:1440:640:0" -q:v 2 /tmp/arte.jpg
//   swift scripts/capa-trade-idea.swift /tmp/arte.jpg app/img/trade-ideas/capa-prisma.jpg
//
// Fundo marinho, brilho no canto, arte do prisma à direita e o véu que a funde
// no fundo, tudo numa imagem só: a versão com mask-image no CSS saía com emenda
// visível no PDF do Chrome.
import AppKit
import CoreGraphics

let args = CommandLine.arguments
guard args.count == 3, let arte = NSImage(contentsOfFile: args[1]) else { print("uso: compor-capa <arte> <saida.jpg>"); exit(1) }
let W = 2560, H = 1440
let cs = CGColorSpace(name: CGColorSpace.sRGB)!
let ctx = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: 0, space: cs,
                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
func cor(_ hex: Int, _ a: CGFloat = 1) -> CGColor {
  CGColor(srgbRed: CGFloat((hex >> 16) & 255) / 255, green: CGFloat((hex >> 8) & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: a)
}
ctx.setFillColor(cor(0x05070f)); ctx.fill(CGRect(x: 0, y: 0, width: W, height: H))
// Origem do Core Graphics é embaixo à esquerda: o brilho nasce no canto inferior esquerdo.
let brilho = CGGradient(colorsSpace: cs, colors: [cor(0x131a36), cor(0x05070f)] as CFArray, locations: [0, 1])!
ctx.drawRadialGradient(brilho, startCenter: .zero, startRadius: 0, endCenter: .zero, endRadius: 1900, options: [])
var caixa = CGRect(origin: .zero, size: arte.size)
let cg = arte.cgImage(forProposedRect: &caixa, context: nil, hints: nil)!
let largura = CGFloat(H) * CGFloat(cg.width) / CGFloat(cg.height)
let destino = CGRect(x: CGFloat(W) - largura, y: 0, width: largura, height: CGFloat(H))
ctx.draw(cg, in: destino)
ctx.setFillColor(cor(0x000000, 0.12)); ctx.fill(destino)
let veu = CGGradient(colorsSpace: cs,
  colors: [cor(0x05070f, 1), cor(0x05070f, 1), cor(0x05070f, 0.82), cor(0x05070f, 0.4), cor(0x05070f, 0)] as CFArray,
  locations: [0, 0.30, 0.49, 0.61, 0.73])!
ctx.drawLinearGradient(veu, start: .zero, end: CGPoint(x: CGFloat(W), y: 0), options: [])
let rep = NSBitmapImageRep(cgImage: ctx.makeImage()!)
try! rep.representation(using: .jpeg, properties: [.compressionFactor: 0.82])!.write(to: URL(fileURLWithPath: args[2]))
print("capa composta: \(W)x\(H)")
