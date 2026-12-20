using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32;

namespace MyDesk
{
    // UI thread only. No free-form keystrokes, command lines, shell verbs, or URIs.
    internal sealed class Controls
    {
        const int Ctrl = 0x11, Alt = 0x12, Shift = 0x10, Win = 0x5B;
        static readonly int OwnPid = Process.GetCurrentProcess().Id;
        static readonly StringComparer IgnoreCase = StringComparer.OrdinalIgnoreCase;
        static readonly Dictionary<string, string[]> Names = new Dictionary<string, string[]> {
            {"hwp", new[]{"Hwp"}}, {"excel", new[]{"EXCEL"}}, {"ppt", new[]{"POWERPNT"}},
            {"explorer", new[]{"explorer"}}, {"codex", new[]{"Codex","ChatGPT"}},
            {"antigravity",new[]{"Antigravity"}},
            {"claude", new[]{"Claude"}}, {"obsidian", new[]{"Obsidian"}},
            {"chatgpt", new[]{"ChatGPT"}}, {"calc", new[]{"CalculatorApp","Calculator"}},
            {"browser", new[]{"msedge","chrome","firefox","brave","whale"}},
            {"note", new[]{"notepad"}}, {"taskmgr", new[]{"Taskmgr"}}, {"clock",new[]{"Time"}},
            {"capture", new string[0]}, {"search", new string[0]}, {"clipboard", new string[0]},
            {"calendar", new string[0]}, {"settings", new string[0]}
        };
        static readonly Dictionary<string, string[]> Packages = new Dictionary<string, string[]> {
            {"codex",new[]{"OpenAI.Codex_2p2nqsd0c76g0!App"}},
            {"claude",new[]{"Claude_pzs8sxrjxfjjc!Claude"}},
            {"chatgpt",new[]{"OpenAI.ChatGPT-Desktop_2p2nqsd0c76g0!ChatGPT","OpenAI.ChatGPT-Desktop_2p2nqsd0c76g0!App"}},
            {"clock",new[]{"Microsoft.WindowsAlarms_8wekyb3d8bbwe!App"}}
        };

        IntPtr previous;
        int previousPid;
        internal string Profile { get; private set; }

        internal Controls() { Profile = ""; }

        static int Pid(IntPtr hwnd)
        {
            int id;
            return GetWindowThreadProcessId(hwnd, out id) == 0 ? 0 : id;
        }

        static string WindowClass(IntPtr hwnd)
        {
            var text = new StringBuilder(128);
            return GetClassName(hwnd, text, text.Capacity) == 0 ? "" : text.ToString();
        }

        static string ProcessName(int id)
        {
            if (id <= 0) return "";
            try { using (var p = Process.GetProcessById(id)) return p.ProcessName; }
            catch (ArgumentException) { }
            catch (InvalidOperationException) { }
            catch (Win32Exception) { }
            return "";
        }

        static string OfficeProfile(string name)
        {
            if (IgnoreCase.Equals(name, "Hwp")) return "hwp";
            if (IgnoreCase.Equals(name, "EXCEL")) return "excel";
            if (IgnoreCase.Equals(name, "POWERPNT")) return "ppt";
            return "";
        }

        internal void Observe()
        {
            IntPtr hwnd = GetForegroundWindow();
            if (hwnd == IntPtr.Zero) return;
            int pid = Pid(hwnd);
            if (pid == OwnPid || (hwnd == previous && pid == previousPid)) return;
            previous = hwnd;
            previousPid = pid;
            Profile = OfficeProfile(ProcessName(pid));
        }

        static void Activate(IntPtr hwnd, int pid)
        {
            if (hwnd == IntPtr.Zero || pid == 0 || Pid(hwnd) != pid ||
                !IsWindowVisible(hwnd) || !IsWindowEnabled(hwnd))
                throw new InvalidOperationException("대상 창을 먼저 열고 대화 상자를 닫아 주세요.");
            if (IsIconic(hwnd)) ShowWindowAsync(hwnd, 9); // SW_RESTORE
            if (GetForegroundWindow() != hwnd) SetForegroundWindow(hwnd);
            for (int i = 0; i < 10 && (GetForegroundWindow() != hwnd || IsIconic(hwnd)); i++)
                Thread.Sleep(12);
            if (GetForegroundWindow() != hwnd || IsIconic(hwnd) || Pid(hwnd) != pid)
                throw new InvalidOperationException("창 전환이 차단됐습니다. 대상 창을 직접 선택해 주세요.");
        }

