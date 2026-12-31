using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.VisualBasic.ApplicationServices;

[assembly: System.Reflection.AssemblyProduct("OpenLift")]
[assembly: System.Reflection.AssemblyInformationalVersion("1.0.3")]
[assembly: System.Reflection.AssemblyTitle("OpenLift 升阅  v1.0.3")]
#if TEST
[assembly: System.Reflection.AssemblyVersion("91.0.3.0")]
#else
[assembly: System.Reflection.AssemblyVersion("1.0.3.0")]
#endif

sealed class ReaderApp : WindowsFormsApplicationBase {
    ReaderApp() {
        IsSingleInstance=true;
        EnableVisualStyles=true;
        ShutdownStyle=ShutdownMode.AfterMainFormCloses;
    }
    protected override void OnCreateMainForm() { MainForm=new Viewer(CommandLineArgs.ToArray()); }
    protected override void OnStartupNextInstance(StartupNextInstanceEventArgs e) {
        var viewer=(Viewer)MainForm;
        if (viewer.WindowState==FormWindowState.Minimized) viewer.WindowState=FormWindowState.Normal;
        viewer.MoreFiles(e.CommandLine.ToArray());
        e.BringToForeground=true;
        base.OnStartupNextInstance(e);
    }
    [STAThread]
    static void Main(string[] args) {
#if !TEST
        if(Updates.TryRedirect(args))return;
#endif
        Application.SetCompatibleTextRenderingDefault(false);
        var files=new List<string>();
        foreach(string path in args) {
            try { files.Add(Path.GetFullPath(path)); }
            catch(ArgumentException) { MessageBox.Show("文件路径无效","OpenLift 升阅"); }
            catch(NotSupportedException) { MessageBox.Show("不支持该路径","OpenLift 升阅"); }
            catch(PathTooLongException) { MessageBox.Show("路径过长","OpenLift 升阅"); }
        }
        new ReaderApp().Run(files.ToArray());
    }
}

sealed class Viewer : Form {
    const string Page = "https://openlift.local/index.html";
    const string Markdown = ".md .markdown .mdown .mkd .mkdn .mdx";
    const string Other = ".txt .text .log .json .csv .js .ts .py .xml .yml .yaml .css .html .cs .ini .toml .sql .rs .cpp .c .go .java .sh .ps1";
    static readonly string[] Types = (Markdown + " " + Other).Split(' ');
    readonly WebView2 view = new WebView2();
    readonly List<string> pending=new List<string>();
    bool ready;
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
    readonly HashSet<string> opened = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    CoreWebView2 web;
    string active;
    DateTime modified;
    readonly Timer watch = new Timer { Interval = 1500 };
    bool saving;
    readonly Updates updates;

    internal void MoreFiles(string[] files) {
        if(!ready) pending.AddRange(files);
        else foreach(var file in files) ReadDocument(file);
    }

    internal Viewer(string[] files) {
        updates=new Updates(Send);
        pending.AddRange(files);
        Text = "OpenLift 升阅  v1.0.3";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        float scale;
        using (Graphics g = CreateGraphics()) scale = g.DpiX / 96f;
        var area = Screen.FromControl(this).WorkingArea;
        MinimumSize = new Size((int)(670*scale),(int)(430*scale));
        Size = new Size(Math.Min((int)(1210*scale), (int)(area.Width*.94)), Math.Min((int)(850*scale), (int)(area.Height*.93)));
        view.Dock = DockStyle.Fill;
        Controls.Add(view);
        BackColor=Color.FromArgb(11,11,12);
        view.DefaultBackgroundColor=BackColor;
        SetTheme(true);
        Shown += Initialize;
        watch.Tick += delegate {
            if (active == null || WindowState==FormWindowState.Minimized || saving) return;
            DateTime last = File.GetLastWriteTimeUtc(active);
            if (last != modified && File.Exists(active)) {
                modified = last;
                ReadDocument(active, true);
            }
        };
        FormClosing += (s,e) => {
            if(ready && !exitAllowed){
                e.Cancel=true;
                Send(new { type="requestClose" });
            }
        };
        FormClosed += delegate { watch.Dispose(); };
    }

