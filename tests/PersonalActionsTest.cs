using System;
using System.IO;
using System.Web.Script.Serialization;
using MyDesk;

class PersonalActionsTest
{
    static int count;
    static void Check(bool ok,string name)
    {
        if(!ok)throw new Exception(name);
        count++;
    }
    static void Main()
    {
        var home=Path.GetFullPath(Path.Combine("test-output","buttons-"+Guid.NewGuid().ToString("N")));
        Directory.CreateDirectory(home);
        var json=new JavaScriptSerializer();
        var button=new PersonalActions.Entry {Id="local:"+Guid.NewGuid().ToString("N"),Kind="site",Label="사이트",Target="https://example.org/docs"};
        Check(PersonalActions.Valid(button),"https");
        foreach(var target in new[]{"http://example.org","file:///test","https://user@example.org","data:text/html,hello","app:open"}){
            button.Target=target;Check(!PersonalActions.Valid(button),"invalid scheme or credentials");
        }
        button.Kind="exe";button.Target=typeof(PersonalActionsTest).Assembly.Location;
        Check(PersonalActions.Valid(button),"local executable");
        button.Target+=" --flag";Check(!PersonalActions.Valid(button),"no arguments");
        button.Kind="folder";button.Target=home;Check(PersonalActions.Valid(button),"local folder");
        button.Target=@"\\invalid\path";Check(!PersonalActions.Valid(button),"unc");
        button.Kind="key";button.Profile="excel";button.Target="Ctrl+Shift+L";
        Check(PersonalActions.Valid(button),"document shortcut");
        button.Target="Ctrl+L+R";Check(!PersonalActions.Valid(button),"multiple keys");
        button.Target="Ctrl+S";
        var file=Path.Combine(home,"buttons.json");
        File.WriteAllText(file,json.Serialize(new[]{button}));
        Check(PersonalActions.Catalog(home,false).Length==1&&PersonalActions.Catalog(home,true).Length==0,"private by default");
        bool blocked=false;
        try{PersonalActions.Run(home,button.Id,true,null);}catch(InvalidOperationException){blocked=true;}
        Check(blocked,"unshared button is blocked before dispatch");
        button.Shared=true;File.WriteAllText(file,json.Serialize(new[]{button}));
        var publicView=json.Serialize(PersonalActions.Catalog(home,true));
        Check(publicView.Contains(button.Id)&&!publicView.Contains("Ctrl")&&!publicView.Contains("excel"),"no private target");
        File.WriteAllText(file,"invalid");
        Check(PersonalActions.Catalog(home,true).Length==0&&File.ReadAllText(file)=="invalid","corrupt target ignored");
        Console.WriteLine("PASS {0} PC button checks",count);
    }
}
