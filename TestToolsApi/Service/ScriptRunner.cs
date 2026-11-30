using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Nodes;
using Jint;
using Jint.Native;
using Jint.Runtime;

/// <summary>
/// 受限的 JavaScript 脚本执行（D19：Jint，纯 .NET，不起外部进程）。
/// 脚本里能用的只有下面这些（不开放 .NET 类型、文件、网络）：
///   vars.get(name) / vars.put(name, value) / vars.remove(name) / vars.all()   运行时变量（场景、请求共用）
///   params.xxx                                                                 公共脚本的传递参数
///   request  { method, url, headers{}, query{}, body }                         前置脚本可修改，修改结果用于发送
///   response { status, headers{}, body, durationMs, json() }                   后置脚本只读
///   log.info / log.warn / log.error / console.log                              输出到执行结果
///   assert(condition, message)                                                 记一条断言
///   stopTest(message)                                                          终止当前测试（后续步骤不再执行）
/// 限制：5 秒超时、32 MB 内存、100 万条语句、256 层递归；日志最多 500 行。
/// </summary>
public class ScriptRunner
{
  public const string LanguageJavaScript = "JavaScript";
  private const int MaxLogs = 500, MaxLogLength = 2000;

  public class Context
  {
    public Dictionary<string, string> Vars { get; set; } = new();
    public Dictionary<string, string> Params { get; set; } = new();
    public JsonNode? Request { get; set; }
    public JsonNode? Response { get; set; }
  }

  public record LogLine(string Level, string Message, DateTime Time);

  public class Result
  {
    public bool Success { get; set; } = true;
    public string? Error { get; set; }
    public bool Stopped { get; set; }
    public string? StopMessage { get; set; }
    public long DurationMs { get; set; }
    public List<LogLine> Logs { get; set; } = new();
    public List<AssertionOutcome> Assertions { get; set; } = new();
    /// <summary>前置脚本修改后的请求（JSON）。</summary>
    public JsonNode? Request { get; set; }
    public Dictionary<string, string> Vars { get; set; } = new();
  }

  private const string Prelude = """
    'use strict';
    const __fmt = (a) => a.map((x) => (typeof x === 'string' ? x : (() => { try { return JSON.stringify(x); } catch (e) { return String(x); } })())).join(' ');
    const log = Object.freeze({
      info: (...a) => __log('INFO', __fmt(a)), warn: (...a) => __log('WARN', __fmt(a)),
      error: (...a) => __log('ERROR', __fmt(a)), debug: (...a) => __log('DEBUG', __fmt(a)),
    });
    const console = Object.freeze({ log: log.info, info: log.info, warn: log.warn, error: log.error, debug: log.debug });
    const __str = (v) => (v === undefined || v === null ? '' : (typeof v === 'string' ? v : JSON.stringify(v)));
    const vars = Object.freeze({
      get: (n) => { const v = __vars_get(String(n)); return v === null ? undefined : v; },
      put: (n, v) => __vars_put(String(n), __str(v)),
      remove: (n) => __vars_remove(String(n)),
      all: () => JSON.parse(__vars_all()),
    });
    const params = Object.freeze(JSON.parse(__params_json));
    const request = __request_json ? JSON.parse(__request_json) : undefined;
    const response = __response_json ? JSON.parse(__response_json) : undefined;
    if (response) { Object.defineProperty(response, 'json', { value: function () { return JSON.parse(this.body || 'null'); } }); }
    function assert(condition, message) { __assert(!!condition, message === undefined || message === null ? '' : String(message)); }
    function stopTest(message) { __stop(message === undefined || message === null ? '' : String(message)); throw new Error('__STOP_TEST__'); }
    """;

  public Result Run(string script, Context ctx)
  {
    var result = new Result();
    var vars = new Dictionary<string, string>(ctx.Vars);
    var sw = Stopwatch.StartNew();
    void Log(string level, string message)
    {
      if (result.Logs.Count >= MaxLogs) return;
      result.Logs.Add(new LogLine(level, message.Length > MaxLogLength ? message[..MaxLogLength] + "…" : message, DateTime.UtcNow));
    }
    try
    {
      var engine = new Engine(o => o
        .TimeoutInterval(TimeSpan.FromSeconds(5))
        .LimitMemory(32_000_000)
        .MaxStatements(1_000_000)
        .LimitRecursion(256)
        .Strict());
      engine.SetValue("__log", new Action<string, string>(Log));
      engine.SetValue("__vars_get", new Func<string, string?>(n => vars.TryGetValue(n, out var v) ? v : null));
      engine.SetValue("__vars_put", new Action<string, string>((n, v) => { if (n.Length is > 0 and <= 255) vars[n] = v; }));
      engine.SetValue("__vars_remove", new Action<string>(n => vars.Remove(n)));
      engine.SetValue("__vars_all", new Func<string>(() => JsonSerializer.Serialize(vars)));
      engine.SetValue("__params_json", JsonSerializer.Serialize(ctx.Params));
      engine.SetValue("__request_json", ctx.Request?.ToJsonString() ?? "");
      engine.SetValue("__response_json", ctx.Response?.ToJsonString() ?? "");
      engine.SetValue("__assert", new Action<bool, string>((ok, msg) =>
        result.Assertions.Add(new AssertionOutcome { Type = "Script", Path = "assert", ExpectedValue = msg, ActualValue = ok ? "true" : "false", Passed = ok, Message = msg })));
      engine.SetValue("__stop", new Action<string>(msg => { result.Stopped = true; result.StopMessage = msg; }));
      // prelude and user script run in one program so `const request` stays reachable for the read-back below
      engine.Execute(Prelude + "\n" + (script ?? "") + "\n;globalThis.__request_out = request === undefined ? null : JSON.stringify(request);");
      var outJson = engine.GetValue("__request_out");
      if (outJson.IsString()) result.Request = JsonNode.Parse(outJson.AsString());
    }
    catch (JavaScriptException ex) when (result.Stopped || ex.Message.Contains("__STOP_TEST__"))
    {
      result.Stopped = true;
    }
    catch (JavaScriptException ex)
    {
      result.Success = false;
      result.Error = ex.Location.Start.Line > 0 ? $"{ex.Message} (line {Math.Max(1, ex.Location.Start.Line - PreludeLines)})" : ex.Message;
    }
    catch (TimeoutException) { result.Success = false; result.Error = "Script timed out (5 s)."; }
    catch (MemoryLimitExceededException) { result.Success = false; result.Error = "Script used too much memory (32 MB)."; }
    catch (StatementsCountOverflowException) { result.Success = false; result.Error = "Script ran too many statements."; }
    catch (RecursionDepthOverflowException) { result.Success = false; result.Error = "Script recursion is too deep."; }
    catch (Exception ex)
    {
      // syntax errors (Acornima) and any other engine error
      result.Success = false; result.Error = ex.Message;
    }
    sw.Stop();
    result.DurationMs = sw.ElapsedMilliseconds;
    result.Vars = vars;
    return result;
  }

  private static readonly int PreludeLines = Prelude.Split('\n').Length;

}
