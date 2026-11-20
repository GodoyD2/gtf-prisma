// Abre uma página no motor do Safari (WKWebView), espera e imprime o resultado de uma expressão JavaScript,
// com foto da tela se pedida. Serve para conferir o site (local ou no ar) no motor que o iPhone e o Safari do
// Mac usam, sem Xcode nem simulador, e com o User-Agent que se quiser.
//
//   swiftc -O scripts/webkit-ler.swift -o /tmp/webkit-ler
//   /tmp/webkit-ler <url> <segundos de espera> <largura> <expressão JS que devolve texto> [user agent ou -] [foto.png] [altura]
//
//   /tmp/webkit-ler 'https://prismabythelink.vercel.app/research/#/mapa/sp500' 9 390 \
//     "JSON.stringify({ frase: document.querySelector('#me-sub')?.textContent })"
//
// A expressão pode devolver uma promessa, para clicar, esperar e só então ler:
//   "(async () => { document.querySelector('#mapa-de [data-m=sp500]').click();
//      await new Promise((r) => setTimeout(r, 4000)); return document.querySelector('#mapa-sub').textContent; })()"
//
// Por que existe: o navegador do preview do Claude manda "Claude/" no User-Agent, e há fonte que recusa isso
// (a CNBC, de onde vêm as cotações dos mapas do S&P 500 e do Nasdaq-100, responde 403). Aqui o User-Agent
// padrão é o do Safari do iPhone; para o do computador, passe o texto no quinto argumento. A sessão é sempre
// nova (sem cookie nem cache), como a de um visitante de primeira vez.
//
// A janela fica atrás das outras, mas precisa de sessão gráfica. Não é parte do app e não roda no servidor.
import Cocoa
import WebKit

let args = CommandLine.arguments
guard args.count > 4, let url = URL(string: args[1]) else {
  print("uso: webkit-ler <url> <segundos> <largura> <expressão JS> [user agent ou -] [foto.png] [altura]")
  exit(2)
}
let espera = Double(args[2]) ?? 8
let largura = Double(args[3]) ?? 390
let expressao = args[4]
let uaPadrao = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1"
let ua = args.count > 5 && args[5] != "-" ? args[5] : uaPadrao
let foto: String? = args.count > 6 ? args[6] : nil
let altura = args.count > 7 ? (Double(args[7]) ?? 844) : 844

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)

var lido = false
/// Lê a página uma vez só: `espera` segundos depois de ela terminar de carregar ou, se um recurso de fora ficar
/// pendurado e o carregamento não terminar, `espera` + 12 segundos depois de ela começar a chegar.
func ler(_ webView: WKWebView, _ motivo: String) {
  if lido { return }
  lido = true
  if motivo != "carregada" { print("aviso: lida sem o carregamento terminar (\(motivo))") }
  // A expressão vai como corpo de função assíncrona: se devolver uma promessa (clicar, esperar e só então
  // ler), o resultado é o que ela resolver.
  webView.callAsyncJavaScript("return (\(expressao));", arguments: [:], in: nil, in: .page) { resposta in
    switch resposta {
    case .failure(let erro): print("ERRO: \(erro.localizedDescription)")
    case .success(let r): print(r is NSNull ? "null" : r)
    }
    guard let foto = foto else { app.terminate(nil); return }
    // A foto sai um instante depois, para a rolagem pedida na expressão já ter acontecido.
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) {
      webView.takeSnapshot(with: nil) { imagem, _ in
        if let tiff = imagem?.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff), let png = rep.representation(using: .png, properties: [:]) {
          try? png.write(to: URL(fileURLWithPath: foto))
          print("foto: \(foto)")
        } else { print("foto: não saiu") }
        app.terminate(nil)
      }
    }
  }
}

class Delegate: NSObject, WKNavigationDelegate {
  func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
    DispatchQueue.main.asyncAfter(deadline: .now() + espera + 12) { ler(webView, "recurso pendurado") }
  }
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    DispatchQueue.main.asyncAfter(deadline: .now() + espera) { ler(webView, "carregada") }
  }
  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    print("FALHOU: \(error.localizedDescription)"); app.terminate(nil)
  }
  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    print("FALHOU: \(error.localizedDescription)"); app.terminate(nil)
  }
}

let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: largura, height: altura), styleMask: [.titled], backing: .buffered, defer: false)
let cfg = WKWebViewConfiguration()
cfg.websiteDataStore = .nonPersistent()
let webView = WKWebView(frame: window.contentView!.bounds, configuration: cfg)
webView.customUserAgent = ua
let delegate = Delegate()
webView.navigationDelegate = delegate
window.contentView!.addSubview(webView)
window.orderBack(nil)
webView.load(URLRequest(url: url))
// Nunca fica pendurado.
DispatchQueue.main.asyncAfter(deadline: .now() + espera + 40) { print("TEMPO ESGOTADO"); app.terminate(nil) }
app.run()
