import Cocoa
import CryptoKit
import Security

struct UpdateInfo: Decodable {
    let version:String
    let mac:String
    struct Envelope:Decodable {let payload:Data;let signature:Data}
    static func verify(_ data:Data)throws->UpdateInfo {
        let decoder=JSONDecoder()
        let signed=try decoder.decode(Envelope.self,from:data)
        let cfg=try Data(contentsOf:Bundle.main.url(forResource:"public",withExtension:"json")!)
        let attrs=[kSecAttrKeyType:kSecAttrKeyTypeRSA,kSecAttrKeyClass:kSecAttrKeyClassPublic] as CFDictionary
        guard let der=try decoder.decode([String:String].self,from:cfg)["pkcs1"].flatMap({Data(base64Encoded:$0)}),
              let key=SecKeyCreateWithData(der as CFData,attrs,nil),
              SecKeyVerifySignature(key,.rsaSignatureMessagePKCS1v15SHA256,signed.payload as CFData,signed.signature as CFData,nil)
              else{throw failure("更新签名验证失败")}
        let record=try decoder.decode(UpdateInfo.self,from:signed.payload)
        guard record.version.range(of:#"^[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}$"#,options:.regularExpression) != nil,
              record.mac.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil else{throw failure("更新信息无效")}
        return record
    }
    func newer(than current:String)->Bool {
        let numbers:(String)->[Int]={ $0.split(separator:".").compactMap{Int($0)} }
        return numbers(current).lexicographicallyPrecedes(numbers(version))
    }
    func matches(_ data:Data)->Bool {
        return SHA256.hash(data:data).map{String(format:"%02x",$0)}.joined()==mac
    }
}

final class Updates {
    private let origin="https://github.com/wengjuntt/OpenLift/releases/"
    private let send:([String:String])->Void
    private var busy=false
    private var pending:(UpdateInfo,Data)?
    init(_ send:@escaping([String:String])->Void){self.send=send}
    func report(_ state:String,_ text:String){
        DispatchQueue.main.async{self.busy=(state=="checking" || state=="downloading");self.send(["type":"update","state":state,"message":text])}
    }
    private func fetch(_ path:String,_ limit:Int,handler:@escaping(Data)throws->Void){
        let request=URLRequest(url:URL(string:origin+path)!,cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:40)
        URLSession.shared.dataTask(with:request){data,response,error in
            do{
                guard error==nil,let http=response as? HTTPURLResponse,http.statusCode==200,http.url?.scheme=="https",
                      let data=data,data.count<=limit else{throw failure("无法获取更新，请检查网络或查看发布页")}
                try handler(data)
            }catch{self.report("error",error.localizedDescription)}
        }.resume()
    }
    func check(){
        if busy{return}
        busy=true
        report("checking","正在检查更新…")
        fetch("latest/download/OpenLift-update.json",16384){data in
            let item=try UpdateInfo.verify(data)
            if !item.newer(than:openLiftVersion){self.report("current","已是最新版本 v"+openLiftVersion);return}
            self.report("downloading","正在下载 v"+item.version+"…")
            self.fetch("download/v\(item.version)/OpenLift-\(item.version)-macOS-universal.zip",64*1024*1024){zip in
                guard item.matches(zip) else{throw failure("下载校验失败，已停止更新")}
                DispatchQueue.main.async{self.pending=(item,zip);self.report("ready","v"+item.version+" 已下载并通过校验")}
            }
        }
    }
    func install(done:@escaping()->Void){
        guard !busy,let (item,zip)=pending,item.matches(zip) else{return}
        busy=true
        let target=Bundle.main.bundleURL
        let parent=target.deletingLastPathComponent()
        let scratch=parent.appendingPathComponent(".openlift-"+UUID().uuidString)
        let old=scratch.appendingPathComponent("previous.app")
        let next=scratch.appendingPathComponent("OpenLift.app")
        do {
            guard fm.isWritableFile(atPath:parent.path),!target.path.contains("/AppTranslocation/") else{
                throw failure("请将 OpenLift 移至可写的应用程序目录后重试")}
            try fm.createDirectory(at:scratch,withIntermediateDirectories:false)
            let file=scratch.appendingPathComponent("update.zip")
            try zip.write(to:file)
            let unpack=Process()
            unpack.executableURL=URL(fileURLWithPath:"/usr/bin/ditto")
            unpack.arguments=["-x","-k",file.path,scratch.path]
            try unpack.run();unpack.waitUntilExit()
            guard unpack.terminationStatus==0,let bundle=Bundle(url:next),bundle.bundleIdentifier==Bundle.main.bundleIdentifier,
                  bundle.object(forInfoDictionaryKey:"CFBundleShortVersionString") as? String==item.version else{throw failure("应用版本校验失败")}
            try fm.moveItem(at:target,to:old)
            try fm.moveItem(at:next,to:target)
            let config=NSWorkspace.OpenConfiguration()
            config.createsNewApplicationInstance=true
            NSWorkspace.shared.openApplication(at:target,configuration:config){app,error in
                DispatchQueue.main.async{
                    if app != nil && error == nil {
                        try? fm.removeItem(at:scratch)
                        done()
                    }else{
                        try? fm.moveItem(at:target,to:next)
                        try? fm.moveItem(at:old,to:target)
                        self.report("error","新版未启动，请检查应用目录并从发布页重新下载")
                    }
                }
            }
        }catch{
            if fm.fileExists(atPath:old.path) && !fm.fileExists(atPath:target.path){try? fm.moveItem(at:old,to:target)}
            if !fm.fileExists(atPath:old.path){try? fm.removeItem(at:scratch)}
            report("error",error.localizedDescription)
        }
    }
}
