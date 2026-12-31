using System;
using System.Runtime.InteropServices;
using MyDesk;
using Path=MyDesk.DisplayTopology.DisplayPath;

class DisplayTopologyTest
{
    static int checks;
    static void Check(bool ok,string message)
    {
        if(!ok) throw new Exception(message);
        checks++;
    }

    // No native calls. Only the actual indirect path may identify the driver.
    static string Name(Path p)
    {
        if(p.adapter!=8 || p.id!=3) throw new Exception("Wrong target");
        return "spacedesk Graphics Adapter";
    }
    static bool Match(params Path[] paths) {return DisplayTopology.IsClone(paths,Name);}

    static void Main()
    {
        var panel=new Path{sourceAdapter=1,sourceId=2,adapter=1,id=3,technology=0x80000000,available=1,flags=1};
        var viewer=new Path{sourceAdapter=1,sourceId=2,adapter=8,id=3,technology=16,available=1,flags=1};
        Check(Marshal.SizeOf(typeof(Path))==72,"path stride");
        Check(Match(panel,viewer) && Match(viewer,panel),"clone order");
        foreach(uint tech in new uint[]{6,11,13}) {
            var builtin=panel;builtin.technology=tech;
            Check(Match(builtin,viewer),"embedded");
        }
        foreach(uint tech in new uint[]{0,5,10,15,16,17,0xffffffff}) {
            var other=panel;other.technology=tech;
            Check(!Match(other,viewer),"external or ambiguous panel");
        }
        Check(!Match() && !Match(panel) && !Match(panel,viewer,panel),"count");
        var changed=viewer;changed.sourceId++;
        Check(!Match(panel,changed),"extended");
        changed=viewer;changed.sourceAdapter++;
        Check(!Match(panel,changed),"distinct source adapter");
        changed=viewer;changed.adapter=panel.adapter;
        Check(!Match(panel,changed),"same target");
        changed=viewer;changed.flags=0;
        Check(!Match(panel,changed),"inactive");
        changed=viewer;changed.available=0;
        Check(!Match(panel,changed),"detached");
        changed=viewer;changed.technology=5;
        Check(!Match(panel,changed),"normal display");
        foreach(string label in new[]{null,"","USB Display","spacedesk","spacedesk Graphics Adapter copy"})
            Check(!DisplayTopology.IsClone(new[]{panel,viewer},p=>label),"unverified driver");
        var phone=viewer;
        phone.sourceId=7;
        phone.sourceIndex=1;
        phone.rotation=1;
        var paths=new[]{panel,phone};
        var data=new byte[128];
        BitConverter.GetBytes(1).CopyTo(data,64);
        BitConverter.GetBytes(phone.sourceId).CopyTo(data,68);
        BitConverter.GetBytes(phone.sourceAdapter).CopyTo(data,72);
        BitConverter.GetBytes(2436).CopyTo(data,80);
        BitConverter.GetBytes(1125).CopyTo(data,84);
        var original=(byte[])data.Clone();
        Check(!DisplayTopology.RotateSource(paths,data,0,2436,1125),"wrong source");
        Check(!DisplayTopology.RotateSource(paths,data,1,1125,2436),"stale orientation");
        Check(!DisplayTopology.RotateSource(new[]{phone,phone},data,1,2436,1125),"clone rejected");
        Check(DisplayTopology.RotateSource(paths,data,1,2436,1125) && paths[1].rotation==2 &&
            BitConverter.ToInt32(data,80)==1125 && BitConverter.ToInt32(data,84)==2436,"rotate phone only");
        Check(DisplayTopology.RotateSource(paths,data,1,1125,2436) && paths[1].Equals(phone) &&
            paths[0].Equals(panel) && System.Linq.Enumerable.SequenceEqual(data,original),"round trip");
        Console.WriteLine("PASS {0} synthetic display checks",checks);
    }
}