        internal static bool CodexDesktop(string path)
        {
            return path!=null && path.IndexOf(@"\OpenAI.Codex_",StringComparison.OrdinalIgnoreCase)>=0 &&
                path.EndsWith(@"\app\ChatGPT.exe",StringComparison.OrdinalIgnoreCase);
        }

        internal static bool IsWorkApp(string id)
        {
            return id=="codex" || id=="antigravity" || id=="claude";
        }

        internal sealed class WorkWindow
        {
            internal IntPtr Handle;
            internal int ProcessId;
            internal string Title;
            internal bool Minimized, Ide;
        }

        internal static List<WorkWindow> WorkWindows(string id, string exactPath)
        {
            var result=new List<WorkWindow>();
            if(!IsWorkApp(id)) return result;
            var names=String.IsNullOrEmpty(exactPath) ?
                (id=="antigravity" ? new[]{"Antigravity","Antigravity IDE"} : Names[id]) :
                new[]{Path.GetFileNameWithoutExtension(exactPath)};
            FindWindows(id,names,exactPath,delegate(IntPtr hwnd,int pid,string name) {
                int cloaked;
                if(DwmGetWindowAttribute(hwnd,14,out cloaked,4)==0 && cloaked!=0) return true;
                var title=new StringBuilder(256);
                if(GetWindowText(hwnd,title,title.Capacity)<1) return true;
                result.Add(new WorkWindow{Handle=hwnd,ProcessId=pid,Title=title.ToString(),
                    Minimized=IsIconic(hwnd), Ide=IgnoreCase.Equals(name,"Antigravity IDE")});
                return true;
            });
            return result;
        }

        internal static void ShowWorkWindow(WorkWindow item)
        {
            Activate(item.Handle,item.ProcessId);
        }

        static bool SwitchTo(string id,string[] names, string exactPath)
        {
            IntPtr found = IntPtr.Zero;
            int foundPid = 0;
            FindWindows(id,names,exactPath,delegate(IntPtr hwnd,int pid,string name) {
                found=hwnd;
                foundPid=pid;
                return false;
            });
            if (found == IntPtr.Zero) return false;
            Activate(found, foundPid);
            return true;
        }

        static void FindWindows(string id,string[] names,string exactPath, Func<IntPtr,int,string,bool> visit)
        {
            if(names.Length==0) return;
            var seen = new Dictionary<int, string>();
            EnumWindows(delegate(IntPtr hwnd, IntPtr data) {
                if (!IsWindowVisible(hwnd) || !IsWindowEnabled(hwnd)) return true;
                int pid = Pid(hwnd);
                if (pid == 0 || pid == OwnPid) return true;
                string name;
                if (!seen.TryGetValue(pid, out name)) seen.Add(pid, name = ProcessName(pid));
                if (!Array.Exists(names, n => IgnoreCase.Equals(n, name))) return true;
                string cls = WindowClass(hwnd);
                if (IsWorkApp(id) && cls == "#32770") return true;
                if (IgnoreCase.Equals(name, "explorer") && !IgnoreCase.Equals(cls, "CabinetWClass")) return true;
                if (GetWindow(hwnd, 4) != IntPtr.Zero && !IgnoreCase.Equals(cls, "screenClass")) return true;
                if (exactPath != null || IgnoreCase.Equals(name,"ChatGPT") || IgnoreCase.Equals(name,"Codex")) {
                    try {
                        using (var p = Process.GetProcessById(pid)) {
                            string path=p.MainModule.FileName;
                            if (exactPath!=null) {
                                if(!IgnoreCase.Equals(path,exactPath)) return true;
                            } else if(IgnoreCase.Equals(name,"ChatGPT")) {
                                if((id=="codex")!=CodexDesktop(path)) return true;
                            } else if(path.EndsWith(@"\resources\codex.exe",StringComparison.OrdinalIgnoreCase)) return true;
                        }
                    } catch (ArgumentException) { return true; }
                    catch (InvalidOperationException) { return true; }
                    catch (Win32Exception) { return true; }
                }
                return visit(hwnd,pid,name);
            }, IntPtr.Zero);
        }

        internal static bool LocalExe(string file)
        {
            if (String.IsNullOrWhiteSpace(file) || file.Length < 7 || file[1] != ':' ||
                file[2] != '\\' || file.IndexOf(':', 2) >= 0 ||
                !file.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) return false;
            try {
                return IgnoreCase.Equals(file, Path.GetFullPath(file)) &&
                    new DriveInfo(file.Substring(0, 3)).DriveType == DriveType.Fixed && File.Exists(file);
            } catch (ArgumentException) { return false; }
            catch (IOException) { return false; }
            catch (NotSupportedException) { return false; }
            catch (UnauthorizedAccessException) { return false; }
        }

