using System;
using System.IO;
using MyDesk;

internal static class ControlsTest
{
    static int checks;
    static void Assert(bool ok, string test)
    {
        if (!ok) throw new Exception("Failure: " + test);
        checks++;
    }

    static void Blocked(Action action, string test)
    {
        bool blocked = false;
        try { action(); }
        catch (InvalidOperationException) { blocked = true; }
        Assert(blocked, test);
    }

    static void ProfileKeys(string profile, string ids)
    {
        foreach (string id in ids.Split(' ')) {
            var batches = Controls.Chord(profile, id);
            Assert(batches.Length >= 1 && batches.Length <= 2, id);
            foreach (var keys in batches)
                Assert(keys.Length > 0 && keys.Length <= 3 && Array.TrueForAll(keys, k => k > 0 && k < 256), id);
        }
    }

    public static void Main()
    {
        // Queries and rejected requests only. Never activate a window, launch a program, or send keys.
        var c = new Controls();
        Assert(c.Profile == "", "initial state");
        c.Observe();
        Assert(Array.IndexOf(new[]{"","excel","hwp","ppt"},c.Profile) >= 0, "observable profiles");
        ProfileKeys("hwp","format font paragraph style table find save undo redo grow shrink print");
        ProfileKeys("excel","filter sum format table paste copy save undo redo date find print");
        ProfileKeys("ppt","prev next black start current end pen white pointer first last laser");
        Assert(Controls.Chord("hwp","table").Length == 2, "multi-key sequences");
        Assert(Controls.Chord("hwp","redo")[0][2] == 'Z', "hwp redo");
        Assert(Controls.Chord("excel","redo")[0][1] == 'Y', "excel redo");
        Assert(Controls.MatchesWindow("hwp","save","HwpFrame",false),"hwp document");
        Assert(!Controls.MatchesWindow("hwp","save","#32770",false),"hwp modal");
        Assert(!Controls.MatchesWindow("hwp","save","Popup",true),"hwp popup");
        Assert(Controls.MatchesWindow("excel","save","XLMAIN",false),"excel document");
        Assert(!Controls.MatchesWindow("excel","save","Message",false),"excel modal");
        Assert(Controls.MatchesWindow("ppt","pen","screenClass",true),"slide show");
        Assert(!Controls.MatchesWindow("ppt","pen","PPTFrameClass",false),"prevent print");
        Assert(!Controls.MatchesWindow("ppt","current","screenClass",false),"editing only");
        Assert(Controls.MatchesWindow("ppt","start","PPTFrameClass",false),"start show");
        Assert(!Controls.MatchesWindow("ppt","start","PPTFrameClass",true),"no owned window");
        Blocked(()=> c.Shortcut("hwp","CTRL+X"), "raw key sequence");
        Blocked(()=> c.Shortcut(null,"next"), "missing profile");
        Blocked(()=> c.Shortcut("ppt","save"), "invalid id for ppt");
        Blocked(()=> c.Shortcut("","start"), "empty profile");
        Blocked(()=> c.Launch("other", null), "unlisted launch");
        Blocked(()=> c.Launch("search","pwd.exe"), "relative override");
        Blocked(()=> c.Launch("hwp", @"\\invalid.invalid\share\hwp.exe"), "network path");
        Blocked(()=> c.Launch("hwp", @"C:\Windows\System32\notepad.exe -arg"), "command line");
        Assert(!Controls.LocalExe(@"\\?\C:\Windows\System32\notepad.exe"), "device path");
        Assert(!Controls.LocalExe(@"C:\Windows\System32\notepad.exe:ads.exe"), "stream path");
        Assert(!Controls.LocalExe(@"C:\Windows\System32\..\notepad.exe"), "dot segments");
        Assert(Controls.ResolveExecutable("unknown") == null, "unlisted resolver");
        Assert(Controls.LocalExe(Path.Combine(Environment.SystemDirectory, "cmd.exe")), "local exe");
        foreach (string id in new[]{"hwp","excel","ppt","obsidian","browser","explorer","note","calc","taskmgr"}) {
            var path = Controls.ResolveExecutable(id);
            Assert(path == null || Controls.LocalExe(path), "resolution " + id);
            Console.WriteLine("{0} local = {1}", id, path != null);
        }
        Console.WriteLine("Controls passed: {0}", checks);
    }
}
