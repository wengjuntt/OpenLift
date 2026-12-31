import Cocoa
import WebKit
import CryptoKit
import UniformTypeIdentifiers

let openLiftVersion = "1.0.3"
let fm = FileManager.default
let markdownTypes = Set("md markdown mdown mkd mkdn mdx".split(separator: " ").map(String.init))
let types = markdownTypes.union("txt text log json csv js ts py xml yml yaml css html cs ini toml sql rs cpp c go java sh ps1".split(separator: " ").map(String.init))
let gb = String.Encoding(rawValue: CFStringConvertEncodingToNSStringEncoding(CFStringEncoding(CFStringEncodings.GB_18030_2000.rawValue)))
func failure(_ message: String) -> NSError { NSError(domain:"OpenLift",code:1,userInfo:[NSLocalizedDescriptionKey:message]) }
func stamp(_ url:URL) -> String {
    guard let info = try? url.resourceValues(forKeys:[.contentModificationDateKey,.fileSizeKey]), let time=info.contentModificationDate else { return "" }
    return "\(time.timeIntervalSince1970)-\(info.fileSize ?? 0)"
}
func fileInfo(_ url:URL, _ encoding:String, _ bom:Bool) -> [String:Any] {
    let ext=url.pathExtension.lowercased()
    return ["name":url.lastPathComponent,"path":url.path,"encoding":encoding,"bom":bom,"ext":ext,"markdown":markdownTypes.contains(ext),"stamp":stamp(url)]
}
func readDocument(_ url:URL) throws -> [String:Any] {
    let info=try url.resourceValues(forKeys:[.isRegularFileKey,.fileSizeKey])
    guard info.isRegularFile == true, types.contains(url.pathExtension.lowercased()) else {throw failure("请选择 Markdown 或文本文件")}
    guard (info.fileSize ?? 0)<=10*1024*1024 else {throw failure("文档超过 10 MB")}
    let data=try Data(contentsOf:url)
    let bom=data.starts(with:[239,187,191])
    let text:String?, enc:String
    if data.starts(with:[255,254]) || data.starts(with:[254,255]) {
        enc=data[0]==255 ? "UTF-16" : "UTF-16BE"
        text=String(data:data,encoding:.utf16)
    } else if let utf=String(data:bom ? data.dropFirst(3):data,encoding:.utf8) {
        text=utf;enc="UTF-8"
    } else {text=String(data:data,encoding:gb);enc="GB18030"}
    guard let value=text, !value.contains("\0") else {throw failure("无法读取该文本编码")}
    var msg=fileInfo(url,enc,bom)
    msg["text"]=value;msg["type"]="file"
    return msg
}

final class ReaderView: WKWebView {
    var receiveFiles: (([URL])->Void)?
    func files(_ sender:NSDraggingInfo)->[URL]{
        return sender.draggingPasteboard.readObjects(forClasses:[NSURL.self],options:[.urlReadingFileURLsOnly:true]) as? [URL] ?? []
    }
    override func draggingEntered(_ sender:NSDraggingInfo)->NSDragOperation {
        return files(sender).isEmpty ? super.draggingEntered(sender) : .copy
    }
    override func draggingUpdated(_ sender:NSDraggingInfo)->NSDragOperation {
        return files(sender).isEmpty ? super.draggingUpdated(sender) : .copy
    }
    override func performDragOperation(_ sender:NSDraggingInfo)->Bool {
        let list=files(sender)
        if list.isEmpty {return super.performDragOperation(sender)}
        receiveFiles?(list);return true
    }
}

