using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Windows.Forms;

[assembly: AssemblyProduct("OpenLift")]
[assembly: AssemblyTitle("OpenLift 升阅")]
[assembly: AssemblyDescription("OpenLift 升阅 Windows x64 单文件版")]
[assembly: AssemblyVersion("1.0.3.0")]
[assembly: AssemblyInformationalVersion("1.0.3")]

internal static class ReleaseLauncher {
    static string Hash(Stream stream) {
        using (var sha=SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","").ToLowerInvariant();
    }

    // Read only the built-in release archive. Verify cached files before reuse.
    static string Prepare() {
        using(var data=Assembly.GetExecutingAssembly().GetManifestResourceStream("OpenLift.zip")) {
            string version="1.0.3-"+Hash(data).Substring(0,16);
            data.Position=0;
            string root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "OpenLift","Releases",version);
            Directory.CreateDirectory(root);
            using(var zip=new ZipArchive(data,ZipArchiveMode.Read)) {
                foreach(var entry in zip.Entries) {
                    if(entry.Name=="") continue;
                    if(!entry.FullName.StartsWith("OpenLift/",StringComparison.Ordinal)) throw new InvalidDataException();
                    string file=Path.GetFullPath(Path.Combine(root,entry.FullName.Substring("OpenLift/".Length)));
                    if(!file.StartsWith(root+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))
                        throw new InvalidDataException();
                    Directory.CreateDirectory(Path.GetDirectoryName(file));
                    string expected;
                    using(var src=entry.Open()) expected=Hash(src);
                    if(File.Exists(file)) {
                        using(var old=File.OpenRead(file)) if(Hash(old)==expected) continue;
                    }
                    string staging=Path.Combine(Path.GetDirectoryName(file),Guid.NewGuid().ToString("N")+".tmp");
                    try {
                        entry.ExtractToFile(staging);
                        using(var copy=File.OpenRead(staging))
                            if(Hash(copy)!=expected) throw new InvalidDataException("文件校验失败");
                        if(File.Exists(file)) File.Replace(staging,file,null);
                        else File.Move(staging,file);
                    } finally {
                        if(File.Exists(staging)) File.Delete(staging);
                    }
                }
            }
            return Path.Combine(root,"OpenLift.exe");
        }
    }

    static string FileArgument(string path) {
        string full=Path.GetFullPath(path);
        if(full.IndexOf('"')!=-1)throw new ArgumentException("无效文件名");
        return "\""+full+(full.EndsWith("\\")?"\\":"")+"\"";
    }

    [STAThread]
    static int Main(string[] args) {
        try {
            string exe;
            using(var mutex=new System.Threading.Mutex(false,@"Local\OpenLift.Bundle.1.0.3")) {
                try {
                    if(!mutex.WaitOne(TimeSpan.FromSeconds(60))) throw new IOException("正在准备运行文件，请稍后重试");
                } catch(System.Threading.AbandonedMutexException) {}
                try { exe=Prepare(); } finally { mutex.ReleaseMutex(); }
            }
            var start=new ProcessStartInfo(exe,String.Join(" ",args.Select(FileArgument))) {
                WorkingDirectory=Path.GetDirectoryName(exe),UseShellExecute=false
            };
            using(var process=Process.Start(start)) {
                if(process==null)throw new IOException("无法启动 OpenLift");
                return 0;
            }
        } catch(Exception err) {
            MessageBox.Show("无法启动 OpenLift 升阅。\n"+err.Message,"OpenLift 升阅 v1.0.3",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }
}