        static string AppPath(string name)
        {
            foreach (RegistryHive hive in new[] { RegistryHive.LocalMachine, RegistryHive.CurrentUser })
            foreach (RegistryView view in new[] { RegistryView.Registry64, RegistryView.Registry32 }) {
                try {
                    using (var root = RegistryKey.OpenBaseKey(hive, view))
                    using (var key = root.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + name + ".exe")) {
                        if (key == null) continue;
                        string path = (key.GetValue("") as string ?? "").Trim('"', ' ');
                        if (LocalExe(path) && IgnoreCase.Equals(Path.GetFileName(path), name + ".exe")) return path;
                    }
                } catch (UnauthorizedAccessException) { }
                catch (System.Security.SecurityException) { }
                catch (IOException) { }
            }
            return null;
        }

        static IEnumerable<string> Candidates(string id)
        {
            switch (id) {
                case "note": yield return Path.Combine(Environment.SystemDirectory,"notepad.exe"); yield break;
                case "calc": yield return Path.Combine(Environment.SystemDirectory,"calc.exe"); yield break;
                case "taskmgr": yield return Path.Combine(Environment.SystemDirectory,"Taskmgr.exe"); yield break;
                case "explorer": yield return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"explorer.exe"); yield break;
            }
            foreach (string name in Names[id]) {
                if(id=="codex" && name=="ChatGPT") continue;
                yield return AppPath(name);
            }
            foreach (var folder in new[] { Environment.SpecialFolder.ProgramFilesX86, Environment.SpecialFolder.ProgramFiles }) {
                string root = Environment.GetFolderPath(folder);
                if (String.IsNullOrEmpty(root)) continue;
                if (id == "hwp") {
                    foreach (string dir in new[]{@"Office 2024\HOffice130", @"Office 2022\HOffice120", @"Office 2020\HOffice110", @"Office 2018\HOffice100", @"Office NEO\HOffice96"})
                        yield return Path.Combine(root,"Hnc",dir,@"Bin\Hwp.exe");
                }
                if (id == "ppt" || id == "excel") {
                    foreach (string dir in new[]{@"Microsoft Office\root\Office16", @"Microsoft Office\Office16", @"Microsoft Office\Office15"})
                        yield return Path.Combine(root,dir, Names[id][0] + ".exe");
                }
                if (id == "obsidian") yield return Path.Combine(root,@"Obsidian\Obsidian.exe");
                if (id == "antigravity") yield return Path.Combine(root,@"Antigravity\Antigravity.exe");
                if (id == "browser") yield return Path.Combine(root,@"Microsoft\Edge\Application\msedge.exe");
            }
            // Packaged launchers can redirect LocalApplicationData away from desktop applications.
            string appData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string profile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            foreach (var local in new[] { appData, Path.Combine(profile, @"AppData\Local") }) {
                if (id == "obsidian") yield return Path.Combine(local,@"Programs\Obsidian\Obsidian.exe");
                if (id == "claude") yield return Path.Combine(local,@"AnthropicClaude\Claude.exe");
                if (id == "antigravity") yield return Path.Combine(local,@"Programs\Antigravity\Antigravity.exe");
            }
        }

        internal static string ResolveExecutable(string id)
        {
            if (id == null || !Names.ContainsKey(id)) return null;
            foreach (var path in Candidates(id)) if (LocalExe(path)) return path;
            return null;
        }

        static bool StartPackage(string id)
        {
            string[] ids;
            if (!Packages.TryGetValue(id, out ids)) return false;
            IActivation manager = null;
            try {
                manager = (IActivation)new ActivationManager();
                foreach (var app in ids) {
                    uint pid;
                    if (manager.ActivateApplication(app, null, 2, out pid) >= 0) return true;
                }
            } catch (COMException) { }
            finally { if (manager != null) Marshal.ReleaseComObject(manager); }
            return false;
        }

        internal string Launch(string id, string overridePath)
        {
            if (id == null || !Names.ContainsKey(id)) throw new InvalidOperationException("등록되지 않은 앱입니다.");
            var names = Names[id];
            string path = null;
            if (!String.IsNullOrEmpty(overridePath)) {
                if (!LocalExe(overridePath)) throw new InvalidOperationException("앱 설정에서 로컬 실행 파일 경로를 확인해 주세요.");
                path = overridePath;
                names = new[]{Path.GetFileNameWithoutExtension(path)};
            } else {
                switch (id) {
                    case "capture": Send(IntPtr.Zero,0,new[]{Win,Shift,(int)'S'}); return "화면 캡처";
                    case "search": Send(IntPtr.Zero,0,new[]{Win,(int)'S'}); return "Windows 검색";
                    case "calendar": Send(IntPtr.Zero,0,new[]{Win,Alt,(int)'D'}); return "날짜 및 시간";
                    case "settings": Send(IntPtr.Zero,0,new[]{Win,(int)'I'}); return "Windows 설정";
                    case "clipboard":
                        Observe();
                        Activate(previous, previousPid);
                        Send(previous,previousPid,new[]{Win,(int)'V'});
                        return "클립보드 기록";
                }
            }
            if (SwitchTo(id,names, path)) {
                Observe();
                return "열려 있는 창으로 전환";
            }
            path = path ?? ResolveExecutable(id);
            if (path == null) {
                if (StartPackage(id)) return "앱 실행 요청";
                throw new InvalidOperationException("앱을 찾을 수 없습니다. 설치 여부와 실행 경로를 확인해 주세요.");
            }
            try {
                using (Process.Start(new ProcessStartInfo(path) {
                    UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(path)
                })) { }
            } catch (Win32Exception) {
                throw new InvalidOperationException("앱 실행에 실패했습니다. 설치 경로와 실행 권한을 확인해 주세요.");
            }
            return "앱 실행 요청";
        }

        // Each row is pressed from left to right and released in reverse order.
        internal static int[][] Chord(string profile, string id)
        {
            if (profile != "hwp" && profile != "excel" && profile != "ppt")
                throw new InvalidOperationException("지원하지 않는 작업 모드입니다.");
            int[] keys;
            switch (profile + "/" + id) {
                case "hwp/font": keys = new[]{Alt, 'L'}; break;
                case "hwp/format": keys = new[]{Alt, 'C'}; break;
                case "hwp/paragraph": keys = new[]{Alt, 'T'}; break;
                case "hwp/style": keys = new[]{0x75}; break; // F6
                case "hwp/table": return new[]{new[]{Ctrl,'N'},new[]{(int)'T'}};
                case "hwp/find": return new[]{new[]{Ctrl,'Q'},new[]{(int)'F'}};
                case "hwp/redo": keys = new[]{Ctrl, Shift, 'Z'}; break;
                case "hwp/grow": keys = new[]{Alt, Shift, 'E'}; break;
                case "hwp/shrink": keys = new[]{Alt, Shift, 'R'}; break;
                case "hwp/save": case "excel/save": keys = new[]{Ctrl, 'S'}; break;
                case "hwp/undo": case "excel/undo": keys = new[]{Ctrl, 'Z'}; break;
                case "hwp/print": case "excel/print": keys = new[]{Ctrl, 'P'}; break;
                case "excel/filter": keys = new[]{Ctrl, Shift, 'L'}; break;
                case "excel/sum": keys = new[]{Alt, 0xBB}; break; // =
                case "excel/format": keys = new[]{Ctrl, '1'}; break;
                case "excel/table": keys = new[]{Ctrl, 'T'}; break;
                case "excel/paste": keys = new[]{Ctrl, Alt, 'V'}; break;
                case "excel/copy": keys = new[]{Ctrl, 'C'}; break;
                case "excel/redo": keys = new[]{Ctrl, 'Y'}; break;
                case "excel/date": keys = new[]{Ctrl, 0xBA}; break; // ;
                case "excel/find": keys = new[]{Ctrl, 'F'}; break;
                case "ppt/start": keys = new[]{0x74}; break;
                case "ppt/current": keys = new[]{Shift,0x74}; break;
                case "ppt/prev": keys = new[]{0x25}; break;
                case "ppt/next": keys = new[]{0x27}; break;
                case "ppt/black": keys = new[]{(int)'B'}; break;
                case "ppt/white": keys = new[]{(int)'W'}; break;
                case "ppt/end": keys = new[]{0x1B}; break;
                case "ppt/pen": keys = new[]{Ctrl, 'P'}; break;
                case "ppt/pointer": keys = new[]{Ctrl, 'A'}; break;
                case "ppt/first": keys = new[]{0x24}; break;
                case "ppt/last": keys = new[]{0x23}; break;
                case "ppt/laser": keys = new[]{Ctrl, 'L'}; break;
                default: throw new InvalidOperationException("등록되지 않은 단축키입니다.");
            }
            return new[]{keys};
        }

        internal static bool MatchesWindow(string profile, string id, string cls, bool owned)
        {
            if (String.IsNullOrEmpty(cls) || cls == "#32770") return false;
            if (profile == "ppt") {
                if (id == "start" || id == "current") return IgnoreCase.Equals(cls, "PPTFrameClass") && !owned;
                return IgnoreCase.Equals(cls, "screenClass");
            }
            if (owned) return false;
            if (profile == "excel") return IgnoreCase.Equals(cls, "XLMAIN");
            // HWP frame class names vary by release. Check the process and exclude dialogs.
            return profile == "hwp";
        }

        internal string Shortcut(string profile, string id)
        {
            return DocumentKeys(profile,id,Chord(profile,id));
        }

        internal string PersonalKey(string profile,string key)
        {
            if((profile!="excel" && profile!="hwp" && profile!="ppt") ||
                !System.Text.RegularExpressions.Regex.IsMatch(key,@"\ACtrl\+(Shift\+)?[A-Z0-9]\z"))
                throw new InvalidOperationException("단축키와 대상 앱을 확인하세요.");
            int vk=key[key.Length-1];
            return DocumentKeys(profile,"custom",new[]{key.Contains("Shift+")?new[]{Ctrl,Shift,vk}:new[]{Ctrl,vk}});
        }

        string DocumentKeys(string profile,string id,int[][] chords)
        {
            Observe();
            IntPtr hwnd = previous;
            int pid = previousPid;
            if (Profile != profile || pid == 0 || hwnd == IntPtr.Zero ||
                OfficeProfile(ProcessName(pid)) != profile || pid != Pid(hwnd))
                throw new InvalidOperationException("PC에서 대상 문서 창을 먼저 선택해 주세요.");
            if (!MatchesWindow(profile, id=="custom"&&profile=="ppt"?"start":id, WindowClass(hwnd), GetWindow(hwnd,4) != IntPtr.Zero))
                throw new InvalidOperationException(profile == "ppt" && id != "start" && id != "current"
                    ? "PowerPoint 슬라이드 쇼 화면을 먼저 선택해 주세요."
                    : "대화 상자를 닫고 문서 편집 창을 선택해 주세요.");
            Activate(hwnd, pid);
            Send(hwnd,pid,chords);
            return "단축키 전송";
        }

        static Input Key(int vk, bool up)
        {
            bool extended = (vk >= 0x21 && vk <= 0x28) || vk == Win;
            var input = new Input();
            input.type = 1; // INPUT_KEYBOARD
            input.key = (ushort)vk;
            input.flags = (up ? 2u : 0u) | (extended ? 1u : 0u);
            return input;
        }

        static void Send(IntPtr target, int pid, params int[][] chords)
        {
            var list = new List<Input>();
            foreach (int[] keys in chords) {
                foreach (int key in keys) list.Add(Key(key, false));
                for (int i = keys.Length-1; i >= 0; i--) list.Add(Key(keys[i], true));
            }
            Input[] batch = list.ToArray();
            foreach (int vk in new[]{Shift, Ctrl, Alt, Win, 0x5C}) {
                if (GetAsyncKeyState(vk) < 0)
                    throw new InvalidOperationException("키보드의 보조키를 놓고 다시 눌러 주세요.");
            }
            if (target != IntPtr.Zero && (Pid(target) != pid || !IsWindowEnabled(target) ||
                    IsIconic(target) || GetForegroundWindow() != target))
                throw new InvalidOperationException("대상 창이 바뀌어 입력을 취소했습니다.");
            if (SendInput((uint)batch.Length,batch,Marshal.SizeOf(typeof(Input))) != batch.Length)
                throw new InvalidOperationException("Windows에서 단축키 전송이 차단되었습니다.");
        }

        // INPUT type + x64 union; only KEYBDINPUT fields used. MyDesk targets x64.
        [StructLayout(LayoutKind.Explicit, Size = 40)]
        struct Input
        {
            [FieldOffset(0)] public uint type;
            [FieldOffset(8)] public ushort key;
            [FieldOffset(12)] public uint flags;
        }

        [ComImport, Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C")]
        class ActivationManager { }
        [ComImport, Guid("2E941141-7F97-4756-BA1D-9DECDE894A3D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IActivation
        {
            [PreserveSig] int ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string app,
                [MarshalAs(UnmanagedType.LPWStr)] string args, uint options, out uint pid);
        }

        delegate bool WindowTest(IntPtr hwnd, IntPtr state);
        [DllImport("user32.dll")] static extern bool EnumWindows(WindowTest callback, IntPtr state);
        [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr hwnd, uint cmd);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);
        [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder name, int len);
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
        [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr hwnd);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
        [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
        [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd,StringBuilder title,int length);
        [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd,int attribute,out int value,int size);
        [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr hwnd, int cmd);
        [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
        [DllImport("user32.dll")] static extern uint SendInput(uint count, [In] Input[] input, int size);
    }
}
