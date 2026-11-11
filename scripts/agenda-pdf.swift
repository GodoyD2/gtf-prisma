// Linhas de texto de um PDF com a posição de cada uma (pontos, origem no alto à esquerda), em JSON.
// Usado por scripts/agenda.mjs: a agenda semanal é desenhada em colunas por dia, e o texto corrido
// do PDF perde a coluna. Só lê o arquivo.
import Foundation
import PDFKit
let pdf = PDFDocument(url: URL(fileURLWithPath: CommandLine.arguments[1]))!
var saida: [[String: Any]] = []
for i in 0..<pdf.pageCount {
  guard let pg = pdf.page(at: i), let tudo = pg.selection(for: pg.bounds(for: .mediaBox)) else { continue }
  let b = pg.bounds(for: .mediaBox)
  for s in tudo.selectionsByLine() {
    let r = s.bounds(for: pg)
    let t = (s.string ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    if t.isEmpty { continue }
    saida.append(["p": i + 1, "x": Int(r.minX), "y": Int(b.height - r.maxY), "w": Int(r.width), "h": Int(r.height), "t": t])
  }
}
let d = try! JSONSerialization.data(withJSONObject: saida)
FileHandle.standardOutput.write(d)
