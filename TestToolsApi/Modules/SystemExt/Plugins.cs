using System.Collections.Concurrent;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.Loader;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using TestTools.Plugin;

/// <summary>
/// 插件的程序集上下文：可卸载；插件契约（TestTools.Plugin.Abstractions）与框架程序集走默认上下文共用，
/// 其余依赖从插件目录加载。全部用字节流加载，Windows 上不锁文件，删除插件时可直接删目录。
/// </summary>
public sealed class PluginLoadContext : AssemblyLoadContext
{
  private readonly string _dir;
  public PluginLoadContext(string dir, string name) : base($"plugin:{name}", isCollectible: true) { _dir = dir; }

  protected override Assembly? Load(AssemblyName name)
  {
    if (name.Name == typeof(IProtocolPlugin).Assembly.GetName().Name) return null;
    if (Default.Assemblies.Any(a => a.GetName().Name == name.Name)) return null;
    var local = Path.Combine(_dir, name.Name + ".dll");
    return File.Exists(local) ? LoadBytes(local) : null;
  }

  public Assembly LoadBytes(string path)
  {
    using var fs = new MemoryStream(File.ReadAllBytes(path));
    var pdb = Path.ChangeExtension(path, ".pdb");
    if (File.Exists(pdb)) { using var ps = new MemoryStream(File.ReadAllBytes(pdb)); return LoadFromStream(fs, ps); }
    return LoadFromStream(fs);
  }
}

/// <summary>
/// 系统设置 › 插件：已上传协议插件的加载与查找。文件在 {ContentRoot}/data/plugins/{id}/（可用 Plugins:Root 配置）。
/// 插件代码在服务进程里以服务的权限运行——只有有"插件-新建"权限的人能上传（默认只有系统管理员）。
/// </summary>
public class PluginManager
{
  public const int MaxFields = 50;
  private static readonly Regex ProtocolPattern = new(@"^[A-Z][A-Z0-9_-]{0,31}$");
  private static readonly string[] FieldTypes = { "input", "password", "textarea", "number", "select", "switch" };
  /// <summary>所有已登记插件的协议名（含停用的），让已保存的请求保留协议。</summary>
  private static readonly ConcurrentDictionary<string, int> KnownProtocols = new(StringComparer.OrdinalIgnoreCase);

  private readonly ConcurrentDictionary<int, Loaded> _loaded = new();
  private readonly ILogger<PluginManager> _log;
  public string Root { get; }

  public record Loaded(int Id, string Protocol, IProtocolPlugin Instance, PluginLoadContext Context);
  public record Inspection(string Dir, string EntryAssembly, string Protocol, string Name, string Version, string? Description, IReadOnlyList<PluginField> Fields);

  public PluginManager(IConfiguration config, IWebHostEnvironment env, ILogger<PluginManager> log)
  {
    _log = log;
    var configured = config["Plugins:Root"];
    Root = Path.GetFullPath(string.IsNullOrWhiteSpace(configured) ? Path.Combine(env.ContentRootPath, "data", "plugins") : configured);
    Directory.CreateDirectory(Root);
  }

  public static bool IsKnown(string protocol) => KnownProtocols.ContainsKey(protocol);
  public string DirOf(int id) => Path.Combine(Root, id.ToString());

  /// <summary>启动时加载全部启用的插件（失败的记日志，不影响启动）。</summary>
  public void LoadAll(AppDbContext db)
  {
    foreach (var p in db.PluginPackages.AsNoTracking().ToList())
    {
      KnownProtocols[p.Protocol] = p.Id;
      if (!p.Enabled) continue;
      try { Load(p); } catch (Exception ex) { _log.LogWarning(ex, "Plugin {Plugin} ({Protocol}) failed to load", p.Name, p.Protocol); }
    }
  }

  public string? LoadError(int id) => _errors.GetValueOrDefault(id);
  private readonly ConcurrentDictionary<int, string> _errors = new();

