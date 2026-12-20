using System;
using System.IO;
using MyDesk;

class DeviceLayoutsTest
{
    static int checks;
    static void Check(bool ok,string why)
    {
        if(!ok)throw new Exception(why);
        checks++;
    }

    static void Main()
    {
        var folder=Path.Combine("test-output","profiles-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(folder);
        var initial=new DeviceLayouts(folder,true);
        Check(initial.Device=="pc" && initial.Current.Theme=="dark","legacy theme");
        Check(initial.Select("iphone") && initial.Current.Mode=="A" && initial.Current.Theme=="dark","first use");
        string old=initial.Revision;
        Check(initial.Save(old,"B","light","phone"),"save phone");
        Check(!initial.Select("iphone") && initial.Revision==old,"rotation");
        string file=Path.Combine(folder,"layout-iphone.txt");
        var savedAt=File.GetLastWriteTimeUtc(file);
        Check(initial.Select(null) && initial.Select("iphone") && initial.Current.Mode=="B" &&
            initial.Current.Theme=="light" && initial.Current.ForcePhone,"same-device reconnect");
        Check(!initial.Save(old,"A","light","phone") && initial.Current.Mode=="B" &&
            File.GetLastWriteTimeUtc(file)==savedAt && File.ReadAllText(file)=="v1|B|light|phone",
            "reconnect and stale A must not overwrite B");
        Check(initial.Select("ipad") && initial.Current.Mode=="A" && initial.Current.Theme=="dark" &&
            !initial.Current.ForcePhone,"tablet defaults");
        Check(!initial.Save(old,"C","light","auto"),"ignore stale command");
        Check(initial.Save(initial.Revision,"C","dark","auto"),"save tablet");
        Check(!initial.Save(initial.Revision,"D","dark","auto"),"invalid mode");
        Check(!initial.Save(initial.Revision,"B","invalid","auto"),"invalid theme");
        Check(!initial.Save(initial.Revision,"A","light","other"),"invalid shape");
        Check(initial.Select(null) && initial.Device=="pc" && initial.Current.Mode=="A","return to desktop");
        Check(!initial.Select("../iphone"),"unrecognized key");
        Check(initial.Save(initial.Revision,"C","light","auto"),"desktop");
        Check(File.ReadAllText(Path.Combine(folder,"theme.txt"))=="light","desktop theme separate");
        Check(Directory.GetFiles(folder).Length==3,"fixed paths");
        Check(initial.SaveFavorites(initial.Revision,"calc,excel,claude"),"save desktop favorites");
        Check(!initial.SaveFavorites(old,"hwp") && !initial.SaveFavorites(initial.Revision,"calc,calc") &&
            !initial.SaveFavorites(initial.Revision,"../note") && !initial.SaveFavorites(initial.Revision,"volume"),"reject stale or invalid favorites");
        Check(initial.Select("iphone") && initial.SaveText(initial.Revision,120,"mono"),"save iPhone font");
        Check(initial.Current.Favorites=="" && initial.SaveFavorites(initial.Revision,"claude,calendar,note"),"different phone favorites");
        Check(!initial.SaveText(old,90,"gothic") && !initial.SaveText(initial.Revision,200,"mono") &&
            !initial.SaveText(initial.Revision,100,"unknown"),"reject invalid or stale typography");
        Check(initial.Select("ipad") && initial.Current.TextSize==100 && initial.Current.Face=="system" &&
            initial.SaveText(initial.Revision,110,"serif"),"independent tablet typography");
        var restart=new DeviceLayouts(folder,false);
        Check(restart.Current.Favorites=="calc,excel,claude","restore desktop favorites");
        Check(restart.Current.Mode=="A","desktop starts with A");
        Check(restart.Select("ipad") && restart.Current.Mode=="C" && restart.Current.Theme=="dark","reload tablet");
        Check(restart.Current.TextSize==110 && restart.Current.Face=="serif","restore tablet typography");
        Check(restart.Current.Favorites=="","tablet defaults");
        Check(restart.Select("iphone") && restart.Current.Mode=="B" && restart.Current.Theme=="light" &&
            restart.Current.ForcePhone,"reload phone");
        Check(restart.Save(restart.Revision,"A","dark","auto"),"replace");
        Check(restart.Current.Favorites=="claude,calendar,note" && restart.SaveFavorites(restart.Revision,"") &&
            restart.Current.Favorites=="","preserve and reset favorite order");
        Check(restart.Current.TextSize==120 && restart.Current.Face=="mono","layout change keeps phone typography");
        Check(restart.Select(null) && restart.Select("iphone") && restart.Current.Mode=="A" &&
            restart.Current.Theme=="dark" && !restart.Current.ForcePhone,"explicit A before disconnect wins");
        Check(File.ReadAllText(Path.Combine(folder,"layout-iphone.txt"))=="v1|A|dark|auto","verify replaced");
        Check(File.ReadAllText(Path.Combine(folder,"layout-ipad.txt"))=="v1|C|dark|auto","preserve other");
        Check(Directory.GetFiles(folder,"*.tmp").Length==0,"atomic cleanup");
        foreach(string bad in new[]{"","v2|B|dark|phone","v1|B|red|auto","v1|B|dark|auto|extra",new string('x',65)}) {
            string path=Path.Combine(folder,"layout-iphone.txt");
            File.WriteAllText(path,bad);
            var test=new DeviceLayouts(folder,false);
            test.Select("iphone");
            Check(test.Current.Mode=="A" && test.Current.Theme=="light" &&
                !test.Current.ForcePhone && File.ReadAllText(path)==bad,"corrupt fallback");
        }

        var guard=new CloneGuard();
        Func<bool> clone=()=>true;
        Func<bool> never=()=>{throw new Exception("Unexpected topology probe");};
        Check(!guard.Observe(null,false,never),"no device");
        Check(!guard.Observe("iphone",false,clone) && !guard.Observe("iphone",false,clone),"debounce");
        Check(!guard.Observe("iphone",false,()=>false),"transient clone");
        Check(!guard.Observe("iphone",false,clone) && !guard.Observe("iphone",false,clone) &&
            guard.Observe("iphone",false,clone),"confirmed clone");
        Check(!guard.Observe("iphone",false,never),"one attempt");
        Check(!guard.Observe(null,false,never) && !guard.Observe("iphone",false,never),"transient USB loss");
        Check(!guard.Observe(null,false,never) && !guard.Observe(null,false,never) &&
            !guard.Observe("iphone",false,clone) && !guard.Observe("iphone",false,clone) &&
            guard.Observe("iphone",false,clone),"real reconnect");
        Check(!guard.Observe("ipad",false,clone) && !guard.Observe("ipad",false,clone) &&
            guard.Observe("ipad",false,clone),"direct swap");
        guard.Reset();
        Check(!guard.Observe("ipad",true,never) && !guard.Observe("ipad",false,never),"respect manual mode");
        var custom=new DeviceLayouts(folder,false);
        custom.Select("iphone");
        string board="{\"active\":-1,\"pages\":[]}";
        string rev=custom.Revision;
        Check(custom.SaveBoard(rev,"A",board)&&custom.Save(rev,"B","dark","auto")&&custom.Current.Boards["A"]==board,"board survives mode change");
        Check(!custom.SaveBoard(rev,"../B",board)&&!custom.SaveBoard(rev,"C","{"+new string('한',24000)+"}"),"reject invalid board path or oversized data");
        custom.Select("ipad");
        Check(custom.Current.Boards.Count==0&&!custom.SaveBoard(rev,"A",board),"reject stale board save");
        var reloaded=new DeviceLayouts(folder,true);
        Check(reloaded.Select("iphone")&&reloaded.Current.Boards.Count==1&&reloaded.Current.Boards["A"]==board,"persist board for phone only");
        Console.WriteLine("PASS {0} persistent profiles and extension checks",checks);
    }
}
