import Foundation
import PDFKit
// JSON lines on stdin; never writes into the user's Drive.
while let line = readLine() {
 do {
  guard let data=line.data(using:.utf8),let job=try JSONSerialization.jsonObject(with:data) as? [String:String],let source=job["source"],let target=job["target"] else {continue}
  guard let pdf=PDFDocument(url:URL(fileURLWithPath:source)) else {print("erro");continue}
  let text=pdf.string ?? ""
  if text.trimmingCharacters(in:.whitespacesAndNewlines).count<40 {print("sem-texto");continue}
  try text.write(toFile:target,atomically:true,encoding:.utf8);print("ok")
 } catch {print("erro")}
}