  public void Load(PluginPackage p)
  {
    Unload(p.Id);
    KnownProtocols[p.Protocol] = p.Id;
    try
    {
      var dir = DirOf(p.Id);
      var (ctx, instance) = Activate(dir, p.EntryAssembly, p.Protocol);
      if (!string.Equals(instance.Protocol, p.Protocol, StringComparison.OrdinalIgnoreCase)) { ctx.Unload(); throw new InvalidOperationException($"The plugin now reports protocol '{instance.Protocol}'."); }
      _loaded[p.Id] = new Loaded(p.Id, p.Protocol, instance, ctx);
      _errors.TryRemove(p.Id, out _);
    }
    catch (Exception ex) { _errors[p.Id] = ex.Message; throw; }
  }

  /// <summary>登记协议名（停用的插件也登记，已保存的请求保留协议）。</summary>
  public void Register(PluginPackage p) => KnownProtocols[p.Protocol] = p.Id;

  public void Unload(int id)
  {
    if (_loaded.TryRemove(id, out var l)) l.Context.Unload();
  }

  public void Forget(PluginPackage p)
  {
    Unload(p.Id);
    KnownProtocols.TryRemove(p.Protocol, out _);
    _errors.TryRemove(p.Id, out _);
  }

  public Loaded? Get(int id) => _loaded.GetValueOrDefault(id);
  public Loaded? GetByProtocol(string protocol) => _loaded.Values.FirstOrDefault(l => string.Equals(l.Protocol, protocol, StringComparison.OrdinalIgnoreCase));

  private static (PluginLoadContext, IProtocolPlugin) Activate(string dir, string entry, string name)
  {
    var ctx = new PluginLoadContext(dir, name);
    try
    {
      var asm = ctx.LoadBytes(Path.Combine(dir, entry));
      var type = asm.GetExportedTypes().FirstOrDefault(t => t.IsClass && !t.IsAbstract && typeof(IProtocolPlugin).IsAssignableFrom(t) && t.GetConstructor(Type.EmptyTypes) != null)
        ?? throw new InvalidOperationException("No public class implementing IProtocolPlugin with a parameterless constructor was found.");
      return (ctx, (IProtocolPlugin)Activator.CreateInstance(type)!);
    }
    catch { ctx.Unload(); throw; }
  }

  /// <summary>
  /// 检查上传的文件（.dll 或含 .dll 的 .zip）：解到临时目录，找到实现 IProtocolPlugin 的程序集并读出元数据。
  /// 成功时返回临时目录（由调用方移动到插件目录或删除）。
  /// </summary>
  public Inspection Inspect(Stream content, string fileName)
  {
    var temp = Path.Combine(Root, "_upload", Guid.NewGuid().ToString("N"));
    Directory.CreateDirectory(temp);
    try
    {
      var ext = Path.GetExtension(fileName).ToLowerInvariant();
      if (ext == ".dll")
      {
        using var fs = File.Create(Path.Combine(temp, SafeName(Path.GetFileName(fileName))));
        content.CopyTo(fs);
      }
      else if (ext == ".zip")
      {
        using var zip = new ZipArchive(content, ZipArchiveMode.Read);
        if (zip.Entries.Count > 500) throw new InvalidOperationException("The package contains too many files.");
        long total = 0;
        foreach (var e in zip.Entries)
        {
          if (string.IsNullOrEmpty(e.Name)) continue; // 目录
          total += e.Length;
          if (total > 200L * 1024 * 1024) throw new InvalidOperationException("The unpacked package is larger than 200 MB.");
          // 只取文件名，忽略压缩包里的目录结构（同时挡掉 ../ 之类的路径）
          var target = Path.Combine(temp, SafeName(e.Name));
          e.ExtractToFile(target, overwrite: true);
        }
      }
      else throw new InvalidOperationException("Upload a .dll file or a .zip package.");

      Exception? last = null;
      foreach (var dll in Directory.GetFiles(temp, "*.dll").OrderBy(f => f))
      {
        var entry = Path.GetFileName(dll);
        if (entry.Equals("TestTools.Plugin.Abstractions.dll", StringComparison.OrdinalIgnoreCase)) continue;
        PluginLoadContext? ctx = null;
        try
        {
          (ctx, var plugin) = Activate(temp, entry, entry);
          var meta = Validate(plugin);
          return new Inspection(temp, entry, meta.Protocol, meta.Name, meta.Version, meta.Description, meta.Fields);
        }
        catch (InvalidOperationException ex) when (ex.Message.StartsWith("No public class")) { last = ex; }
        catch (BadImageFormatException) { }
        catch (ReflectionTypeLoadException ex) { last = new InvalidOperationException(ex.LoaderExceptions.FirstOrDefault()?.Message ?? ex.Message); }
        finally { ctx?.Unload(); }
      }
      throw last as InvalidOperationException ?? new InvalidOperationException("No plugin assembly was found in the upload.");
    }
    catch
    {
      TryDelete(temp);
      throw;
    }
  }

