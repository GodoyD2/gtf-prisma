// Imprime um HTML em PDF com o motor do Safari, sem abrir o diálogo.
//
//   swiftc -O scripts/webkit-print.swift -o /tmp/webkit-print
//   /tmp/webkit-print pagina.html saida.pdf 960 540 paisagem
//   /tmp/webkit-print pagina.html saida.pdf 595 842 retrato
//
// Por que existe: o diálogo do Safari ignora o `@page` do documento e usa o
// papel escolhido nele. Para saber o que o Safari produz com cada papel sem
// clicar no diálogo dezenas de vezes, este programa usa a mesma dupla WebKit +
// NSPrintOperation que o Safari usa, com o papel passado na linha de comando.
// Foi assim que se descobriu que um papel de 960 x 540 pt reproduz o PDF do
// Chrome, e que a orientação precisa ser Horizontal: com Vertical o motor vira
// o papel e sai 540 x 960.
//
// Não é parte do app e não roda no servidor. Precisa do Xcode Command Line
// Tools (swiftc) e de uma sessão gráfica, porque o WebKit renderiza numa janela.
import Cocoa
import WebKit

let args = CommandLine.arguments
let htmlURL = URL(fileURLWithPath: args[1])
let pdfURL = URL(fileURLWithPath: args[2])
let w = Double(args[3])!, h = Double(args[4])!

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)

class Delegate: NSObject, WKNavigationDelegate {
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    DispatchQueue.main.asyncAfter(deadline: .now() + 4) {
      let info = NSPrintInfo()
      info.paperSize = NSSize(width: w, height: h)
      info.orientation = CommandLine.arguments[5] == "paisagem" ? .landscape : .portrait
      info.topMargin = 0; info.bottomMargin = 0; info.leftMargin = 0; info.rightMargin = 0
      info.horizontalPagination = .fit
      info.verticalPagination = .automatic
      info.isHorizontallyCentered = false
      info.isVerticallyCentered = false
      info.jobDisposition = .save
      info.dictionary()[NSPrintInfo.AttributeKey.jobSavingURL] = pdfURL
      let op = webView.printOperation(with: info)
      op.showsPrintPanel = false
      op.showsProgressPanel = false
      op.view?.frame = NSRect(x: 0, y: 0, width: w, height: h)
      op.runModal(for: window, delegate: nil, didRun: nil, contextInfo: nil)
      DispatchQueue.main.asyncAfter(deadline: .now() + 3) { app.terminate(nil) }
    }
  }
}

let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1400, height: 900), styleMask: [.titled], backing: .buffered, defer: false)
let cfg = WKWebViewConfiguration()
let webView = WKWebView(frame: window.contentView!.bounds, configuration: cfg)
let delegate = Delegate()
webView.navigationDelegate = delegate
window.contentView!.addSubview(webView)
window.orderBack(nil)
webView.loadFileURL(htmlURL, allowingReadAccessTo: URL(fileURLWithPath: "/"))
app.run()
