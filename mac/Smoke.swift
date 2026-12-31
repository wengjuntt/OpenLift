#if SMOKE
import Cocoa
import WebKit

extension Reader {
    func runSmoke(){
        do{
            let file=fm.temporaryDirectory.appendingPathComponent(UUID().uuidString+".md")
            defer{try? fm.removeItem(at:file)}
            try Data("# 中文读写\n\nOpenLift".utf8).write(to:file)
            let content=try readDocument(file)
            precondition(content["text"] as? String=="# 中文读写\n\nOpenLift")
            opened.insert(file.path)
            try save(["path":file.path,"text":"# 更新成功","encoding":"UTF-8","stamp":stamp(file)],asCopy:false,others:[])
            let saved=try String(contentsOf:file,encoding:.utf8)
            precondition(saved=="# 更新成功")
            precondition(UpdateInfo(version:"1.0.10",mac:"").newer(than:"1.0.9"))
            precondition((try? UpdateInfo.verify(Data(#"{"payload":"YWJj","signature":"YWJj"}"#.utf8)))==nil)
            if let path=ProcessInfo.processInfo.environment["TEST_MANIFEST"] {
                let info=try UpdateInfo.verify(Data(contentsOf:URL(fileURLWithPath:path)))
                precondition(info.version==openLiftVersion)
            }
            web.evaluateJavaScript("""
                (() => {
                    if (!document.body.classList.contains('home')) return 'missing home';
                    document.querySelector('[data-act=guide]').click();
                    if(!document.querySelector('article h1')) return 'guide';
                    document.querySelector('#split').click();
                    return document.querySelector('.cm-content') && document.querySelector('article table') ? 'OK' : 'split';
                })()
                """){result,error in
                print("OpenLift macOS smoke:",result ?? "no result",error?.localizedDescription ?? "")
                exit((result as? String)=="OK" ? 0:1)
            }
        }catch{print(error);exit(1)}
    }
}
#endif