  private static string SafeName(string name)
  {
    var n = Path.GetFileName(name);
    foreach (var c in Path.GetInvalidFileNameChars()) n = n.Replace(c, '_');
    return n.Length == 0 ? "file" : n;
  }

  private record Meta(string Protocol, string Name, string Version, string? Description, IReadOnlyList<PluginField> Fields);

  private static Meta Validate(IProtocolPlugin p)
  {
    var protocol = (p.Protocol ?? "").Trim().ToUpperInvariant();
    if (!ProtocolPattern.IsMatch(protocol)) throw new InvalidOperationException("The plugin's protocol must be 1-32 letters, digits, '-' or '_', starting with a letter.");
    if (ApiCodes.Protocols.Contains(protocol)) throw new InvalidOperationException($"'{protocol}' is a built-in protocol.");
    var name = (p.Name ?? "").Trim();
    if (name.Length is 0 or > 100) throw new InvalidOperationException("The plugin name must be 1-100 characters.");
    var version = (p.Version ?? "").Trim();
    if (version.Length is 0 or > 50) throw new InvalidOperationException("The plugin version must be 1-50 characters.");
    var fields = p.Fields ?? Array.Empty<PluginField>();
    if (fields.Count == 0 || fields.Count > MaxFields) throw new InvalidOperationException($"The plugin must define 1-{MaxFields} fields.");
    foreach (var f in fields)
    {
      if (string.IsNullOrWhiteSpace(f.Key) || f.Key.Length > 64 || !Regex.IsMatch(f.Key, @"^[A-Za-z_][A-Za-z0-9_.-]*$")) throw new InvalidOperationException($"Field key '{f.Key}' is not valid.");
      if (!FieldTypes.Contains(f.Type)) throw new InvalidOperationException($"Field '{f.Key}' has an unknown type '{f.Type}'.");
      if (f.Type == "select" && (f.Options == null || f.Options.Count == 0)) throw new InvalidOperationException($"Select field '{f.Key}' needs options.");
    }
    if (fields.GroupBy(f => f.Key).Any(g => g.Count() > 1)) throw new InvalidOperationException("Field keys must be unique.");
    var desc = p.Description?.Trim();
    return new Meta(protocol, name, version, desc?.Length > 1000 ? desc[..1000] : desc, fields);
  }

  /// <summary>把检查过的临时目录放到插件目录。</summary>
  public void Install(Inspection ins, int id)
  {
    var dir = DirOf(id);
    TryDelete(dir);
    Directory.Move(ins.Dir, dir);
  }

