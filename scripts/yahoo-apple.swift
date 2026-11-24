// Pedidos ao Yahoo Finance pela pilha de rede do macOS (URLSession), para o scripts/bancos-fora.mjs.
//
// Por que existe: em 24/11/2026 o Yahoo respondeu 429 "Too Many Requests" ao getcrumb vindo do Node e do curl, com o
// mesmo User-Agent do Safari (e, depois de algumas tentativas, também ao gráfico); pelo URLSession, com o mesmo
// cabeçalho, 200. A diferença é a pilha TLS/HTTP, não o cabeçalho. Sem crumb não há quoteSummary, que é onde está a
// recomendação de cada banco (upgradeDowngradeHistory).
//
// Uso (o bancos-fora.mjs compila e chama):
//   swiftc -O scripts/yahoo-apple.swift -o cache/bin/yahoo-apple
//   cache/bin/yahoo-apple <pasta> < pedidos.tsv
// Cada linha de pedidos.tsv é "<arquivo>\t<url>". "{crumb}" na url é trocado pelo crumb da sessão (o cookie A3 do
// fc.yahoo.com e o /v1/test/getcrumb), que só é pedido se alguma url precisar dele. A resposta 200 vai para
// <pasta>/<arquivo>, e cada linha imprime "<arquivo>\t<status>\t<bytes>" na saída padrão. 401 (crumb vencido) refaz a
// sessão uma vez; 429 espera 5 s e tenta de novo uma vez. Sai com 2 se a sessão não abrir. YAHOO_PAUSA_MS (padrão 300)
// é a pausa entre dois pedidos.
import Foundation

let ua = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15"
let args = CommandLine.arguments
if args.count < 2 {
  FileHandle.standardError.write("uso: yahoo-apple <pasta> < pedidos.tsv\n".data(using: .utf8)!)
  exit(64)
}
let pasta = URL(fileURLWithPath: args[1], isDirectory: true)
let pausa = Double(ProcessInfo.processInfo.environment["YAHOO_PAUSA_MS"] ?? "") ?? 300

var sessao = URLSession(configuration: .ephemeral)
var crumb: String? = nil

/** GET síncrono: (status, corpo). Status 0 é falha de rede (sem resposta). */
func pedir(_ u: String, aceita: String = "application/json") -> (Int, Data) {
  guard let url = URL(string: u) else { return (-1, Data()) }
  var r = URLRequest(url: url)
  r.setValue(ua, forHTTPHeaderField: "User-Agent")
  r.setValue(aceita, forHTTPHeaderField: "Accept")
  r.setValue("en-US,en;q=0.9", forHTTPHeaderField: "Accept-Language")
  r.timeoutInterval = 25
  let sinal = DispatchSemaphore(value: 0)
  var saida = (0, Data())
  sessao.dataTask(with: r) { d, resp, _ in
    saida = ((resp as? HTTPURLResponse)?.statusCode ?? 0, d ?? Data())
    sinal.signal()
  }.resume()
  sinal.wait()
  return saida
}

/** Sessão nova (cookies só em memória): o fc.yahoo.com responde 404, mas grava o cookie A3 que o getcrumb pede. */
func abrirSessao() -> Bool {
  sessao.invalidateAndCancel()
  sessao = URLSession(configuration: .ephemeral)
  _ = pedir("https://fc.yahoo.com/", aceita: "text/html")
  let (st, d) = pedir("https://query1.finance.yahoo.com/v1/test/getcrumb", aceita: "text/plain")
  let c = String(data: d, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
  if st != 200 || c.isEmpty || c.count > 40 || c.contains(" ") { crumb = nil; return false }
  crumb = c
  return true
}

func comCrumb(_ u: String) -> String {
  guard let c = crumb else { return u }
  var permitidos = CharacterSet.alphanumerics
  permitidos.insert(charactersIn: "-._~")
  return u.replacingOccurrences(of: "{crumb}", with: c.addingPercentEncoding(withAllowedCharacters: permitidos) ?? c)
}

var pedidos: [(String, String)] = []
while let linha = readLine() {
  let partes = linha.split(separator: "\t", maxSplits: 1).map(String.init)
  if partes.count == 2 && !partes[0].isEmpty && !partes[0].contains("/") && !partes[0].hasPrefix(".") {
    pedidos.append((partes[0], partes[1]))
  }
}
if pedidos.contains(where: { $0.1.contains("{crumb}") }) && !abrirSessao() {
  FileHandle.standardError.write("sem sessão no Yahoo (cookie e crumb)\n".data(using: .utf8)!)
  exit(2)
}
try? FileManager.default.createDirectory(at: pasta, withIntermediateDirectories: true)
var refez = false
for (i, (nome, url)) in pedidos.enumerated() {
  if i > 0 { Thread.sleep(forTimeInterval: pausa / 1000) }
  var (st, d) = pedir(comCrumb(url))
  if st == 401 && url.contains("{crumb}") && !refez {
    refez = true
    if abrirSessao() { (st, d) = pedir(comCrumb(url)) }
  }
  if st == 429 {
    Thread.sleep(forTimeInterval: 5)
    (st, d) = pedir(comCrumb(url))
  }
  if st == 200 { try? d.write(to: pasta.appendingPathComponent(nome)) }
  print("\(nome)\t\(st)\t\(d.count)")
  fflush(stdout)
}
