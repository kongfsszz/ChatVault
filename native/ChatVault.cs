using System;
using System.IO;
using System.Text;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;
using System.Threading;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Reflection;

[assembly:AssemblyTitle("ChatVault")]
[assembly:AssemblyProduct("ChatVault")]
[assembly:AssemblyVersion("0.4.0.0")]

sealed class ChatVault : Form {
    const string Page="https://chatvault.local/index.html";
    readonly WebView2 web=new WebView2();
    readonly string home=AppDomain.CurrentDomain.BaseDirectory;
    readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=Int32.MaxValue};
    readonly System.Windows.Forms.Timer timer=new System.Windows.Forms.Timer{Interval=400};
    readonly MinimizeToTray tray;
    Process worker;
    StreamWriter writer;
    bool leaving;
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [STAThread] static void Main(string[] args){
        if(args.Length==2&&args[0]=="--reminder"){
            Environment.ExitCode=Reminder.Run(new[]{args[1]});return;
        }
        try{SetProcessDpiAwarenessContext(new IntPtr(-4));}catch{}
        Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
        bool first;
        using(var signal=new EventWaitHandle(false,EventResetMode.AutoReset,@"Local\ChatVault.Main.01198",out first)){
            if(!first){signal.Set();return;}
            var window=new ChatVault(signal);
            if(Array.IndexOf(args,"--tray")>=0&&window.tray.Enabled)window.WindowState=FormWindowState.Minimized;
            Application.Run(window);
        }
    }
    ChatVault(EventWaitHandle signal){
        Text="ChatVault  ·  会话搜索与项目记忆"; Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        AutoScaleMode=AutoScaleMode.Dpi; AutoScaleDimensions=new SizeF(96,96);
        var rect=Screen.FromControl(this).WorkingArea;
        using(var g=CreateGraphics()){
            float f=g.DpiX/96f;
            MinimumSize=new Size(Math.Min((int)(790*f),rect.Width),Math.Min((int)(540*f),rect.Height));
            Size=new Size(Math.Min((int)(1420*f),(int)(rect.Width*.94)),Math.Min((int)(910*f),(int)(rect.Height*.93)));
        }
        StartPosition=FormStartPosition.CenterScreen;
        web.Dock=DockStyle.Fill; Controls.Add(web);
        tray=new MinimizeToTray(this,Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"ProjectMemory"));
        Activated+=delegate{if(!leaving&&web.CoreWebView2!=null)web.CoreWebView2.PostWebMessageAsJson("{\"event\":\"activate\"}");};
        timer.Tick+=delegate{
            if(!signal.WaitOne(0))return;
            tray.Restore();web.Focus();
            if(web.CoreWebView2!=null)web.CoreWebView2.PostWebMessageAsJson("{\"event\":\"focus\"}");
        };
        timer.Start();Shown+=Init;
    }
    void Fail(string message){
        if(leaving)return;
        leaving=true;
        MessageBox.Show(this,message,"ChatVault",MessageBoxButtons.OK,MessageBoxIcon.Warning);
        Close();
    }
    async void Init(object sender,EventArgs args){
        try{
            string data=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"ChatVault");
            Directory.CreateDirectory(data);
            string nodeFile=Path.Combine(home,"node.path");
            string node=File.Exists(nodeFile)?File.ReadAllText(nodeFile,Encoding.UTF8).Trim():"";
            if(!File.Exists(node)) {
                foreach(string location in (Environment.GetEnvironmentVariable("PATH")??"").Split(Path.PathSeparator)){
                    string dir=location.Trim().Trim('"');
                    if(String.IsNullOrEmpty(dir)||!Path.IsPathRooted(dir))continue;
                    string candidate=Path.Combine(dir,"node.exe");
                    if(File.Exists(candidate)){node=candidate;break;}
                }
            }
            if(!File.Exists(node)) throw new Exception("请先安装 Node.js 24 x64，并将 Node.js 加入 PATH。");
            var start=new ProcessStartInfo(node,"--no-warnings \""+Path.Combine(home,@"core\window.js")+"\""){
                WorkingDirectory=home,UseShellExecute=false,CreateNoWindow=true,
                RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,
                StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8
            };
            worker=new Process{StartInfo=start,EnableRaisingEvents=true};
            worker.OutputDataReceived+=delegate(object s,DataReceivedEventArgs a){
                if(leaving||a.Data==null||IsDisposed||!a.Data.StartsWith("{"))return;
                BeginInvoke((Action)delegate{if(!leaving&&web.CoreWebView2!=null)web.CoreWebView2.PostWebMessageAsJson(a.Data);});
            };
            worker.ErrorDataReceived+=delegate{};
            worker.Exited+=delegate{
                if(!leaving&&!IsDisposed)BeginInvoke((Action)delegate{Fail("本地服务已停止。请检查 Node.js 24 及本机数据目录，再重新打开。");});
            };
            worker.Start();
            writer=new StreamWriter(worker.StandardInput.BaseStream,new UTF8Encoding(false)){AutoFlush=true};
            worker.BeginOutputReadLine();worker.BeginErrorReadLine();
            var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(data,"Window"));
            await web.EnsureCoreWebView2Async(env);
            var core=web.CoreWebView2;
            core.Settings.AreDevToolsEnabled=false;
            core.Settings.IsStatusBarEnabled=false;
            core.Settings.IsPasswordAutosaveEnabled=false;
            core.Settings.IsGeneralAutofillEnabled=false;
            core.Settings.IsSwipeNavigationEnabled=false;
            core.Settings.AreBrowserAcceleratorKeysEnabled=false;
            core.Settings.AreDefaultContextMenusEnabled=false;
            core.SetVirtualHostNameToFolderMapping("chatvault.local",Path.Combine(home,"ui"),CoreWebView2HostResourceAccessKind.DenyCors);
            core.NewWindowRequested+=delegate(object s,CoreWebView2NewWindowRequestedEventArgs e){e.Handled=true;};
            core.NavigationStarting+=delegate(object s,CoreWebView2NavigationStartingEventArgs e){if(e.Uri!=Page)e.Cancel=true;};
            core.PermissionRequested+=delegate(object s,CoreWebView2PermissionRequestedEventArgs e){e.State=CoreWebView2PermissionState.Deny;};
            core.WebMessageReceived+=OnMessage;
            core.Navigate(Page);
        }catch(Exception e){Fail("启动失败。\n"+e.Message);}
    }
    public class Request {
        public int id{get;set;} public string op{get;set;}
        public string value{get;set;}
    }
    void OnMessage(object sender,CoreWebView2WebMessageReceivedEventArgs e){
        if(e.Source!=Page||leaving)return;
        int rid=0;
        try{
            string raw=e.WebMessageAsJson;
            var m=json.Deserialize<Request>(raw);rid=m.id;
            bool done=true;
            switch(m.op){
              case "trayPreference":
                if(m.value!=null){
                    bool enabled;
                    if(!Boolean.TryParse(m.value,out enabled))throw new Exception("无效的托盘设置");
                    tray.SetEnabled(enabled);
                }
                done=tray.Enabled;
                break;
              case "folder":
                using(var picker=new FolderBrowserDialog{Description="选择项目目录",ShowNewFolderButton=false}){
                    string selected=picker.ShowDialog(this)==DialogResult.OK?picker.SelectedPath:"";
                    web.CoreWebView2.PostWebMessageAsJson(json.Serialize(new {id=rid,ok=true,value=selected}));
                }
                return;
              case "open":
                Guid id;
                if(!Guid.TryParseExact(m.value,"D",out id))throw new Exception("无效的会话 ID");
                Process.Start(new ProcessStartInfo("codex://threads/"+id.ToString("D")){UseShellExecute=true});break;
              case "copy":
                Clipboard.SetText(m.value);break;
              case "save":
                using(var box=new SaveFileDialog{Filter="Markdown (*.md)|*.md",FileName="ChatVault-"+DateTime.Now.ToString("yyyyMMdd-HHmm")+".md",OverwritePrompt=true,AddExtension=true}){
                    done=box.ShowDialog(this)==DialogResult.OK;
                    if(done){
                        if(!String.Equals(Path.GetExtension(box.FileName),".md",StringComparison.OrdinalIgnoreCase))throw new Exception("请选择 .md 文件");
                        File.WriteAllText(box.FileName,m.value,new UTF8Encoding(false));
                    }
                }break;
              default:writer.WriteLine(raw);return;
            }
            web.CoreWebView2.PostWebMessageAsJson(json.Serialize(new {id=rid,ok=true,value=done}));
        }catch(Exception ex){
            web.CoreWebView2.PostWebMessageAsJson(json.Serialize(new {id=rid,ok=false,error=ex.Message}));
        }
    }
    protected override void OnFormClosing(FormClosingEventArgs e){
        leaving=true;timer.Stop();
        try{if(writer!=null)writer.Close();}catch{}
        try{if(worker!=null&&!worker.HasExited)worker.StandardInput.Close();}catch{}
        base.OnFormClosing(e);
    }
}
