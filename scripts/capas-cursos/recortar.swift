// Recorta as pessoas de uma imagem e grava um PNG com transparência.
// Uso: recortar entrada.jpg saida.png [pessoa|objeto|objeto@x,y|pessoas|misto@x,y]
//   pessoa      segmentação de pessoas (todas, sem separar)
//   objeto      todos os objetos em primeiro plano
//   objeto@x,y  só o objeto que passa pelo ponto (x, y) em fração da imagem, origem no alto à esquerda
//   pessoas     instâncias de pessoas (até 4)
//   misto@x,y   objeto@x,y multiplicado pela segmentação de pessoas
//   separar@x,y;x,y  todo o primeiro plano, só nas pessoas que passam pelos pontos (tira uma pessoa de um grupo)
import AppKit
import CoreImage
import Vision

let args = CommandLine.arguments
let entrada = URL(fileURLWithPath: args[1])
let saida = URL(fileURLWithPath: args[2])
let modoCompleto = args.count > 3 ? args[3] : "pessoa"
let partes = modoCompleto.split(separator: "@", maxSplits: 1).map(String.init)
let modo = partes[0]
// Um ou mais pontos, separados por ";": as instâncias que passam por eles.
var pontos: [(Double, Double)] = []
if partes.count > 1 {
    for p in partes[1].split(separator: ";") {
        let xy = p.split(separator: ",").compactMap { Double($0) }
        pontos.append((xy[0], xy[1]))
    }
}

guard let imagem = CIImage(contentsOf: entrada) else { fatalError("não li \(entrada.path)") }
let handler = VNImageRequestHandler(ciImage: imagem, options: [:])

func escalar(_ pb: CVPixelBuffer) -> CIImage {
    let m = CIImage(cvPixelBuffer: pb)
    return m.transformed(by: CGAffineTransform(scaleX: imagem.extent.width / m.extent.width, y: imagem.extent.height / m.extent.height))
}

func mascaraPessoa() throws -> CIImage {
    let req = VNGeneratePersonSegmentationRequest()
    req.qualityLevel = .accurate
    req.outputPixelFormat = kCVPixelFormatType_OneComponent8
    try handler.perform([req])
    guard let pb = req.results?.first?.pixelBuffer else { fatalError("sem pessoa") }
    return escalar(pb)
}

func instancias(_ obs: VNInstanceMaskObservation) -> IndexSet {
    guard !pontos.isEmpty else { return obs.allInstances }
    let pb = obs.instanceMask
    CVPixelBufferLockBaseAddress(pb, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(pb, .readOnly) }
    let w = CVPixelBufferGetWidth(pb), h = CVPixelBufferGetHeight(pb), linha = CVPixelBufferGetBytesPerRow(pb)
    let base = CVPixelBufferGetBaseAddress(pb)!.assumingMemoryBound(to: UInt8.self)
    var sel = IndexSet()
    for (px, py) in pontos {
        let rotulo = Int(base[min(h - 1, Int(py * Double(h))) * linha + min(w - 1, Int(px * Double(w)))])
        print("instâncias \(obs.allInstances.map { $0 }) · no ponto (\(px), \(py)): \(rotulo)")
        guard rotulo > 0 else { fatalError("o ponto caiu no fundo") }
        sel.insert(rotulo)
    }
    return sel
}

func mascaraPessoas() throws -> CIImage {
    let req = VNGeneratePersonInstanceMaskRequest()
    try handler.perform([req])
    guard let obs = req.results?.first else { fatalError("sem pessoas") }
    return CIImage(cvPixelBuffer: try obs.generateScaledMaskForImage(forInstances: instancias(obs), from: handler))
}

func mascaraObjeto() throws -> CIImage {
    let req = VNGenerateForegroundInstanceMaskRequest()
    try handler.perform([req])
    guard let obs = req.results?.first else { fatalError("sem objeto") }
    return CIImage(cvPixelBuffer: try obs.generateScaledMaskForImage(forInstances: instancias(obs), from: handler))
}

var mascara: CIImage
switch modo {
case "pessoa":
    mascara = try mascaraPessoa()
case "pessoas":
    mascara = try mascaraPessoas()
case "separar":
    // Todo o primeiro plano (bordas boas) vezes só as pessoas escolhidas, alargadas 4 px para não comer a borda.
    let sel = try mascaraPessoas().applyingFilter("CIMorphologyMaximum", parameters: [kCIInputRadiusKey: 4]).cropped(to: imagem.extent)
    let pontosGuardados = pontos
    pontos = []
    mascara = try mascaraObjeto().applyingFilter("CIMultiplyCompositing", parameters: [kCIInputBackgroundImageKey: sel])
    pontos = pontosGuardados
case "misto":
    mascara = try mascaraObjeto().applyingFilter("CIMultiplyCompositing", parameters: [kCIInputBackgroundImageKey: try mascaraPessoa()])
default:
    mascara = try mascaraObjeto()
}

let recorte = imagem.applyingFilter("CIBlendWithMask", parameters: [
    kCIInputBackgroundImageKey: CIImage.empty(),
    kCIInputMaskImageKey: mascara,
])
let ctx = CIContext()
try ctx.writePNGRepresentation(of: recorte, to: saida, format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!)
print("ok \(saida.lastPathComponent) \(Int(imagem.extent.width))x\(Int(imagem.extent.height))")
