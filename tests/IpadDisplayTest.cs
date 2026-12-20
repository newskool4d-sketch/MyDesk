using System;
using MyDesk;

class IpadDisplayTest
{
    static int checkedCases;

    static void Assert(bool ok, string name)
    {
        if(!ok) throw new Exception(name);
        checkedCases++;
    }

    static void CheckUsb()
    {
        const string phone=@"USB\VID_05AC&PID_1234&MI_00\TEST";
        Func<string,string> unexpected=id=>{throw new Exception("Unexpected property query");};
        Assert(IpadDisplay.IsIosInterface(@"USB\VID_05AC&PID_12AB&MI_00\TEST",unexpected),"existing iPad");
        Assert(IpadDisplay.IsIosInterface(phone,id=>id==phone ? "iPhone" : null),"iPhone bus product");
        Assert(IpadDisplay.IsIosInterface(phone.ToLowerInvariant(),id=>"Apple iPhone"),"case-insensitive USB ID");
        Assert(IpadDisplay.IsIosInterface(phone,id=>"iPhone 13 Pro Max"),"iPhone model name");
        Assert(IpadDisplay.IsIosInterface(phone.Replace("1234","5678"),id=>"iPhone"),"no fixed phone PID");
        foreach(var description in new[]{null,"","Apple Mobile Device USB Driver","iPod","iPad (Recovery Mode)","iPhone (Recovery Mode)",
            "Apple Mobile Device (DFU Mode)","iPhone USB Ethernet","Other iPhone"})
            Assert(!IpadDisplay.IsIosInterface(phone,id=>description),"unconfirmed or non-phone device");
        Assert(!IpadDisplay.IsIosInterface(phone.Replace("05AC","1234"),unexpected),"different vendor");
        Assert(!IpadDisplay.IsIosInterface(phone.Replace("MI_00","MI_01"),unexpected),"secondary interface");
        Assert(!IpadDisplay.IsIosInterface(phone.Replace("PID_1234","PID_ZZZZ"),unexpected),"invalid product");
        Assert(!IpadDisplay.IsIosInterface("",unexpected),"empty entry");
        const string pad=@"USB\VID_05AC&PID_12AB&MI_00\TEST";
        Func<string,string> identify=id=>"iPhone";
        Assert(IpadDisplay.HasSingleDevice(new[]{phone,phone.Replace("MI_00","MI_01"),""},identify),
            "composite device counted once");
        Assert(IpadDisplay.SingleKind(new[]{phone},identify)=="iphone","phone profile");
        Assert(IpadDisplay.SingleKind(new[]{pad},unexpected)=="ipad","known pad profile");
        Assert(IpadDisplay.SingleKind(new[]{phone},id=>"Apple iPad")=="ipad","iPad bus label");
        Assert(IpadDisplay.SingleKind(new[]{phone,pad},identify)==null,"ambiguous kind");
        Assert(ConnectionState.Key("iphone",null)==null,"no screen");
        var swap=new ConnectionState();
        string a=ConnectionState.Key("iphone","screen5"),b=ConnectionState.Key("ipad","screen5");
        Assert(!swap.Update(a)&&swap.Update(a)&&!swap.Update(b)&&swap.Update(b),"reused screen changes device");
        Assert(!swap.Update(null)&&!swap.Update(b),"transient absence");
        swap.Reset();
        Assert(!swap.Update(b)&&swap.Update(b),"same number after topology loss");
        swap.Pause("ipad");
        Assert(swap.Paused("ipad") && swap.Paused("ipad"),"manual close survives viewer restart");
        Assert(swap.Paused(null) && swap.Paused("ipad"),"ignore one failed USB scan");
        Assert(swap.Paused("iphone") && !swap.Paused("iphone"),"manual hold lifted for another device");
        swap.Pause("iphone");
        Assert(swap.Paused(null) && !swap.Paused(null) && !swap.Paused("iphone"),"unplug releases manual choice");
        swap.Pause("iphone");swap.Resume();
        Assert(!swap.Paused("iphone") && swap.Active==null,"tray reopen");
        Assert(IpadDisplay.HasSingleDevice(new[]{pad,phone},id=>"Apple Keyboard"),"iPad and unrelated device");
        Assert(!IpadDisplay.HasSingleDevice(new[]{phone,pad},identify),"two possible iOS viewers");
        Assert(!IpadDisplay.HasSingleDevice(new[]{phone,phone.Replace("TEST","TEST2")},identify),"two phones");
        Assert(!IpadDisplay.HasSingleDevice(new string[0],unexpected),"empty enumeration");
    }

    static int Main(string[] args)
    {
        const string ipad=@"\\.\DISPLAY5", other=@"\\.\DISPLAY2";
        var single=new[]{ipad};
        var both=new[]{other,ipad};
        CheckUsb();
        Assert(IpadDisplay.IsIpad(@"USB\VID_05AC&PID_12AB&MI_00\TEST"),"USB match");
        Assert(!IpadDisplay.IsIpad(@"USB\VID_05AC&PID_12A8&MI_00\TEST"),"not the configured iPad");
        Assert(!IpadDisplay.IsIpad(@"USB\VID_05AC&PID_12AB&MI_01\TEST"),"other interface");
        Assert(IpadDisplay.SelectTarget(single,both,true,true)==ipad,"extended target");
        Assert(IpadDisplay.SelectTarget(single,new[]{other},true,true)==null,"primary or mirrored");
        Assert(IpadDisplay.SelectTarget(single,both,true,false)==null,"no supported iOS device");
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
        Console.WriteLine("PASS {0} iPhone/iPad USB, screen selection, connection state and sign-in checks",checkedCases);
        if(args.Length==1 && args[0]=="--connected") {
            var screen=IpadDisplay.Find();
            Assert(screen!=null && !screen.Primary,"no active iPhone or iPad display");
            Console.WriteLine("PASS live extended target {0} {1}",screen.DeviceName,screen.Bounds);
        }
        return 0;
    }
}
