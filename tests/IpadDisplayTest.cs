using System;
using MyDesk;

class IpadDisplayTest
{
    static void Assert(bool ok, string name)
    {
        if(!ok) throw new Exception(name);
    }

    static int Main(string[] args)
    {
        const string ipad=@"\\.\DISPLAY5", other=@"\\.\DISPLAY2";
        var single=new[]{ipad};
        var both=new[]{other,ipad};
        Assert(IpadDisplay.IsIpad(@"USB\VID_05AC&PID_12AB&MI_00\TEST"),"USB match");
        Assert(!IpadDisplay.IsIpad(@"USB\VID_05AC&PID_12A8&MI_00\TEST"),"unrelated Apple device");
        Assert(!IpadDisplay.IsIpad(@"USB\VID_05AC&PID_12AB&MI_01\TEST"),"other interface");
        Assert(IpadDisplay.SelectTarget(single,both,true,true)==ipad,"extended target");
        Assert(IpadDisplay.SelectTarget(single,new[]{other},true,true)==null,"primary or mirrored");
        Assert(IpadDisplay.SelectTarget(single,both,true,false)==null,"no iPad");
        Assert(IpadDisplay.SelectTarget(single,both,false,true)==null,"driver disabled");
        Assert(IpadDisplay.SelectTarget(new string[0],both,true,true)==null,"normal monitor only");
        Assert(IpadDisplay.SelectTarget(both,both,true,true)==null,"ambiguous viewer");
        var state=new ConnectionState();
        Assert(!state.Update(null) && !state.Update(ipad) && state.Update(ipad),"attach");
        Assert(!state.Update(ipad) && !state.Update(ipad),"manual close remains closed");
        Assert(!state.Update(null) && !state.Update(ipad),"brief mode change");
        Assert(!state.Update(null) && state.Update(null) && state.Active==null,"detach");
        Assert(!state.Update(ipad) && state.Update(ipad),"reattach on same number");
        Assert(!state.Update(other) && state.Update(other) && state.Active==other,"reassigned number");
        var atLogin=new ConnectionState();
        Assert(!atLogin.Update(ipad) && atLogin.Update(ipad),"present at sign-in");
        Console.WriteLine("PASS USB selection, connection state and sign-in");
        if(args.Length==1 && args[0]=="--connected") {
            var screen=IpadDisplay.Find();
            Assert(screen!=null && !screen.Primary,"no active iPad display");
            Console.WriteLine("PASS live extended target {0} {1}",screen.DeviceName,screen.Bounds);
        }
        return 0;
    }
}
