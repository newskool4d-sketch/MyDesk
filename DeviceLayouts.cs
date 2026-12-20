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
            internal int TextSize=100;
            internal string Face="system";
            internal string Favorites="";
            internal Dictionary<string,string> Boards=new Dictionary<string,string>();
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
            var pc=new Layout {Theme=dark?"dark":"light"};
            ReadPreferences("pc",pc);
            cache.Add("pc",pc);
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
                ReadPreferences(next,layout);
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
            cache[Device]=new Layout {Mode=mode,Theme=theme,ForcePhone=shape=="phone",
                TextSize=previous.TextSize,Face=previous.Face,Favorites=previous.Favorites,Boards=previous.Boards};
            if(Device!="pc") WriteSmall(folder,"layout-"+Device+".txt","v1|"+mode+"|"+theme+"|"+shape);
            else if(previous.Theme!=theme) WriteSmall(folder,"theme.txt",theme);
            return true;
        }

        static bool ValidText(int size,string face)
        {
            return (size==90 || size==100 || size==110 || size==120) &&
                (face=="system" || face=="gothic" || face=="serif" || face=="mono");
        }
        static readonly HashSet<string> FavoriteIds=new HashSet<string>(
            "hwp excel ppt explorer codex antigravity claude chatgpt obsidian capture calc search calendar browser note taskmgr clipboard clock settings".Split(' '));
        static bool ValidFavorites(string ids)
        {
            if(ids==null || ids.Length>240)return false;
            if(ids=="")return true; // Use the original order for each layout.
            var seen=new HashSet<string>();
            foreach(var id in ids.Split(','))if(!FavoriteIds.Contains(id) || !seen.Add(id))return false;
            return true;
        }
        internal bool SaveFavorites(string revision,string ids)
        {
            if(revision!=Revision || !ValidFavorites(ids))return false;
            WriteSmall(folder,"favorites-"+Device+".txt","v1|"+ids);
            Current.Favorites=ids;
            return true;
        }
        // Opaque UI data only. The page validates the schema before rendering.
        // Device and mode are fixed keys. Executable paths are never resolved from a board.
        internal bool SaveBoard(string revision,string mode,string data)
        {
            if(revision!=Revision || !Valid(mode,"light","auto") || String.IsNullOrEmpty(data) ||
                data[0]!='{' || !data.EndsWith("}") || Encoding.UTF8.GetByteCount(data)>65536)return false;
            WriteSmall(folder,"board-"+Device+"-"+mode+".json",data);
            Current.Boards[mode]=data;
            return true;
        }
        void ReadPreferences(string device,Layout layout)
        {
            foreach(string mode in new[]{"A","B","C"}){
                string board=ReadSmall(folder,"board-"+device+"-"+mode+".json",65536);
                if(board.Length>0)layout.Boards[mode]=board;
            }
            string order=ReadSmall(folder,"favorites-"+device+".txt",256);
            if(order.StartsWith("v1|",StringComparison.Ordinal) && ValidFavorites(order.Substring(3)))
                layout.Favorites=order.Substring(3);
            var data=ReadSmall(folder,"text-"+device+".txt").Split('|');
            int size;
            if(data.Length==3 && data[0]=="v1" && Int32.TryParse(data[1],out size) && ValidText(size,data[2])){
                layout.TextSize=size;
                layout.Face=data[2];
            }
        }
        internal bool SaveText(string revision,int size,string face)
        {
            if(revision!=Revision || !ValidText(size,face))return false;
            WriteSmall(folder,"text-"+Device+".txt","v1|"+size+"|"+face);
            Current.TextSize=size;
            Current.Face=face;
            return true;
        }

        internal static string ReadSmall(string dir,string file,int limit=64)
        {
            try {
                var info=new FileInfo(Path.Combine(dir,file));
                if(info.Exists && info.Length<=limit)return File.ReadAllText(info.FullName,Encoding.UTF8).Trim();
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