  public static void TryDelete(string dir)
  {
    try { if (Directory.Exists(dir)) Directory.Delete(dir, true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
  }

  public static object FieldsOf(IProtocolPlugin p) => p.Fields.Select(f => new { f.Key, f.Label, f.Type, f.Required, f.Default, f.Options, f.Placeholder });
}

/// <summary>插件返回的响应：按 HTTP 响应的形状保存（状态码、响应头、响应体），另带一行摘要。</summary>
public class PluginProbeResult : ProbeResult
{
  public string? Summary { get; set; }
}

/// <summary>系统设置 › 插件（权限 system.plugin）以及项目可用的协议列表。</summary>
[ApiController]
[Authorize]
public class PluginsController : ControllerBase
{
  private readonly AppDbContext _db;
  private readonly PlatformAccess _access;
  private readonly PluginManager _plugins;
  private readonly IAuditLogService _audit;
  private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
  public PluginsController(AppDbContext db, PlatformAccess access, PluginManager plugins, IAuditLogService audit) { _db = db; _access = access; _plugins = plugins; _audit = audit; }

  public class PluginDto
  {
    public string? Name { get; set; }
    public string? Description { get; set; }
    public bool Global { get; set; } = true;
    public List<int> OrgIds { get; set; } = new();
    public bool Enabled { get; set; } = true;
  }

  private async Task<IActionResult?> RequireAsync(string action)
  {
    var needed = Permissions.Of("system.plugin", action);
    return await _access.HasSystemAsync(needed) ? null : ApiError.Denied(needed);
  }
  private static ObjectResult NotFoundPlugin() => ApiError.NotFound("plugin.notFound", "Plugin does not exist.");
  private static ObjectResult Invalid(string code, string message) => ApiError.BadRequest(code, message);

  private object Row(PluginPackage p, Dictionary<int, string> orgNames)
  {
    var loaded = _plugins.Get(p.Id);
    var orgIds = ResourcePools.OrgIdsOf(p.OrgIdsJson);
    return new
    {
      p.Id, p.Protocol, p.Name, p.Description, p.Version, p.FileName, p.Scenario, p.Enabled, p.Global, p.CreatedBy, p.CreatedAt, p.UpdatedAt,
      orgIds, organizations = orgIds.Where(orgNames.ContainsKey).Select(id => new { id, name = orgNames[id] }),
      loaded = loaded != null, loadError = _plugins.LoadError(p.Id),
      fields = loaded == null ? null : PluginManager.FieldsOf(loaded.Instance),
    };
  }

  [HttpGet("api/v1/system/plugins")]
  public async Task<IActionResult> List([FromQuery] string? keyword)
  {
    var denied = await RequireAsync(Permissions.Read); if (denied != null) return denied;
    var q = _db.PluginPackages.AsNoTracking();
    if (!string.IsNullOrWhiteSpace(keyword)) q = q.Where(p => p.Name.Contains(keyword.Trim()) || p.Protocol.Contains(keyword.Trim()));
    var list = await q.OrderByDescending(p => p.UpdatedAt).ToListAsync();
    var orgNames = await _db.Organizations.Where(o => o.DeletedAt == null).ToDictionaryAsync(o => o.Id, o => o.Name);
    return Ok(list.Select(p => Row(p, orgNames)));
  }

  private async Task<IActionResult?> ValidateScopeAsync(PluginDto dto)
  {
    if (dto.Name?.Trim().Length > 100) return Invalid("plugin.nameTooLong", "The plugin name can be at most 100 characters.");
    if (dto.Description?.Length > 1000) return Invalid("plugin.descriptionTooLong", "Description is too long.");
    if (!dto.Global)
    {
      if (dto.OrgIds.Count == 0) return Invalid("plugin.orgRequired", "Choose at least one organization.");
      var known = await _db.Organizations.Where(o => o.DeletedAt == null && dto.OrgIds.Contains(o.Id)).CountAsync();
      if (known != dto.OrgIds.Distinct().Count()) return Invalid("plugin.orgNotFound", "An organization does not exist.");
    }
    return null;
  }

  /// <summary>上传插件：multipart，file（.dll / .zip）+ name、description、global、orgIds（逗号分隔）、enabled。同协议已存在时替换（升级）。</summary>
  [HttpPost("api/v1/system/plugins")]
  [RequestSizeLimit(AttachmentStore.MaxSize + 1024 * 1024)]
  [RequestFormLimits(MultipartBodyLengthLimit = AttachmentStore.MaxSize + 1024 * 1024)]
  public async Task<IActionResult> Upload([FromForm] IFormFile? file, [FromForm] string? name, [FromForm] string? description,
    [FromForm] bool global = true, [FromForm] string? orgIds = null, [FromForm] bool enabled = true)
  {
    var denied = await RequireAsync(Permissions.Add); if (denied != null) return denied;
    if (file == null || file.Length == 0) return Invalid("plugin.fileRequired", "Choose a plugin file.");
    var limit = await SystemSettings.FileSizeLimitBytesAsync(_db);
    if (file.Length > limit) return Invalid("plugin.tooLarge", $"The file can be at most {limit / 1024 / 1024} MB.");
    var dto = new PluginDto
    {
      Name = name, Description = description, Global = global, Enabled = enabled,
      OrgIds = (orgIds ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries).Select(x => int.TryParse(x, out var v) ? v : 0).Where(v => v > 0).ToList(),
    };
    var bad = await ValidateScopeAsync(dto); if (bad != null) return bad;

    PluginManager.Inspection ins;
    try { await using var s = file.OpenReadStream(); ins = _plugins.Inspect(s, file.FileName); }
    catch (Exception ex) when (ex is InvalidOperationException or InvalidDataException or BadImageFormatException or IOException or FileLoadException or TypeLoadException or MissingMethodException)
    { return Invalid("plugin.invalid", ex.Message); }

    var existing = await _db.PluginPackages.FirstOrDefaultAsync(p => p.Protocol == ins.Protocol);
    var p = existing ?? new PluginPackage { Protocol = ins.Protocol, CreatedBy = _access.Username };
    p.Name = string.IsNullOrWhiteSpace(dto.Name) ? ins.Name : dto.Name.Trim();
    p.Description = string.IsNullOrWhiteSpace(dto.Description) ? ins.Description : dto.Description.Trim();
    p.Version = ins.Version; p.FileName = Path.GetFileName(file.FileName); p.EntryAssembly = ins.EntryAssembly;
    p.Global = dto.Global; p.OrgIdsJson = ResourcePools.ToJson(dto.Global ? new List<int>() : dto.OrgIds.Distinct().ToList());
    p.Enabled = dto.Enabled; p.UpdatedAt = DateTime.UtcNow;
    if (existing == null) _db.PluginPackages.Add(p);
    await _db.SaveChangesAsync();
    _plugins.Unload(p.Id);
    try { _plugins.Install(ins, p.Id); }
    catch (IOException ex) { PluginManager.TryDelete(ins.Dir); return Invalid("plugin.installFailed", ex.Message); }
    string? loadError = null;
    _plugins.Register(p);
    if (p.Enabled) { try { _plugins.Load(p); } catch (Exception ex) { loadError = ex.Message; } }
    await _audit.LogCrudAsync(existing == null ? "Create" : "Update", "Plugin", "PluginPackage", p.Id.ToString(), null,
      new { p.Protocol, p.Name, p.Version, p.FileName }, $"{(existing == null ? "Uploaded" : "Upgraded")} plugin '{p.Name}' ({p.Protocol} {p.Version})");
    return Ok(new { p.Id, p.Protocol, p.Name, p.Version, replaced = existing != null, loadError });
  }

  [HttpPut("api/v1/system/plugins/{id:int}")]
  public async Task<IActionResult> Update(int id, [FromBody] PluginDto dto)
  {
    var denied = await RequireAsync(Permissions.Update); if (denied != null) return denied;
    var p = await _db.PluginPackages.FirstOrDefaultAsync(x => x.Id == id);
    if (p == null) return NotFoundPlugin();
    if (string.IsNullOrWhiteSpace(dto.Name)) return Invalid("plugin.nameRequired", "The plugin name is required.");
    var bad = await ValidateScopeAsync(dto); if (bad != null) return bad;
    p.Name = dto.Name.Trim(); p.Description = string.IsNullOrWhiteSpace(dto.Description) ? null : dto.Description.Trim();
    p.Global = dto.Global; p.OrgIdsJson = ResourcePools.ToJson(dto.Global ? new List<int>() : dto.OrgIds.Distinct().ToList());
    var toggled = p.Enabled != dto.Enabled;
    p.Enabled = dto.Enabled; p.UpdatedAt = DateTime.UtcNow;
    await _db.SaveChangesAsync();
    string? loadError = null;
    if (toggled) loadError = Apply(p);
    await _audit.LogCrudAsync("Update", "Plugin", "PluginPackage", p.Id.ToString(), null, new { p.Name, p.Enabled, p.Global }, $"Updated plugin '{p.Name}'");
    return Ok(new { loadError });
  }

  private string? Apply(PluginPackage p)
  {
    if (!p.Enabled) { _plugins.Unload(p.Id); return null; }
    try { _plugins.Load(p); return null; } catch (Exception ex) { return ex.Message; }
  }

  [HttpPost("api/v1/system/plugins/{id:int}/{op:regex(^(enable|disable)$)}")]
  public async Task<IActionResult> Toggle(int id, string op)
  {
    var denied = await RequireAsync(Permissions.Update); if (denied != null) return denied;
    var p = await _db.PluginPackages.FirstOrDefaultAsync(x => x.Id == id);
    if (p == null) return NotFoundPlugin();
    p.Enabled = op == "enable"; p.UpdatedAt = DateTime.UtcNow;
    await _db.SaveChangesAsync();
    var loadError = Apply(p);
    await _audit.LogCrudAsync(p.Enabled ? "Enable" : "Disable", "Plugin", "PluginPackage", p.Id.ToString(), null, new { p.Enabled }, $"{(p.Enabled ? "Enabled" : "Disabled")} plugin '{p.Name}'");
    return Ok(new { loadError });
  }

  [HttpDelete("api/v1/system/plugins/{id:int}")]
  public async Task<IActionResult> Delete(int id)
  {
    var denied = await RequireAsync(Permissions.Delete); if (denied != null) return denied;
    var p = await _db.PluginPackages.FirstOrDefaultAsync(x => x.Id == id);
    if (p == null) return NotFoundPlugin();
    _plugins.Forget(p);
    _db.PluginPackages.Remove(p);
    await _db.SaveChangesAsync();
    GC.Collect(); GC.WaitForPendingFinalizers();
    PluginManager.TryDelete(_plugins.DirOf(p.Id));
    await _audit.LogCrudAsync("Delete", "Plugin", "PluginPackage", p.Id.ToString(), new { p.Protocol, p.Name }, null, $"Deleted plugin '{p.Name}'");
    return Ok();
  }

  /// <summary>某组织是否能用这个插件协议（执行时校验）。</summary>
  public static async Task<bool> UsableAsync(AppDbContext db, string protocol, int orgId)
  {
    var p = await db.PluginPackages.AsNoTracking().FirstOrDefaultAsync(x => x.Protocol == protocol);
    return p != null && p.Enabled && (p.Global || ResourcePools.OrgIdsOf(p.OrgIdsJson).Contains(orgId));
  }
}

/// <summary>项目可用的协议列表（项目成员都可读）。</summary>
[ApiController]
[Authorize]
[Route("api/v1/projects/{projectId:int}/protocols")]
[ProjectScope(null, "project.info")]
public class ProjectProtocolsController : ControllerBase
{
  private readonly AppDbContext _db;
  private readonly PluginManager _plugins;
  public ProjectProtocolsController(AppDbContext db, PluginManager plugins) { _db = db; _plugins = plugins; }

  /// <summary>项目可用的协议：内置 HTTP / DNS / DHCP，加上启用、已加载并应用到项目所属组织的插件（含请求表单字段）。</summary>
  [HttpGet]
  public async Task<IActionResult> Protocols(int projectId)
  {
    var orgId = await _db.Projects.Where(p => p.Id == projectId).Select(p => p.OrganizationId).FirstAsync();
    var list = new List<object>(ApiCodes.Protocols.Select(p => new { protocol = p, name = p, builtin = true, fields = (object?)null, version = (string?)null }));
    foreach (var p in await _db.PluginPackages.AsNoTracking().Where(p => p.Enabled).OrderBy(p => p.Protocol).ToListAsync())
    {
      if (!p.Global && !ResourcePools.OrgIdsOf(p.OrgIdsJson).Contains(orgId)) continue;
      var l = _plugins.Get(p.Id);
      if (l == null) continue;
      list.Add(new { protocol = p.Protocol, name = p.Name, builtin = false, fields = PluginManager.FieldsOf(l.Instance), version = (string?)p.Version });
    }
    return Ok(list);
  }

}
