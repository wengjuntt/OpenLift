using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Diagnostics;
using System.Reflection;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

internal sealed class Updates {
    const string Origin="https://github.com/wengjuntt/OpenLift/releases/";
    static readonly string Root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"OpenLift","Updates");
    static readonly Version Current=new Version(Assembly.GetExecutingAssembly().GetName().Version.ToString(3));
    readonly Action<object> send;
    bool busy;
    byte[] pending=null;
    internal Updates(Action<object> post){send=post;}
    static string PathFor(Record item) {
        return Path.Combine(Root,"OpenLift-"+item.Version+"-"+item.Hash.Substring(0,16)+".exe");
    }
    internal sealed class Record {
        public Version Version;
        public string Hash;
        public bool Matches(string path) {
            if(!File.Exists(path))return false;
            using(var sha=SHA256.Create())
            using(var stream=File.OpenRead(path))
                return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","").ToLowerInvariant()==Hash;
        }
    }
    internal static Record Verify(byte[] envelope){
        if(envelope.Length>16384)throw new InvalidDataException("更新信息过大");
        var parser=new JavaScriptSerializer();
        var signed=parser.Deserialize<Dictionary<string,string>>(Encoding.UTF8.GetString(envelope));
        var payload=Convert.FromBase64String(signed["payload"]);
        var signature=Convert.FromBase64String(signed["signature"]);
        using(var reader=new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("OpenLift.public.json")))
        using(var key=new RSACryptoServiceProvider(new CspParameters(24))) {
            key.PersistKeyInCsp=false;
            key.FromXmlString(parser.Deserialize<Dictionary<string,string>>(reader.ReadToEnd())["xml"]);
            if(!key.VerifyData(payload,CryptoConfig.MapNameToOID("SHA256"),signature))throw new InvalidDataException("更新签名验证失败");
        }
        var details=parser.Deserialize<Dictionary<string,string>>(Encoding.UTF8.GetString(payload));
        if(!Regex.IsMatch(details["version"],@"\A[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}\z") ||
           !Regex.IsMatch(details["windows"],@"\A[a-f0-9]{64}\z"))throw new InvalidDataException("更新信息无效");
        return new Record{Version=new Version(details["version"]),Hash=details["windows"]};
    }
    static string Argument(string arg){
        var path=Path.GetFullPath(arg);
        if(path.IndexOf('"')>=0)throw new ArgumentException();
        return "\""+path+(path.EndsWith("\\")?"\\":"")+"\"";
    }
    // The original portable executable remains usable. Redirect only after verifying both
    // the publisher signature and every byte of the newer executable, on every launch.
    internal static bool TryRedirect(string[] args){
        try {
            var marker=Path.Combine(Root,"current.json");
            if(!File.Exists(marker)||new FileInfo(marker).Length>16384)return false;
            var item=Verify(File.ReadAllBytes(marker));
            string file=PathFor(item);
            if(item.Version<=Current||!item.Matches(file))return false;
            return Process.Start(new ProcessStartInfo(file,String.Join(" ",args.Select(Argument))) {
                UseShellExecute=false,WorkingDirectory=Root
            })!=null;
        }catch{return false;}
    }
    internal static async Task<byte[]> Fetch(string relative,int max) {
        ServicePointManager.SecurityProtocol|=SecurityProtocolType.Tls12;
        using(var client=new HttpClient{Timeout=TimeSpan.FromSeconds(60),MaxResponseContentBufferSize=max}) {
            client.DefaultRequestHeaders.UserAgent.ParseAdd("OpenLift/"+Current);
            using(var response=await client.GetAsync(Origin+relative)) {
                response.EnsureSuccessStatusCode();
                if(response.RequestMessage.RequestUri.Scheme!="https")throw new IOException();
                return await response.Content.ReadAsByteArrayAsync();
            }
        }
    }
    static void Replace(string file,byte[] data,Record item){
        var temp=Path.Combine(Root,Guid.NewGuid().ToString("N")+".tmp");
        try {
            File.WriteAllBytes(temp,data);
            if(item!=null&&!item.Matches(temp))throw new InvalidDataException("安装包校验失败，已停止更新");
            if(File.Exists(file))File.Replace(temp,file,null);
            else File.Move(temp,file);
        }finally{if(File.Exists(temp))File.Delete(temp);}
    }
    void Report(string state,string message){send(new {type="update",state,message});}
    internal async Task Check(){
        if(busy)return;
        busy=true;
        try{
            Report("checking","正在检查更新…");
#if TEST
            await Task.Delay(40);
            Report("current","测试环境 · 版本 1.0.3");
#else
            var data=await Fetch("latest/download/OpenLift-update.json",16384);
            var item=Verify(data);
            if(item.Version<=Current){Report("current","已是最新版本 v"+Current);return;}
            Directory.CreateDirectory(Root);
            var file=PathFor(item);
            if(!item.Matches(file)){
                Report("downloading","正在下载 v"+item.Version+"…");
                var bytes=await Fetch("download/v"+item.Version+"/OpenLift-"+item.Version+"-Windows-x64.exe",64*1024*1024);
                Replace(file,bytes,item);
            }
            pending=data;
            Report("ready","v"+item.Version+" 已下载并通过校验");
#endif
        }catch(InvalidDataException e){Report("error",e.Message);}
        catch{Report("error","检查更新失败，请检查网络或查看版本下载页");}
        finally{busy=false;}
    }
    internal bool Install(){
        try{
            if(busy||pending==null)return false;
            var item=Verify(pending);
            if(item.Version<=Current||!item.Matches(PathFor(item)))throw new InvalidDataException();
            Replace(Path.Combine(Root,"current.json"),pending,null);
            if(!TryRedirect(new string[0]))throw new IOException();
            return true;
        }catch{Report("error","未能启动新版，请在版本下载页下载完整安装包");return false;}
    }
}
