// Process list and guarded closing for DestructWar Process Manager.
// Protection is decided here, at the moment of closing, and cannot be switched off from the interface.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace DestructWar
{
    public static class Ops
    {
        private const uint QueryLimited = 0x1000, Terminate = 0x0001, Synchronize = 0x00100000;
        private const uint WmClose = 0x0010;
        private delegate bool WindowCallback(IntPtr window, IntPtr parameter);

        [DllImport("ntdll.dll")] private static extern int NtQuerySystemInformation(int type, IntPtr buffer, int length, out int needed);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
        [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern bool QueryFullProcessImageNameW(IntPtr process, uint flags, StringBuilder name, ref int size);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern bool IsProcessCritical(IntPtr process, out bool critical);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern bool GetProcessTimes(IntPtr process, out long created, out long exited, out long kernel, out long user);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern bool TerminateProcess(IntPtr process, uint code);
        [DllImport("kernel32.dll")] private static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
        [DllImport("user32.dll")] private static extern bool EnumWindows(WindowCallback callback, IntPtr parameter);
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out int pid);
        [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr window, uint command);
        [DllImport("user32.dll", SetLastError = true)] private static extern bool PostMessageW(IntPtr window, uint message, IntPtr w, IntPtr l);

        private sealed class Raw { public int Pid, Parent, Session, Threads, Handles; public string Name; public long Created, Cpu, Private, Working; }
        private sealed class Identity { public string Path, Description, Company, Reason; }

        private static readonly object Gate = new object();
        private static readonly Dictionary<long, Identity> Known = new Dictionary<long, Identity>();
        private static readonly Dictionary<string, string[]> Versions = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase);
        private static Dictionary<long, long> lastCpu = new Dictionary<long, long>();
        private static long lastTicks;
        private static readonly string WindowsDir = Environment.GetFolderPath(Environment.SpecialFolder.Windows).TrimEnd('\\') + "\\";
        private static readonly string[] Guards = { "\\Windows Defender", "\\Microsoft\\Windows Defender", "\\Windows Security", "\\Microsoft Security Client" };
        // Security products are protected as a group. Closing part of one can leave the PC without protection.
        private static readonly string[] SecurityVendors = { "Avast", "AVG Tech", "Avira", "Bitdefender", "BullGuard", "Check Point", "Comodo", "CrowdStrike", "Cylance", "Dr.Web", "Doctor Web", "Emsisoft", "ESET", "F-Secure", "WithSecure", "Fortinet", "G DATA", "Kaspersky", "Malwarebytes", "McAfee", "Norton", "NortonLifeLock", "Gen Digital", "Palo Alto", "Panda Security", "Qustodio", "SentinelOne", "Sophos", "Symantec", "Trellix", "Trend Micro", "VIPRE", "Webroot", "ZoneAlarm" };

        public static void Register()
        {
            Host.Add("list", List);
            Host.Add("close", Close);
            Host.Add("end", End);
        }

        private static long Key(int pid, long created) { return unchecked(created * 397 ^ pid); }

        private static List<Raw> Snapshot()
        {
            int size = 1 << 20, needed;
            for (int attempt = 0; attempt < 8; attempt++)
            {
                IntPtr buffer = Marshal.AllocHGlobal(size);
                try
                {
                    int status = NtQuerySystemInformation(5, buffer, size, out needed);
                    if (status == unchecked((int)0xC0000004)) { size = Math.Max(size * 2, needed + 65536); continue; }
                    if (status != 0) throw new Refused("Windows did not return the process list");
                    return Parse(buffer);
                }
                finally { Marshal.FreeHGlobal(buffer); }
            }
            throw new Refused("Windows did not return the process list");
        }

        // SYSTEM_PROCESS_INFORMATION, 64 bit layout.
        private static List<Raw> Parse(IntPtr p)
        {
            var list = new List<Raw>();
            for (;;)
            {
                int next = Marshal.ReadInt32(p, 0);
                int length = Marshal.ReadInt16(p, 56);
                IntPtr name = Marshal.ReadIntPtr(p, 64);
                var row = new Raw
                {
                    Threads = Marshal.ReadInt32(p, 4), Private = Marshal.ReadInt64(p, 8), Created = Marshal.ReadInt64(p, 32),
                    Cpu = Marshal.ReadInt64(p, 40) + Marshal.ReadInt64(p, 48), Pid = Marshal.ReadIntPtr(p, 80).ToInt32(), Parent = Marshal.ReadIntPtr(p, 88).ToInt32(),
                    Handles = Marshal.ReadInt32(p, 96), Session = Marshal.ReadInt32(p, 100), Working = Marshal.ReadInt64(p, 144)
                };
                row.Name = row.Pid == 0 ? "Idle" : name == IntPtr.Zero ? "System" : Marshal.PtrToStringUni(name, length / 2);
                if (row.Pid != 0) list.Add(row);
                if (next == 0) return list;
                p = IntPtr.Add(p, next);
            }
        }

        private static Identity Identify(Raw row)
        {
            var id = new Identity();
            if (row.Pid <= 4) { id.Reason = "Windows kernel"; return id; }
            IntPtr handle = OpenProcess(QueryLimited, false, row.Pid);
            if (handle == IntPtr.Zero) { id.Reason = row.Session == 0 ? "System service" : "Belongs to Windows or another account"; return id; }
            try { Inspect(handle, id); }
            finally { CloseHandle(handle); }
            if (id.Reason == null && row.Session == 0) id.Reason = "System service";
            return id;
        }

        private static void Inspect(IntPtr handle, Identity id)
        {
            var text = new StringBuilder(32768); int size = text.Capacity;
            if (QueryFullProcessImageNameW(handle, 0, text, ref size)) id.Path = text.ToString();
            bool critical;
            if (!IsProcessCritical(handle, out critical) || critical) { id.Reason = "Critical to Windows"; return; }
            if (id.Path == null) { id.Reason = "Could not be identified"; return; }
            string[] version = Version(id.Path);
            id.Description = version[0]; id.Company = version[1];
            if (id.Path.StartsWith(WindowsDir, StringComparison.OrdinalIgnoreCase)) { id.Reason = "Part of Windows"; return; }
            foreach (string guard in Guards) if (id.Path.IndexOf(guard, StringComparison.OrdinalIgnoreCase) >= 0) { id.Reason = "Security software"; return; }
            foreach (string vendor in SecurityVendors) if (id.Company != null && id.Company.IndexOf(vendor, StringComparison.OrdinalIgnoreCase) >= 0) { id.Reason = "Security software"; return; }
        }

        private static string[] Version(string path)
        {
            string[] found;
            if (Versions.TryGetValue(path, out found)) return found;
            found = new string[2];
            try
            {
                FileVersionInfo info = FileVersionInfo.GetVersionInfo(path);
                found[0] = string.IsNullOrWhiteSpace(info.FileDescription) ? null : info.FileDescription.Trim();
                found[1] = string.IsNullOrWhiteSpace(info.CompanyName) ? null : info.CompanyName.Trim();
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            Versions[path] = found;
            return found;
        }

        /// <summary>This helper and every process that started it.</summary>
        private static HashSet<int> Ancestors(List<Raw> rows)
        {
            var byPid = new Dictionary<int, Raw>();
            foreach (Raw row in rows) byPid[row.Pid] = row;
            var own = new HashSet<int>();
            Raw current;
            int pid = Process.GetCurrentProcess().Id;
            while (byPid.TryGetValue(pid, out current) && own.Add(pid))
            {
                Raw parent;
                // A parent that is younger than its child is a reused number, not a real parent.
                if (!byPid.TryGetValue(current.Parent, out parent) || parent.Created > current.Created) break;
                pid = parent.Pid;
            }
            return own;
        }

        private static Dictionary<int, List<IntPtr>> Windows()
        {
            var map = new Dictionary<int, List<IntPtr>>();
            EnumWindows(delegate(IntPtr window, IntPtr parameter)
            {
                if (!IsWindowVisible(window) || GetWindow(window, 4) != IntPtr.Zero) return true;
                int pid; GetWindowThreadProcessId(window, out pid);
                List<IntPtr> list;
                if (!map.TryGetValue(pid, out list)) map[pid] = list = new List<IntPtr>();
                list.Add(window);
                return true;
            }, IntPtr.Zero);
            return map;
        }

        private static object List(Args args)
        {
            lock (Gate)
            {
                List<Raw> rows = Snapshot();
                long now = Stopwatch.GetTimestamp();
                double span = lastTicks == 0 ? 0 : (now - lastTicks) / (double)Stopwatch.Frequency * 10000000 * Environment.ProcessorCount;
                lastTicks = now;
                HashSet<int> own = Ancestors(rows);
                Dictionary<int, List<IntPtr>> windows = Windows();
                var cpu = new Dictionary<long, long>();
                var result = new List<object>();
                foreach (Raw row in rows)
                {
                    long key = Key(row.Pid, row.Created);
                    Identity id;
                    if (!Known.TryGetValue(key, out id)) Known[key] = id = Identify(row);
                    long before; bool seen = lastCpu.TryGetValue(key, out before);
                    cpu[key] = row.Cpu;
                    object load = seen && span > 0 ? (object)Math.Round(Math.Max(0, Math.Min(100, (row.Cpu - before) / span * 100)), 2) : null;
                    result.Add(Host.Row("pid", row.Pid, "parent", row.Parent, "start", row.Created.ToString(), "name", row.Name, "app", id.Description, "company", id.Company, "path", id.Path,
                        "cpu", load, "memory", row.Private, "threads", row.Threads, "handles", row.Handles, "windows", windows.ContainsKey(row.Pid) ? windows[row.Pid].Count : 0,
                        "locked", own.Contains(row.Pid) ? "Runs this tool" : id.Reason));
                }
                lastCpu = cpu;
                if (Known.Count > rows.Count * 4) { var stale = new List<long>(); foreach (long key in Known.Keys) if (!cpu.ContainsKey(key)) stale.Add(key); foreach (long key in stale) Known.Remove(key); }
                return result;
            }
        }

        /// <summary>Opens a process for closing after checking identity and protection on the very handle that is used.</summary>
        private static IntPtr OpenChecked(Args args, out int pid)
        {
            pid = args.Int("pid", 5, int.MaxValue);
            long start;
            if (!long.TryParse(args.Text("start", 20), out start)) throw new Refused("Invalid value for start");
            List<Raw> rows = Snapshot();
            int wanted = pid;
            Raw row = rows.Find(delegate(Raw r) { return r.Pid == wanted; });
            if (row == null || row.Created != start) throw new Refused("This process has already ended");
            if (Ancestors(rows).Contains(pid)) throw new Refused("This process runs the tool itself");
            if (row.Session == 0) throw new Refused("System services are protected");
            IntPtr handle = OpenProcess(QueryLimited | Terminate | Synchronize, false, pid);
            if (handle == IntPtr.Zero) throw new Refused("Windows does not allow this process to be closed");
            try
            {
                long created, exited, kernel, user;
                if (!GetProcessTimes(handle, out created, out exited, out kernel, out user) || created != start) throw new Refused("This process has already ended");
                var id = new Identity();
                Inspect(handle, id);
                if (id.Reason != null) throw new Refused("Protected: " + id.Reason);
                return handle;
            }
            catch { CloseHandle(handle); throw; }
        }

        private static object Close(Args args)
        {
            int pid;
            IntPtr handle = OpenChecked(args, out pid);
            try
            {
                List<IntPtr> windows;
                if (!Windows().TryGetValue(pid, out windows)) return Host.Row("result", "no-window");
                foreach (IntPtr window in windows) PostMessageW(window, WmClose, IntPtr.Zero, IntPtr.Zero);
                return Host.Row("result", WaitForSingleObject(handle, 4000) == 0 ? "closed" : "still-running");
            }
            finally { CloseHandle(handle); }
        }

        private static object End(Args args)
        {
            int pid;
            IntPtr handle = OpenChecked(args, out pid);
            try
            {
                if (!TerminateProcess(handle, 1)) throw new Refused("Windows refused to end this process");
                return Host.Row("result", WaitForSingleObject(handle, 4000) == 0 ? "closed" : "still-running");
            }
            finally { CloseHandle(handle); }
        }
    }
}