    async void Initialize(object sender, EventArgs e) {
        try {
            var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"OpenLift","Profile");
#if TEST
            data = Path.Combine(Application.StartupPath,"test-profile");
            Opacity=0;
            ShowInTaskbar=false;
#endif
            var env = await CoreWebView2Environment.CreateAsync(null, data);
            await view.EnsureCoreWebView2Async(env);
            web = view.CoreWebView2;
            view.AllowExternalDrop=true;
            web.SetVirtualHostNameToFolderMapping("openlift.local", Path.Combine(Application.StartupPath,"reader"), CoreWebView2HostResourceAccessKind.Deny);
            web.Settings.AreDevToolsEnabled = false;
            web.Settings.AreDefaultContextMenusEnabled = false;
            web.Settings.AreBrowserAcceleratorKeysEnabled = false;
            web.Settings.IsZoomControlEnabled = false;
            web.Settings.IsStatusBarEnabled = false;
            web.Settings.AreHostObjectsAllowed = false;
            web.NavigationStarting += (s,a) => a.Cancel = a.Uri != Page;
            web.NewWindowRequested += (s,a) => a.Handled = true;
            web.PermissionRequested += (s,a) => a.State = CoreWebView2PermissionState.Deny;
            web.WebMessageReceived += Receive;
            web.Navigate(Page);
        } catch(Exception ex) {
            MessageBox.Show("启动失败，请检查 WebView2 运行时和程序目录。\n"+ex.Message, Text);
            Close();
        }
    }

    void Send(object payload) {
        if (!IsDisposed) web.PostWebMessageAsJson(json.Serialize(payload));
    }
    void Error(string message) { Send(new { type="error", message }); }
    static string Full(string path) {
        if (String.IsNullOrWhiteSpace(path) || path.StartsWith(@"\\") || path.StartsWith("//"))
            throw new IOException("请选择本地文件");
        string file = Path.GetFullPath(path);
        if (file.StartsWith(@"\\") || file.IndexOf(':',2) >= 0) throw new IOException("路径无效");
        return file;
    }

    void ReadDocument(string path, bool refresh=false, string hash="") {
        try {
            var file = Full(path);
            var ext = Path.GetExtension(file).ToLowerInvariant();
            if (!Types.Contains(ext)) throw new IOException("不支持该格式，请打开 Markdown 或文本文件");
            var info = new FileInfo(file);
            if (!info.Exists) throw new IOException("找不到文件，请检查路径");
            if (info.Length > 10*1024*1024) throw new IOException("文档超过 10 MB，请选择较小的文件");
            byte[] bytes;
            using (var fs = File.Open(file,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete))
            using (var br = new BinaryReader(fs)) bytes = br.ReadBytes((int)info.Length);
            string text, encoding;
            try {
                using (var reader = new StreamReader(new MemoryStream(bytes),new UTF8Encoding(false,true),true)) {
                    text = reader.ReadToEnd();
                    encoding = reader.CurrentEncoding.WebName.ToUpperInvariant();
                }
            } catch (DecoderFallbackException) {
                text = Encoding.GetEncoding(54936).GetString(bytes);
                encoding = "GB18030";
            }
            if (text.IndexOf('\0') >= 0) throw new IOException("文件包含二进制数据，无法按文本显示");
            bool bom=bytes.Length>=3 && bytes[0]==239 && bytes[1]==187 && bytes[2]==191;
            opened.Add(file);
            Send(new { type="file", path=file, name=info.Name, text, encoding, bom, ext=ext.TrimStart('.'),
                markdown=Markdown.Split(' ').Contains(ext),refresh,hash,stamp=info.LastWriteTimeUtc.Ticks.ToString() });
        } catch(Exception ex) { Error(Path.GetFileName(path)+" · "+ex.Message); }
    }

    [System.Runtime.InteropServices.DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr hwnd,int attr,ref int value,int size);
    void SetTheme(bool dark) {
        int value=dark?1:0;
        if(DwmSetWindowAttribute(Handle,20,ref value,4)!=0)DwmSetWindowAttribute(Handle,19,ref value,4);
        int color=dark?0x0c0b0b:0xffffff;
        DwmSetWindowAttribute(Handle,35,ref color,4);
    }
    string rootFolder;
    void PickFolder(){
#if TEST
        rootFolder=Application.StartupPath;
#else
        using(var picker=new FolderBrowserDialog {Description="选择文档文件夹",ShowNewFolderButton=false}){
            if(picker.ShowDialog(this)!=DialogResult.OK)return;
            rootFolder=Full(picker.SelectedPath);
        }
#endif
        ListFolder(rootFolder);
    }
    void ListFolder(string path){
        if(rootFolder==null)return;
        string dir=Full(path);
        string root=rootFolder.TrimEnd(Path.DirectorySeparatorChar);
        if(!dir.Equals(rootFolder,StringComparison.OrdinalIgnoreCase)&&
            !dir.StartsWith(root+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))return;
        var info=new DirectoryInfo(dir);
        var entries=info.EnumerateFileSystemInfos()
            .Where(f=>(f.Attributes & (FileAttributes.Hidden|FileAttributes.ReparsePoint|FileAttributes.System))==0 &&
                  (f is DirectoryInfo||Types.Contains(f.Extension.ToLowerInvariant())))
            .OrderByDescending(f=>f is DirectoryInfo).ThenBy(f=>f.Name,StringComparer.CurrentCultureIgnoreCase)
            .Select(f=>new {name=f.Name,path=f.FullName,folder=f is DirectoryInfo}).ToArray();
        string parent=dir.TrimEnd(Path.DirectorySeparatorChar).Equals(root,StringComparison.OrdinalIgnoreCase)?"":info.Parent.FullName;
        Send(new {type="folder",dir,parent,entries});
    }
    void ChooseFiles() {
        using(var picker = new OpenFileDialog {
            Title="打开文档", Multiselect=true, RestoreDirectory=true,
            InitialDirectory=active==null?Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments):Path.GetDirectoryName(active),
            Filter="所有支持的文档|"+String.Join(";",Types.Select(t=>"*"+t))+"|Markdown|*.md;*.markdown;*.mdown;*.mkd;*.mkdn;*.mdx|纯文本|*.txt;*.log"
        }) {
            if (picker.ShowDialog(this)==DialogResult.OK)
                foreach(var path in picker.FileNames) ReadDocument(path);
        }
    }

    void Relative(string source,string value,string token,bool image) {
        if (!opened.Contains(source)) return;
        string dir=Path.GetDirectoryName(source)+Path.DirectorySeparatorChar;
        string[] parts=value.Split(new[]{'#'},2);
        string local=Uri.UnescapeDataString(parts[0].Split('?')[0]).Replace('/','\\');
        if (Path.IsPathRooted(local) || local.Contains(":")) throw new IOException("只支持本地相对路径");
        string target=Full(Path.Combine(dir,local));
        if (image) {
            string ext=Path.GetExtension(target).ToLowerInvariant().TrimStart('.');
            if (!target.StartsWith(dir,StringComparison.OrdinalIgnoreCase) ||
                !"png jpg jpeg gif bmp webp avif".Split(' ').Contains(ext) ||
                !File.Exists(target) || new FileInfo(target).Length>12*1024*1024) throw new IOException();
            string mime=ext=="jpg"?"jpeg":ext;
            Send(new { type="image",token,src="data:image/"+mime+";base64,"+Convert.ToBase64String(File.ReadAllBytes(target)) });
        } else ReadDocument(target,false,parts.Length==2?parts[1]:"");
    }

    Task<bool> WritePdf(string path) {
        var settings=web.Environment.CreatePrintSettings();
        settings.ShouldPrintBackgrounds=true;
        settings.ShouldPrintHeaderAndFooter=false;
        settings.PageWidth=8.27; settings.PageHeight=11.69;
        return web.PrintToPdfAsync(path,settings);
    }
    bool exitAllowed;
    string FileTarget(string title,string name,string filter,string ext) {
        using(var dialog=new SaveFileDialog {
            Title=title, Filter=filter, DefaultExt=ext, FileName=Path.GetFileName(name),
            RestoreDirectory=true,OverwritePrompt=true,
            InitialDirectory=active==null?Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments):Path.GetDirectoryName(active)
        }) {
            return dialog.ShowDialog(this)==DialogResult.OK ? Full(dialog.FileName) : null;
        }
    }
    static void AtomicWrite(string path,byte[] bytes) {
        string tmp=Path.Combine(Path.GetDirectoryName(path),".openlift-"+Guid.NewGuid()+".tmp");
        try {
            File.WriteAllBytes(tmp,bytes);
            if(File.Exists(path)) File.Replace(tmp,path,null);
            else File.Move(tmp,path);
        } finally { if(File.Exists(tmp))File.Delete(tmp); }
    }
    void SaveText(Dictionary<string,string> m) {
        string path=m["path"],original=path;
        bool copy=m["type"]=="saveAs" || path.Length==0;
        if(path.Length>0 && !opened.Contains(path)) throw new IOException("请重新打开该文档");
        if(copy) {
            string ext=Path.GetExtension(m["name"]).TrimStart('.');
            string filter="Markdown|*.md|文本文件|*.txt";
            if(ext!="md")filter="原格式|*."+ext+"|"+filter;
#if TEST
            path=Path.Combine(Application.StartupPath,"保存测试.md");
#else
            path=FileTarget("另存为",m["name"],filter,ext);
#endif
            if(path==null){Send(new {type="cancel"});return;}
        }
        bool same=String.Equals(path,original,StringComparison.OrdinalIgnoreCase);
        if(!same && json.Deserialize<string[]>(m["other"]).Contains(path,StringComparer.OrdinalIgnoreCase))
            throw new IOException("该文件已在其他标签打开，请选择另一个文件名");
        string suffix=Path.GetExtension(path).ToLowerInvariant();
        if(!Types.Contains(suffix))throw new IOException("请选择支持的文本或 Markdown 扩展名");
        string text=m["text"];
        if(m["eol"]=="crlf")text=text.Replace("\n","\r\n");
        else if(m["eol"]=="cr")text=text.Replace("\n","\r");
        Encoding code=new UTF8Encoding(same && m["bom"]=="true",true);
        if(same && m["encoding"]!="UTF-8")
            code=Encoding.GetEncoding(m["encoding"],EncoderFallback.ExceptionFallback,DecoderFallback.ExceptionFallback);
        byte[] bytes=code.GetPreamble().Concat(code.GetBytes(text)).ToArray();
        if(bytes.Length>10*1024*1024)throw new IOException("文档超过 10 MB，请缩小后再保存");
        if(same && (!File.Exists(path)||File.GetLastWriteTimeUtc(path).Ticks.ToString()!=m["stamp"]))
            throw new IOException("磁盘文件已变更，请用“另存为”保留你的修改");
        AtomicWrite(path,bytes);
        opened.Add(path);
        var info=new FileInfo(path);
        if(path==active)modified=info.LastWriteTimeUtc;
        Send(new {type="saved",path,name=info.Name,stamp=info.LastWriteTimeUtc.Ticks.ToString(),
            encoding=code.WebName.ToUpperInvariant(),bom=code.GetPreamble().Length>0,
            ext=suffix.TrimStart('.'),markdown=Markdown.Split(' ').Contains(suffix)});
    }
    async Task Export(Dictionary<string,string> m) {
        if(saving)return;
        saving=true;
        try {
            string ext=m["type"];
            string label=ext=="pdf"?"PDF":ext=="docx"?"Word":"TXT";
#if TEST
            string path=Path.Combine(Application.StartupPath,"sample."+ext);
#else
            string path=FileTarget("导出 "+label,Path.GetFileNameWithoutExtension(m["name"])+"."+ext,label+" 文件|*."+ext,ext);
#endif
            if(path==null)return;
            if(!String.Equals(Path.GetExtension(path),"."+ext,StringComparison.OrdinalIgnoreCase))
                throw new IOException("请使用 ."+ext+" 扩展名");
            if(json.Deserialize<string[]>(m["other"]).Contains(path,StringComparer.OrdinalIgnoreCase))
                throw new IOException("不能覆盖已打开的文档，请另选文件名");
            if(ext=="pdf") {
                if(!await WritePdf(path))throw new IOException("导出失败，请检查目标文件是否已被占用");
            } else AtomicWrite(path,ext=="docx"?Convert.FromBase64String(m["data"]):new UTF8Encoding(false).GetBytes(m["data"]));
            Send(new {type="notice",message="已导出 "+Path.GetFileName(path)});
        } finally { saving=false;Send(new {type="exportEnd"}); }
    }

    void CheckLocal() {
        using(var picker=new OpenFileDialog {Title="选择已下载的 OpenLift.exe 核对版本",Filter="OpenLift 程序|OpenLift.exe",RestoreDirectory=true}) {
            if(picker.ShowDialog(this)!=DialogResult.OK)return;
            var info=FileVersionInfo.GetVersionInfo(picker.FileName);
            if(info.ProductName!="OpenLift"){
                Send(new {type="version",message="请选择 OpenLift 的发布程序。"});return;
            }
            var candidate=new Version(info.FileMajorPart,info.FileMinorPart,info.FileBuildPart);
            var current=new Version(Application.ProductVersion);
            Send(new {type="version",message="所选版本 v"+candidate+" · "+(candidate>current?"有新版，请退出后使用新版完整目录":candidate<current?"比当前版本更早":"与当前版本相同")});
        }
    }

    void Receive(object sender, CoreWebView2WebMessageReceivedEventArgs e) {
        if (e.Source!=Page) return;
        var msg=json.Deserialize<Dictionary<string,string>>(e.WebMessageAsJson);
        var dropped=new List<string>();
        if (msg["type"]=="drop")
            foreach (var item in e.AdditionalObjects.OfType<CoreWebView2File>()) dropped.Add(item.Path);
        // Show modal dialogs only after the WebView2 callback has returned.
        BeginInvoke(new Action(async delegate {
            try {
                switch(msg["type"]) {
                    case "ready":
                        ready=true;
                        foreach(var file in pending) ReadDocument(file);
                        pending.Clear();
                        view.Focus();
                        break;
                    case "open": ChooseFiles(); break;
                    case "folder": PickFolder(); break;
                    case "browse": ListFolder(msg["path"]); break;
                    case "theme": SetTheme(msg["mode"]=="dark"); break;
                    case "home": watch.Stop();active=null;Text="OpenLift 升阅  v1.0.3";break;
                    case "drop": foreach(var file in dropped) ReadDocument(file); break;
                    case "recent": ReadDocument(msg["path"]); break;
                    case "reload": if(active!=null) ReadDocument(active,true); break;
                    case "active":
                        active=opened.Contains(msg["path"])?msg["path"]:null;
                        Text="OpenLift 升阅  v1.0.3   —   "+msg["name"];
                        watch.Stop();
                        if(active!=null) {
                            modified=new DateTime(long.Parse(msg["stamp"]),DateTimeKind.Utc);
                            watch.Start();
                        }
                        break;
                    case "paste": Send(new {type="paste",text=Clipboard.GetText()}); break;
                    case "copy": Clipboard.SetText(msg["text"]); Send(new {type="notice",message="已复制到剪贴板"}); break;
                    case "image": Relative(msg["path"],msg["url"],msg["token"],true); break;
                    case "link": Relative(msg["path"],msg["url"],"",false); break;
                    case "browser":
                        Uri uri;
                        if(Uri.TryCreate(msg["url"],UriKind.Absolute,out uri) && (uri.Scheme=="https" || uri.Scheme=="http"))
                            Process.Start(new ProcessStartInfo(uri.AbsoluteUri){UseShellExecute=true});
                        break;
                    case "exit": exitAllowed=true; Close(); break;
                    case "checkUpdate": await updates.Check();break;
                    case "installUpdate":
                        if(!saving&&updates.Install()){exitAllowed=true;Close();}
                        break;
                    case "checkVersion": CheckLocal(); break;
                    case "save": case "saveAs": SaveText(msg); break;
                    case "pdf": case "docx": case "txt": await Export(msg); break;
                    case "print": web.ShowPrintUI(CoreWebView2PrintDialogKind.System); break;
#if TEST
                    case "export-test":
                        bool ok=await WritePdf(Path.Combine(Application.StartupPath,"sample.pdf"));
                        Send(new {type="test-export",ok}); break;
                    case "edit-sample":
                        File.AppendAllText(Path.Combine(Application.StartupPath,"sample.md"),"\n\n## 刷新测试\n");
                        break;
                    case "result":
                        File.WriteAllText(Path.Combine(Application.StartupPath,"result.json"),msg["text"]);
                        exitAllowed=true; Close(); break;
#endif
                }
            } catch(Exception ex) {
                if(msg["type"]=="image") Send(new {type="image",token=msg["token"],src=""});
                else { if(msg["type"]=="save"||msg["type"]=="saveAs")Send(new {type="cancel"}); Error(ex.Message); }
            }
        }));
    }
}