final class Reader: NSObject,NSApplicationDelegate,NSWindowDelegate,WKScriptMessageHandler,WKNavigationDelegate {
    var window:NSWindow!
    var web:ReaderView!
    var ready=false
    var allowExit=false
    var pending=[URL]()
    var active:URL?
    var last=""
    var folder:URL?
    var opened=Set<String>()
    let page=Bundle.main.resourceURL!.appendingPathComponent("reader/index.html")
    lazy var updates=Updates { [weak self] msg in self?.send(msg) }
    func applicationDidFinishLaunching(_ note:Notification) {
        let menu=NSMenu()
        let entry=menu.addItem(withTitle:"OpenLift",action:nil,keyEquivalent:"")
        let appMenu=NSMenu();entry.submenu=appMenu
        appMenu.addItem(withTitle:"关于 OpenLift",action:#selector(about),keyEquivalent:"").target=self
        appMenu.addItem(withTitle:"检查更新…",action:#selector(check),keyEquivalent:"").target=self
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle:"隐藏 OpenLift",action:#selector(NSApplication.hide(_:)),keyEquivalent:"h")
        appMenu.addItem(withTitle:"退出 OpenLift",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        let editing=NSMenu(title:"编辑")
        menu.addItem(withTitle:"编辑",action:nil,keyEquivalent:"").submenu=editing
        for (title,act,key) in [("撤销","undo:","z"),("重做","redo:","Z"),("剪切","cut:","x"),("复制","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a")] {
            editing.addItem(withTitle:title,action:NSSelectorFromString(act),keyEquivalent:key)
        }
        NSApp.mainMenu=menu
        let conf=WKWebViewConfiguration()
        conf.userContentController.add(self,name:"openlift")
        web=ReaderView(frame:.zero,configuration:conf)
        web.navigationDelegate=self
        web.registerForDraggedTypes([.fileURL])
        web.receiveFiles={ [weak self] files in self?.receive(files) }
        let area=NSScreen.main?.visibleFrame.size ?? NSSize(width:1280,height:850)
        window=NSWindow(contentRect:NSRect(x:0,y:0,width:min(1210,area.width*0.93),height:min(850,area.height*0.89)),
              styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        window.isReleasedWhenClosed=false
        window.minSize=NSSize(width:680,height:480)
        window.title="OpenLift 升阅  v"+openLiftVersion
        window.contentView=web;window.delegate=self;window.center()
        window.setFrameAutosaveName("Reader")
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
        web.loadFileURL(page,allowingReadAccessTo:page.deletingLastPathComponent())
        Timer.scheduledTimer(withTimeInterval:1.5,repeats:true){[weak self] _ in
            guard let self=self,let file=self.active else{return}
            let now=stamp(file)
            if !now.isEmpty && now != self.last {self.last=now;self.read(file,refresh:true)}
        }
        #if SMOKE
        DispatchQueue.main.asyncAfter(deadline:.now()+30){exit(2)}
        #endif
    }
    @objc func about(){send(["type":"about"])}
    @objc func check(){send(["type":"about"]);updates.check()}
    func application(_ application:NSApplication,open urls:[URL]){receive(urls)}
    func applicationShouldTerminate(_ sender:NSApplication)->NSApplication.TerminateReply {
        if allowExit || !ready {return .terminateNow}
        send(["type":"requestClose"]);return .terminateCancel
    }
    func windowShouldClose(_ sender:NSWindow)->Bool {NSApp.terminate(nil);return false}
    func webView(_ view:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){
        decisionHandler(action.request.url?.standardizedFileURL==page.standardizedFileURL && action.targetFrame?.isMainFrame==true ? .allow:.cancel)
    }
    func send(_ msg:[String:Any]) {
        guard let json=try? JSONSerialization.data(withJSONObject:msg),let str=String(data:json,encoding:.utf8) else{return}
        web.evaluateJavaScript("window.openLiftReceive("+str+")",completionHandler:nil)
    }
    func receive(_ urls:[URL]){
        if !ready {pending+=urls;return}
        for url in urls where url.isFileURL {
            if (try? url.resourceValues(forKeys:[.isDirectoryKey]))?.isDirectory==true {
                folder=url.resolvingSymlinksInPath();try? list(folder!)
            } else {read(url)}
        }
    }
    func read(_ file:URL,refresh:Bool=false,hash:String=""){
        do {
            var msg=try readDocument(file)
            msg["refresh"]=refresh;msg["hash"]=hash
            opened.insert(file.path);send(msg)
        }catch{send(["type":"error","message":error.localizedDescription])}
    }
    func list(_ url:URL)throws {
        let dir=url.resolvingSymlinksInPath()
        guard let base=folder,dir.pathComponents.starts(with:base.pathComponents) else{return}
        let entries=try fm.contentsOfDirectory(at:dir,includingPropertiesForKeys:[.isDirectoryKey,.isSymbolicLinkKey],options:.skipsHiddenFiles)
            .sorted{$0.lastPathComponent.localizedStandardCompare($1.lastPathComponent) == .orderedAscending}
            .compactMap{ item -> [String:Any]? in
                guard let values=try? item.resourceValues(forKeys:[.isDirectoryKey,.isSymbolicLinkKey]),values.isSymbolicLink != true else{return nil}
                let isFolder=values.isDirectory==true
                if !isFolder && !types.contains(item.pathExtension.lowercased()){return nil}
                return ["name":item.lastPathComponent,"path":item.path,"folder":isFolder]
            }
        send(["type":"folder","dir":dir.path,"parent":dir.path==base.path ? "":dir.deletingLastPathComponent().path,"entries":entries])
    }
    func relative(_ msg:[String:String],image:Bool)throws {
        guard let file=msg["path"],opened.contains(file),let raw=msg["url"] else {throw failure("无效路径")}
        let parts=raw.components(separatedBy:"#")
        let local=parts[0].components(separatedBy:"?")[0].removingPercentEncoding ?? ""
        guard !local.isEmpty,!local.hasPrefix("/"),!local.contains(":") else {throw failure("只支持本地相对路径")}
        let dir=URL(fileURLWithPath:file).deletingLastPathComponent().resolvingSymlinksInPath()
        let url=dir.appendingPathComponent(local).standardizedFileURL.resolvingSymlinksInPath()
        if !image {read(url,hash:parts.count>1 ? parts[1]:"");return}
        let ext=url.pathExtension.lowercased()
        guard url.pathComponents.starts(with:dir.pathComponents),["png","jpg","jpeg","webp","gif","bmp","avif"].contains(ext),
              let info=try? url.resourceValues(forKeys:[.isRegularFileKey,.fileSizeKey]),info.isRegularFile==true,(info.fileSize ?? 0)<=12*1024*1024 else {throw failure("图片无效")}
        let encoded=try Data(contentsOf:url).base64EncodedString()
        send(["type":"image","token":msg["token"] ?? "","src":"data:image/"+(ext=="jpg" ? "jpeg":ext)+";base64,"+encoded])
    }
    func destination(_ name:String,_ title:String,_ ext:String?=nil)->URL?{
        let panel=NSSavePanel();panel.title=title;panel.nameFieldStringValue=name
        if let ext=ext, let type=UTType(filenameExtension:ext){panel.allowedContentTypes=[type]}
        if let active=active {panel.directoryURL=active.deletingLastPathComponent()}
        return panel.runModal() == .OK ? panel.url:nil
    }
    func save(_ m:[String:String],asCopy:Bool,others:[String]) throws {
        let src=m["path"] ?? ""
        guard src.isEmpty || opened.contains(src) else{throw failure("无效路径")}
        let chosen=asCopy || src.isEmpty ? destination(m["name"] ?? "文档.md","另存为") : URL(fileURLWithPath:src)
        guard let file=chosen else{send(["type":"cancel"]);return}
        guard types.contains(file.pathExtension.lowercased()),!others.contains(file.path) else{throw failure("请换用支持的文件名或关闭同名标签")}
        let same=file.path==src
        let encoding=same ? m["encoding"] ?? "UTF-8":"UTF-8"
        let charset=["UTF-16":String.Encoding.utf16LittleEndian,"UTF-16BE":.utf16BigEndian,"GB18030":gb][encoding] ?? .utf8
        let eol=m["eol"]=="crlf" ? "\r\n":m["eol"]=="cr" ? "\r":"\n"
        guard let data=m["text"]?.replacingOccurrences(of:"\n",with:eol).data(using:charset) else{throw failure("无法编码，请另存为 UTF-8")}
        let bom=same && m["bom"]=="true"
        let header:[UInt8]=charset == .utf16LittleEndian ? [255,254]:charset == .utf16BigEndian ? [254,255]:bom ? [239,187,191]:[]
        guard data.count+header.count<=10*1024*1024 else{throw failure("文档超过 10 MB")}
        if same && stamp(file) != m["stamp"] {throw failure("磁盘文件已变更，请另存为")}
        try (Data(header)+data).write(to:file,options:.atomic)
        var msg=fileInfo(file,encoding,bom);msg["type"]="saved"
        opened.insert(file.path);if active?.path==file.path{last=stamp(file)};send(msg)
    }
    func exportFile(_ m:[String:String],ext:String,others:[String]) throws {
        defer{send(["type":"exportEnd"])}
        let name=((m["name"] ?? "文档") as NSString).deletingPathExtension+"."+ext
        guard let file=destination(name,"导出 "+ext.uppercased(),ext) else{return}
        guard file.pathExtension.lowercased()==ext,!others.contains(file.path) else{throw failure("请另选文件名")}
        if ext=="pdf" {
            let info=NSPrintInfo.shared.copy() as! NSPrintInfo
            info.jobDisposition = .save
            info.dictionary()[NSPrintInfo.AttributeKey.jobSavingURL]=file
            info.paperSize=NSSize(width:595,height:842);info.horizontalPagination = .fit
            info.topMargin=36;info.bottomMargin=36;info.leftMargin=36;info.rightMargin=36
            let job=web.printOperation(with:info)
            job.showsPrintPanel=false;job.showsProgressPanel=false
            job.view?.frame=NSRect(x:0,y:0,width:523,height:770)
            guard job.run() else{throw failure("PDF 导出失败")}
        } else {
            let value=m["data"] ?? ""
            guard let bytes=ext=="docx" ? Data(base64Encoded:value):value.data(using:.utf8) else{throw failure("无效数据")}
            try bytes.write(to:file,options:.atomic)
        }
        send(["type":"notice","message":"已导出 "+file.lastPathComponent])
    }
    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage){
        guard message.frameInfo.isMainFrame,message.frameInfo.request.url?.standardizedFileURL==page.standardizedFileURL,
              let m=message.body as? [String:String],let action=m["type"] else{return}
        DispatchQueue.main.async{self.handle(action,m)}
    }
    func handle(_ action:String,_ m:[String:String]){
        let path=m["path"] ?? ""
        let others=(try? JSONDecoder().decode([String].self,from:Data((m["other"] ?? "[]").utf8))) ?? []
        do{
            switch action {
            case "ready":
                ready=true;receive(pending);pending=[]
                #if SMOKE
                runSmoke()
                #endif
            case "open","folder":
                let panel=NSOpenPanel()
                panel.canChooseDirectories=action=="folder";panel.canChooseFiles=action=="open";panel.allowsMultipleSelection=action=="open"
                if action=="open"{panel.allowedContentTypes=types.compactMap{UTType(filenameExtension:$0)}}
                if panel.runModal() == .OK {receive(panel.urls)}
            case "browse":try list(URL(fileURLWithPath:path))
            case "recent":read(URL(fileURLWithPath:path))
            case "reload":if let url=active{read(url,refresh:true)}
            case "home":active=nil;window.title="OpenLift 升阅  v"+openLiftVersion
            case "active":
                active=opened.contains(path) ? URL(fileURLWithPath:path):nil;last=m["stamp"] ?? ""
                window.title="OpenLift 升阅  v"+openLiftVersion+"   —   "+(m["name"] ?? "")
            case "theme":window.appearance=NSAppearance(named:m["mode"]=="dark" ? .darkAqua:.aqua)
            case "paste":send(["type":"paste","text":NSPasteboard.general.string(forType:.string) ?? ""])
            case "copy":
                NSPasteboard.general.clearContents();NSPasteboard.general.setString(m["text"] ?? "",forType:.string)
                send(["type":"notice","message":"已复制到剪贴板"])
            case "link","image":try relative(m,image:action=="image")
            case "browser":
                if let url=URL(string:m["url"] ?? ""),["https","http"].contains(url.scheme ?? ""){NSWorkspace.shared.open(url)}
            case "save","saveAs":try save(m,asCopy:action=="saveAs",others:others)
            case "pdf","txt","docx":try exportFile(m,ext:action,others:others)
            case "print":web.printOperation(with:NSPrintInfo.shared).run()
            case "checkUpdate":updates.check()
            case "installUpdate":updates.install{self.allowExit=true;NSApp.terminate(nil)}
            case "exit":allowExit=true;NSApp.terminate(nil)
            default:break
            }
        }catch{
            if action=="save" || action=="saveAs" {send(["type":"cancel"])}
            if action=="image" {send(["type":"image","token":m["token"] ?? "","src":""])}
            else{send(["type":"error","message":error.localizedDescription])}
        }
    }
}

let app=NSApplication.shared
let reader=Reader()
app.setActivationPolicy(.regular)
app.delegate=reader
app.run()
