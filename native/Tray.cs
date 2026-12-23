using System;
using System.IO;
using System.Text;
using System.Windows.Forms;

// The preference belongs to this Windows user, independent of the active project.
sealed class MinimizeToTray : IDisposable {
    readonly Form form;
    readonly string preference;
    readonly NotifyIcon icon;
    readonly ContextMenuStrip menu;
    FormWindowState restoreState=FormWindowState.Normal;
    bool disposed, queued, restoring;

    public bool Enabled { get; private set; }
    public bool InTray { get { return icon.Visible; } }
    public MinimizeToTray(Form form,string data){
        this.form=form;
        preference=Path.Combine(data,"minimize-to-tray.txt");
        Enabled=true;
        try{
            bool value;
            if(File.Exists(preference)&&Boolean.TryParse(File.ReadAllText(preference,Encoding.UTF8).Trim(),out value))Enabled=value;
        }catch(IOException){}catch(UnauthorizedAccessException){}
        menu=new ContextMenuStrip();
        menu.Items.Add("打开 ChatVault",null,delegate{Restore();});
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("退出 ChatVault",null,delegate{form.Close();});
        icon=new NotifyIcon{Icon=form.Icon,Text="ChatVault · 会话搜索与项目记忆",ContextMenuStrip=menu};
        icon.MouseClick+=delegate(object sender,MouseEventArgs e){if(e.Button==MouseButtons.Left)Restore();};
        form.Resize+=WindowResized;
        form.Shown+=WindowResized;
        form.FormClosed+=WindowClosed;
    }
    public void SetEnabled(bool enabled){
        if(Enabled==enabled)return;
        Directory.CreateDirectory(Path.GetDirectoryName(preference));
        File.WriteAllText(preference,enabled?"true":"false",new UTF8Encoding(false));
        Enabled=enabled;
        if(!enabled&&InTray)Restore();
        else WindowResized(null,EventArgs.Empty);
    }
    void WindowResized(object sender,EventArgs e){
        if(disposed||restoring||form.IsDisposed||!form.IsHandleCreated)return;
        if(form.WindowState!=FormWindowState.Minimized){
            if(form.Visible){
                restoreState=form.WindowState;
                if(icon.Visible)icon.Visible=false;
            }
            return;
        }
        if(!Enabled||queued||!form.Visible||InTray)return;
        // Let Windows finish minimizing first. Keep the same WebView2 handle and all unsaved edits.
        queued=true;
        form.BeginInvoke((Action)delegate{
            queued=false;
            if(disposed||!Enabled||form.IsDisposed||!form.Visible||form.WindowState!=FormWindowState.Minimized)return;
            try{
                if(icon.Icon==null)return;
                icon.Visible=true;
                form.Hide();
            }catch(System.ComponentModel.Win32Exception){icon.Visible=false;}
        });
    }
    public void Restore(){
        if(disposed||form.IsDisposed)return;
        restoring=true;
        try{
            if(!form.Visible)form.Show();
            if(InTray||form.WindowState==FormWindowState.Minimized)form.WindowState=restoreState;
            form.Activate();
            icon.Visible=false;
        }finally{restoring=false;}
    }
    void WindowClosed(object sender,FormClosedEventArgs e){Dispose();}
    public void Dispose(){
        if(disposed)return;
        disposed=true;
        form.Resize-=WindowResized;
        form.Shown-=WindowResized;
        form.FormClosed-=WindowClosed;
        icon.Visible=false;icon.Dispose();menu.Dispose();
    }
}
