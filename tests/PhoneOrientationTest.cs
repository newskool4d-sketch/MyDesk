// Compile with PhoneOrientation.cs, DisplayTopology.cs and IpadDisplay.cs.
// --connected validates the proposed modes without applying them.
using System;
using System.Runtime.InteropServices;
using MyDesk;

class PhoneOrientationTest
{
    static int count;
    static void Check(bool value,string message)
    {
        if(!value)throw new Exception(message);
        count++;
    }

    static int Main(string[] args)
    {
        Check(Marshal.SizeOf(typeof(PhoneOrientation.Mode))==220,"DEVMODEW");
        foreach(bool wide in new[]{true,false})for(uint angle=0;angle<4;angle++) {
            var initial=new PhoneOrientation.Mode{width=wide?2436:1125,height=wide?1125:2436,rotation=angle};
            var next=initial;
            string start=wide?"landscape":"portrait",end=wide?"portrait":"landscape";
            Check(!PhoneOrientation.Prepare(ref next,start),"duplicate request");
            Check(PhoneOrientation.Prepare(ref next,end),"swap");
            Check(PhoneOrientation.Direction(next.width,next.height)==end && next.width==initial.height &&
                next.height==initial.width && next.fields==0x180080 && next.rotation%2!=angle%2,"dimensions and angle");
            Check(PhoneOrientation.Prepare(ref next,start) && next.rotation==angle &&
                next.width==initial.width && next.height==initial.height,"restore exact starting mode");
        }
        foreach(var bad in new[]{null,"","rotate","PORTRAIT","0"}) {
            var mode=new PhoneOrientation.Mode{width=926,height=428};
            Check(!PhoneOrientation.Prepare(ref mode,bad),"unexpected direction");
        }
        foreach(int w in new[]{-1,0,428}) {
            var mode=new PhoneOrientation.Mode{width=w,height=428};
            Check(!PhoneOrientation.Prepare(ref mode,"landscape"),"invalid width");
        }
        Console.WriteLine("PASS {0} initial orientations, rotation, restore and invalid mode checks",count);
        if(args.Length==0)return 0;
        if(args[0]!="--connected" || IpadDisplay.UsbKind()!="iphone")return 2;
        var target=IpadDisplay.FindFor("iphone");
        if(target==null || PhoneOrientation.Target(target.DeviceName)==null)return 2;
        PhoneOrientation.Mode actual;
        if(!PhoneOrientation.Read(target.DeviceName,out actual))return 3;
        Console.WriteLine("USB {0} {1}x{2} rotation={3} bounds={4}",target.DeviceName,actual.width,actual.height,
            actual.rotation,target.Bounds);
        string request=actual.width>actual.height?"portrait":"landscape";
        if(!PhoneOrientation.Prepare(ref actual,request))return 4;
        int result=PhoneOrientation.TestMode(target.DeviceName,actual);
        Console.WriteLine("CDS_TEST {0} {1}x{2} rotation={3} returned {4}",request,actual.width,actual.height,
            actual.rotation,result);
        int path=DisplayTopology.RotateDisplay(target.DeviceName,actual.height,actual.width,()=>false,true);
        Console.WriteLine("SDC_VALIDATE returned {0}",path);
        return result==0 || path==0?0:5;
    }
}
