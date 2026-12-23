using System;
using System.Drawing;
using System.Text;
using System.Windows.Forms;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;

sealed class Reminder : Form {
    public class Request { public string note{get;set;} public string request{get;set;} public bool preview{get;set;} }
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr mode);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h,int mode);
    protected override bool ShowWithoutActivation { get{return true;} }
    protected override CreateParams CreateParams {
        get { var cp=base.CreateParams;cp.ExStyle|=0x08000000|0x00000080;cp.ClassStyle|=0x20000;return cp; }
    }
    readonly Timer clock=new Timer{Interval=1000};
    int remaining=35;
    float scale;
    int result;
    Color ink=Color.FromArgb(26,43,71),muted=Color.FromArgb(79,96,125),blue=Color.FromArgb(56,79,180);
    int S(int v){return (int)Math.Round(v*scale);}
    Font Face(float sz,bool bold){return new Font("Microsoft YaHei UI",sz*scale,bold?FontStyle.Bold:FontStyle.Regular,GraphicsUnit.Pixel);}
    Label TextLine(string text,int y,int size,Color color,bool bold=false){
        var l=new Label{Text=text,AutoEllipsis=true,UseMnemonic=false,Font=Face(size,bold),ForeColor=color,TextAlign=ContentAlignment.MiddleLeft};
        l.SetBounds(S(21),S(y),S(366),S(size+14));Controls.Add(l);return l;
    }
    Button Action(string title,int x,int y,int w,bool primary,EventHandler fn){
        var b=new Button{Text=title,FlatStyle=FlatStyle.Flat,UseVisualStyleBackColor=false,
          Font=Face(13,primary),BackColor=primary?blue:Color.White,ForeColor=primary?Color.White:muted,
          Cursor=Cursors.Hand,TabStop=false};
        b.FlatAppearance.BorderSize=primary?0:1;
        b.FlatAppearance.BorderColor=Color.FromArgb(219,226,240);
        b.FlatAppearance.MouseOverBackColor=primary?Color.FromArgb(45,64,157):Color.FromArgb(237,242,255);
        b.SetBounds(S(x),S(y),S(w),S(35));b.Click+=fn;Controls.Add(b);return b;
    }
    void End(int code){result=code;clock.Stop();Close();}
    Reminder(Request info){
        Text="ChatVault · 总结提醒";AutoScaleMode=AutoScaleMode.None;
        FormBorderStyle=FormBorderStyle.None;StartPosition=FormStartPosition.Manual;
        ShowInTaskbar=false;TopMost=true;BackColor=Color.White;
        var bounds=Screen.PrimaryScreen.WorkingArea;
        using(var g=CreateGraphics()){scale=Math.Min(g.DpiX/96f,Math.Min(bounds.Width/458f,bounds.Height/280f));}
        ClientSize=new Size(S(424),S(211));
        Location=new Point(bounds.Right-Width-S(18),bounds.Bottom-Height-S(18));
        Paint+=delegate(object o,PaintEventArgs e){
            using(var pen=new Pen(Color.FromArgb(191,204,232)))e.Graphics.DrawRectangle(pen,0,0,Width-1,Height-1);
            using(var brush=new SolidBrush(blue))e.Graphics.FillRectangle(brush,0,0,Width,S(4));
        };
        TextLine("ChatVault   /   "+(info.preview?"提醒预览":"总结提醒"),12,13,blue,true);
        var close=Action("×",382,10,32,false,delegate{End(0);});
        close.FlatAppearance.BorderSize=0;close.AccessibleName="关闭提醒";close.Font=Face(20,false);
        TextLine("现在适合记下这段进展",44,20,ink,true);
        var note=TextLine(info.note,80,14,muted);
        Action("进入记忆库",21,119,115,true,delegate{End(info.preview?0:10);});
        Action("复制总结请求",145,119,119,false,delegate{
            if(info.preview){End(0);return;}
            try{
                Clipboard.SetText(info.request);note.Text="已复制，粘贴到刚才的 Codex 会话即可。";
                note.ForeColor=Color.FromArgb(11,114,94);result=40;remaining=3;
            }catch{note.Text="复制失败，可从记忆库打开原会话。";}
        });
        Action("30 分钟后提醒",273,119,130,false,delegate{End(info.preview?0:20);});
        var mute=Action("本会话不再提醒",267,164,142,false,delegate{End(info.preview?0:30);});
        mute.FlatAppearance.BorderSize=0;
        var footer=TextLine(info.preview?"预览不会改变记录":"未自动写入项目记忆",168,12,muted);
        footer.Width=S(225);
        // Some hosts supply SW_HIDE for child processes. Never activate the notice.
        Shown+=delegate{BeginInvoke((Action)delegate{
            if(!IsDisposed&&!IsWindowVisible(Handle))ShowWindow(Handle,4);
        });};
        clock.Tick+=delegate{
            if((result==40||!Bounds.Contains(Cursor.Position))&&--remaining<=0)End(result);
        };
        clock.Start();
    }
    public static int Run(string[] args){
        try{
            if(args.Length!=1)return 1;
            try{SetProcessDpiAwarenessContext(new IntPtr(-4));}catch{}
            Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
            bool verify=args[0]=="--self-check";
            var info=verify?new Request{preview=true,note="显示检查，稍后自动关闭"}:
                new JavaScriptSerializer().Deserialize<Request>(Encoding.UTF8.GetString(Convert.FromBase64String(args[0])));
            using(var app=new Reminder(info)){
                if(verify){
                    app.clock.Interval=650;
                    app.clock.Tick+=delegate{app.End(!IsWindowVisible(app.Handle)?2:GetForegroundWindow()==app.Handle?3:0);};
                }
                Application.Run(app);return app.result;
            }
        }catch{return 1;}
    }
}
