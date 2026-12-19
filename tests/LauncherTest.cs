using System;
using System.Diagnostics;
using System.IO;
using System.Threading;
using MyDesk;

// This program is built twice under distinct names. The target has no UI and only
// writes its own PID in the test directory. Never bind to a user's running application.
class LauncherTest
{
    static int Main()
    {
        string dir=AppDomain.CurrentDomain.BaseDirectory;
        string marker=Path.Combine(dir,"fixture-pid.txt");
        if(Path.GetFileNameWithoutExtension(Environment.GetCommandLineArgs()[0])=="MyDeskInertTarget")
        {
            File.WriteAllText(marker, Process.GetCurrentProcess().Id.ToString());
            return 0;
        }
        DateTime began=DateTime.UtcNow;
        var controls=new Controls();
        var target=Path.Combine(dir,"MyDeskInertTarget.exe");
        string result=controls.Launch("note",target);
        for(int i=0;i<60;i++){
            if(File.Exists(marker)&&File.GetLastWriteTimeUtc(marker)>=began){
                int pid;
                if(int.TryParse(File.ReadAllText(marker),out pid)&&pid!=Process.GetCurrentProcess().Id){
                    Console.WriteLine("PASS: explicit local EXE launch");
                    return 0;
                }
            }
            Thread.Sleep(100);
        }
        Console.WriteLine("FAIL: no fixture response. "+result);
        return 1;
    }
}
