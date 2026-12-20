using System;
using System.Collections.Generic;
using System.IO;
using System.Text;

namespace MyDesk
{
    // No USB serials, display numbers, account details or window titles on disk.
    internal sealed class DeviceLayouts
    {
        internal sealed class Layout
        {
            internal string Mode="A";
            internal string Theme;
            internal bool ForcePhone;
        }

        readonly string folder;
        readonly Dictionary<string,Layout> cache=new Dictionary<string,Layout>();
        int generation;
        internal string Device {get;private set;}
        internal Layout Current {get {return cache[Device];}}
        internal string Revision {get {return generation.ToString(System.Globalization.CultureInfo.InvariantCulture);}}

        internal DeviceLayouts(string folder,bool dark)
        {
            this.folder=folder;
            Device="pc";
            cache.Add("pc",new Layout {Theme=dark?"dark":"light"});
        }

        static bool Valid(string mode,string theme,string shape)
        {
            return (mode=="A" || mode=="B" || mode=="C") &&
                (theme=="light" || theme=="dark") && (shape=="auto" || shape=="phone");
        }

        // Only allow fixed device classes. Never accept a path or device from the web UI.
        internal bool Select(string kind)
        {
            string next=kind=="iphone" || kind=="ipad" ? kind : "pc";
            if(next==Device)return false;
            if(!cache.ContainsKey(next)) {
                var layout=new Layout {Theme=cache["pc"].Theme};
                var data=ReadSmall(folder,"layout-"+next+".txt").Split('|');
                if(data.Length==4 && data[0]=="v1" && Valid(data[1],data[2],data[3])) {
                    layout.Mode=data[1];
                    layout.Theme=data[2];
                    layout.ForcePhone=data[3]=="phone";
                }
                cache.Add(next,layout);
            }
            Device=next;
            generation++;
            return true;
        }

        internal bool Save(string revision,string mode,string theme,string shape)
        {
            if(revision!=Revision || !Valid(mode,theme,shape))return false;
            var previous=Current;
            cache[Device]=new Layout {Mode=mode,Theme=theme,ForcePhone=shape=="phone"};
            if(Device!="pc") WriteSmall(folder,"layout-"+Device+".txt","v1|"+mode+"|"+theme+"|"+shape);
            else if(previous.Theme!=theme) WriteSmall(folder,"theme.txt",theme);
            return true;
        }

        internal static string ReadSmall(string dir,string file)
        {
            try {
                var info=new FileInfo(Path.Combine(dir,file));
                if(info.Exists && info.Length<=64)return File.ReadAllText(info.FullName,Encoding.UTF8).Trim();
            } catch(IOException) {}
              catch(UnauthorizedAccessException) {}
              catch(System.Security.SecurityException) {}
            return "";
        }

        internal static void WriteSmall(string dir,string file,string text)
        {
            Directory.CreateDirectory(dir);
            string path=Path.Combine(dir,file);
            string tmp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
            try {
                File.WriteAllText(tmp,text,new UTF8Encoding(false));
                if(File.Exists(path))File.Replace(tmp,path,null);
                else File.Move(tmp,path);
            } finally {if(File.Exists(tmp))File.Delete(tmp);}
        }
    }
}
