using System;
using System.IO;
using System.Reflection;

// Exercise the staged executable's actual preferences code, never the user's settings.
internal static class ThemeTest
{
    static int Main(string[] args)
    {
        var app=Assembly.LoadFrom(Path.GetFullPath(args[0])).GetType("MyDesk.Dashboard",true);
        var flags=BindingFlags.Static|BindingFlags.NonPublic;
        string folder=Path.GetFullPath(Path.Combine("test-output","theme-"+Guid.NewGuid().ToString("N")));
        Directory.CreateDirectory(folder);
        var path=Path.Combine(folder,"theme.txt");
        Func<bool> read=()=> (bool)app.GetMethod("ReadDark",flags).Invoke(null,new object[]{folder});
        Action<string> write=v=>app.GetMethod("WriteTheme",flags).Invoke(null,new object[]{folder,v});
        try {
            if(read())throw new Exception("Default");
            write("dark");
            if(!read())throw new Exception("Dark not persisted");
            write("unsupported");
            if(!read())throw new Exception("Unrecognized command");
            write("light");
            if(read()||File.ReadAllText(path)!="light")throw new Exception("Light not persisted");
            File.WriteAllText(path,"unsupported");
            if(read())throw new Exception("Invalid value");
            if(Directory.GetFiles(folder).Length!=1)throw new Exception("Temp file left");
            Console.WriteLine("PASS theme default, saved dark, invalid command, saved light, invalid file");
            return 0;
        } finally {
            if(File.Exists(path))File.Delete(path);
            Directory.Delete(folder,false);
        }
    }
}
