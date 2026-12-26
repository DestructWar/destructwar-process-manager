// Request loop for the Windows helper. Written for C# 5 because Windows PowerShell 5.1 compiles it.
using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace DestructWar
{
    /// <summary>A problem that should be shown to the person using the tool.</summary>
    public sealed class Refused : Exception
    {
        public Refused(string message) : base(message) { }
    }

    /// <summary>Checked access to request arguments.</summary>
    public sealed class Args
    {
        private readonly IDictionary<string, object> map;
        public Args(IDictionary<string, object> map) { this.map = map; }

        public string Text(string name, int max)
        {
            object v;
            string s = map.TryGetValue(name, out v) ? v as string : null;
            if (string.IsNullOrEmpty(s) || s.Length > max || s.IndexOf('\0') >= 0) throw new Refused("Invalid value for " + name);
            return s;
        }

        public int Int(string name, int min, int max)
        {
            object v;
            if (!map.TryGetValue(name, out v) || !(v is int) || (int)v < min || (int)v > max) throw new Refused("Invalid value for " + name);
            return (int)v;
        }

        public long Long(string name)
        {
            object v;
            if (map.TryGetValue(name, out v)) { if (v is int) return (int)v; if (v is long) return (long)v; }
            throw new Refused("Invalid value for " + name);
        }

        public bool Bool(string name)
        {
            object v;
            return map.TryGetValue(name, out v) && v is bool && (bool)v;
        }

        public List<string> Texts(string name, int maxItems, int maxLength)
        {
            object v;
            var list = map.TryGetValue(name, out v) ? v as IList : null;
            if (list == null || list.Count > maxItems) throw new Refused("Invalid value for " + name);
            var result = new List<string>();
            foreach (object item in list)
            {
                string s = item as string;
                if (string.IsNullOrEmpty(s) || s.Length > maxLength || s.IndexOf('\0') >= 0) throw new Refused("Invalid value for " + name);
                result.Add(s);
            }
            return result;
        }
    }

    public delegate object Operation(Args args);

    public static class Host
    {
        private static readonly Dictionary<string, Operation> Table = new Dictionary<string, Operation>(StringComparer.Ordinal);
        private static readonly object Gate = new object();
        private static StreamWriter output;

        public static void Add(string name, Operation operation) { Table.Add(name, operation); }

        public static Dictionary<string, object> Row(params object[] pairs)
        {
            var row = new Dictionary<string, object>();
            for (int i = 0; i < pairs.Length; i += 2) row[(string)pairs[i]] = pairs[i + 1];
            return row;
        }

        private static JavaScriptSerializer Json() { return new JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 32 }; }

        private static void Send(Dictionary<string, object> message)
        {
            string line = Json().Serialize(message);
            lock (Gate) { output.WriteLine(line); output.Flush(); }
        }

        private static void Handle(object state)
        {
            object id = null;
            try
            {
                var message = Json().DeserializeObject((string)state) as Dictionary<string, object>;
                if (message == null || !message.TryGetValue("id", out id)) return;
                Operation operation;
                if (!Table.TryGetValue(message["op"] as string ?? "", out operation)) throw new Refused("Unknown operation");
                object data = operation(new Args(message["args"] as Dictionary<string, object> ?? new Dictionary<string, object>()));
                Send(Row("id", id, "ok", true, "data", data));
            }
            catch (Exception e)
            {
                try { Send(Row("id", id, "ok", false, "error", e is Refused ? e.Message : e.GetType().Name + ": " + e.Message)); }
                catch (IOException) { }
            }
        }

        public static void Run()
        {
            var utf8 = new UTF8Encoding(false);
            output = new StreamWriter(Console.OpenStandardOutput(), utf8);
            ThreadPool.SetMinThreads(32, 8);
            using (var input = new StreamReader(Console.OpenStandardInput(), utf8))
            {
                string line;
                while ((line = input.ReadLine()) != null) if (line.Length > 0) ThreadPool.QueueUserWorkItem(Handle, line);
            }
        }
    }
}
