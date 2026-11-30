using System.Collections.Concurrent;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

/// <summary>资源池的读取与并发计算（计划执行、项目可选资源池共用）。</summary>
public static class ResourcePools
{
  public const string DefaultName = "Default resource pool";
  private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

  public static ResourcePoolConfig ConfigOf(ResourcePool p)
  {
    try { return JsonSerializer.Deserialize<ResourcePoolConfig>(p.ConfigJson, Json) ?? new(); } catch (JsonException) { return new(); }
  }
  public static string ToJson(object value) => JsonSerializer.Serialize(value, Json);
  public static List<int> OrgIdsOf(string json)
  {
    try { return JsonSerializer.Deserialize<List<int>>(json, Json) ?? new(); } catch (JsonException) { return new(); }
  }

  /// <summary>资源池总的最大并发：节点最大并发之和（NODE）或 K8S 的最大并发。</summary>
  public static int MaxConcurrency(ResourcePool p)
  {
    var c = ConfigOf(p);
    return Math.Max(1, p.Type == ResourcePoolTypes.K8s ? c.K8sConcurrency : c.Nodes.Sum(n => Math.Max(0, n.Concurrency)));
  }

  /// <summary>一个任务同时执行的条数：单任务并发与总并发取小。</summary>
  public static int TaskConcurrency(ResourcePool p) => Math.Max(1, Math.Min(ConfigOf(p).TaskConcurrency, MaxConcurrency(p)));

  public static bool UsableBy(ResourcePool p, int organizationId) =>
    p.Enabled && p.ApiTest && (p.AllOrg || OrgIdsOf(p.OrgIdsJson).Contains(organizationId));

  /// <summary>某组织可用的资源池（默认池排在前面）。</summary>
  public static async Task<List<ResourcePool>> UsableAsync(AppDbContext db, int organizationId, CancellationToken ct = default) =>
    (await db.ResourcePools.AsNoTracking().OrderByDescending(p => p.IsDefault).ThenBy(p => p.Id).ToListAsync(ct)).Where(p => UsableBy(p, organizationId)).ToList();

  /// <summary>项目能用的资源池：组织可用，并且项目选了"全部资源池"或在项目指定的资源池里。</summary>
  public static bool UsableByProject(ResourcePool p, Project project) =>
    UsableBy(p, project.OrganizationId) && (project.AllResourcePools || OrgIdsOf(project.ResourcePoolIdsJson ?? "[]").Contains(p.Id));

  public static async Task<List<ResourcePool>> UsableForProjectAsync(AppDbContext db, int projectId, CancellationToken ct = default)
  {
    var project = await db.Projects.IgnoreQueryFilters().AsNoTracking().FirstOrDefaultAsync(p => p.Id == projectId, ct);
    if (project == null) return new();
    return (await db.ResourcePools.AsNoTracking().OrderByDescending(p => p.IsDefault).ThenBy(p => p.Id).ToListAsync(ct)).Where(p => UsableByProject(p, project)).ToList();
  }

  /// <summary>项目执行时用的资源池：指定且可用就用它，否则用项目可用的第一个。</summary>
  public static async Task<ResourcePool?> PickForProjectAsync(AppDbContext db, int projectId, int? poolId, CancellationToken ct = default)
  {
    var usable = await UsableForProjectAsync(db, projectId, ct);
    return usable.FirstOrDefault(p => p.Id == poolId) ?? usable.FirstOrDefault();
  }

  /// <summary>执行时实际用的资源池：指定且可用就用它，否则用该组织可用的第一个（通常是默认池）。</summary>
  public static async Task<ResourcePool?> PickAsync(AppDbContext db, int organizationId, int? poolId, CancellationToken ct = default)
  {
    var usable = await UsableAsync(db, organizationId, ct);
    return usable.FirstOrDefault(p => p.Id == poolId) ?? usable.FirstOrDefault();
  }

  public static void Seed(AppDbContext db)
  {
    if (db.ResourcePools.Any()) return;
    db.ResourcePools.Add(new ResourcePool
    {
      Name = DefaultName, IsDefault = true, Type = ResourcePoolTypes.Node, AllOrg = true, ApiTest = true, CreatedBy = "system",
      Description = "Runs inside the TestTools server.",
      ConfigJson = ToJson(new ResourcePoolConfig { Nodes = { new ResourcePoolNode { Ip = "127.0.0.1", Port = 8000, Concurrency = 10 } }, TaskConcurrency = 3 }),
    });
    db.SaveChanges();
  }
}

/// <summary>
/// 资源池的总并发闸门：同一资源池上所有正在执行的任务共享"最大并发"。
/// 资源池的并发改了以后，新开始的任务用新的上限（已在等待的按旧闸门走完）。
/// </summary>
public class ResourcePoolGate
{
  private readonly ConcurrentDictionary<int, (int Size, SemaphoreSlim Gate)> _gates = new();

  public SemaphoreSlim For(ResourcePool pool)
  {
    var size = ResourcePools.MaxConcurrency(pool);
    return _gates.AddOrUpdate(pool.Id, _ => (size, new SemaphoreSlim(size)), (_, old) => old.Size == size ? old : (size, new SemaphoreSlim(size))).Gate;
  }
}

/// <summary>系统设置 › 资源池（权限 system.pool）。项目侧可用资源池见 GET projects/{id}/resource-pools。</summary>
[ApiController]
[Authorize]
public class ResourcePoolsController : ControllerBase
{
  private readonly AppDbContext _db;
  private readonly PlatformAccess _access;
  private readonly IAuditLogService _audit;
  public ResourcePoolsController(AppDbContext db, PlatformAccess access, IAuditLogService audit) { _db = db; _access = access; _audit = audit; }

  public class PoolDto
  {
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public string Type { get; set; } = ResourcePoolTypes.Node;
    public bool Enabled { get; set; } = true;
    public bool AllOrg { get; set; } = true;
    public List<int> OrgIds { get; set; } = new();
    public bool ApiTest { get; set; } = true;
    public ResourcePoolConfig Config { get; set; } = new();
  }

  private async Task<IActionResult?> RequireAsync(string action)
  {
    var needed = Permissions.Of("system.pool", action);
    return await _access.HasSystemAsync(needed) ? null : ApiError.Denied(needed);
  }
  private static ObjectResult NotFoundPool() => ApiError.NotFound("pool.notFound", "Resource pool does not exist.");
  private static ObjectResult Invalid(string code, string message) => ApiError.BadRequest(code, message);

  private async Task<object> RowAsync(ResourcePool p, Dictionary<int, string>? orgNames = null)
  {
    orgNames ??= await _db.Organizations.Where(o => o.DeletedAt == null).ToDictionaryAsync(o => o.Id, o => o.Name);
    var cfg = ResourcePools.ConfigOf(p);
    if (!string.IsNullOrEmpty(cfg.Token)) cfg.Token = "******"; // Token 只写
    return new
    {
      p.Id, p.Name, p.Description, p.Type, p.Enabled, p.IsDefault, p.AllOrg, p.ApiTest, p.CreatedBy, p.CreatedAt, p.UpdatedAt,
      orgIds = ResourcePools.OrgIdsOf(p.OrgIdsJson),
      organizations = ResourcePools.OrgIdsOf(p.OrgIdsJson).Where(orgNames.ContainsKey).Select(id => new { id, name = orgNames[id] }),
      maxConcurrency = ResourcePools.MaxConcurrency(p), taskConcurrency = cfg.TaskConcurrency, config = cfg,
    };
  }

  [HttpGet("api/v1/system/resource-pools")]
  public async Task<IActionResult> List([FromQuery] string? keyword)
  {
    var denied = await RequireAsync(Permissions.Read); if (denied != null) return denied;
    var q = _db.ResourcePools.AsNoTracking();
    if (!string.IsNullOrWhiteSpace(keyword)) q = q.Where(p => p.Name.Contains(keyword.Trim()));
    var list = await q.OrderByDescending(p => p.IsDefault).ThenByDescending(p => p.UpdatedAt).ToListAsync();
    var orgNames = await _db.Organizations.Where(o => o.DeletedAt == null).ToDictionaryAsync(o => o.Id, o => o.Name);
    var rows = new List<object>();
    foreach (var p in list) rows.Add(await RowAsync(p, orgNames));
    return Ok(rows);
  }

  [HttpGet("api/v1/system/resource-pools/{id:int}")]
  public async Task<IActionResult> Get(int id)
  {
    var denied = await RequireAsync(Permissions.Read); if (denied != null) return denied;
    var p = await _db.ResourcePools.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id);
    return p == null ? NotFoundPool() : Ok(await RowAsync(p));
  }

  private async Task<IActionResult?> ValidateAsync(PoolDto dto, int? id, ResourcePool? existing)
  {
    var name = dto.Name?.Trim() ?? "";
    if (name.Length is 0 or > 100) return Invalid("pool.nameRequired", "Resource pool name is required (up to 100 characters).");
    if (await _db.ResourcePools.AnyAsync(p => p.Name == name && p.Id != id)) return ApiError.Conflict("pool.nameExists", "A resource pool with this name already exists.");
    if (dto.Description?.Length > 1000) return Invalid("pool.descriptionTooLong", "Description is too long.");
    if (dto.Type is not (ResourcePoolTypes.Node or ResourcePoolTypes.K8s)) return Invalid("pool.invalidType", "Type must be NODE or K8S.");
    if (!dto.ApiTest) return Invalid("pool.useRequired", "Choose at least one use.");
    if (!dto.AllOrg)
    {
      if (dto.OrgIds.Count == 0) return Invalid("pool.orgRequired", "Choose at least one organization.");
      var known = await _db.Organizations.Where(o => o.DeletedAt == null && dto.OrgIds.Contains(o.Id)).CountAsync();
      if (known != dto.OrgIds.Distinct().Count()) return Invalid("pool.orgNotFound", "An organization does not exist.");
    }
    var c = dto.Config ?? new ResourcePoolConfig();
    if (c.TaskConcurrency is < 1 or > 1000) return Invalid("pool.invalidTaskConcurrency", "Maximum concurrency per task must be 1 - 1000.");
    if (dto.Type == ResourcePoolTypes.Node)
    {
      if (c.Nodes.Count == 0) return Invalid("pool.nodeRequired", "Add at least one node.");
      if (c.Nodes.Count > 200) return Invalid("pool.tooManyNodes", "At most 200 nodes.");
      foreach (var n in c.Nodes)
      {
        if (string.IsNullOrWhiteSpace(n.Ip) || n.Ip.Trim().Length > 255 || n.Ip.Any(char.IsWhiteSpace)) return Invalid("pool.ipRequired", "Each node needs an IP address or domain name.");
        if (n.Port is < 1 or > 65535) return Invalid("pool.invalidPort", "Port must be 1 - 65535.");
        if (n.Concurrency is < 1 or > 10000) return Invalid("pool.invalidConcurrency", "Maximum concurrency must be 1 - 10000.");
      }
      if (c.Nodes.GroupBy(n => $"{n.Ip.Trim()}:{n.Port}").Any(g => g.Count() > 1)) return Invalid("pool.duplicateNode", "The same node (IP and port) is listed twice.");
    }
    else
    {
      if (string.IsNullOrWhiteSpace(c.ApiUrl) || !Uri.TryCreate(c.ApiUrl.Trim(), UriKind.Absolute, out _)) return Invalid("pool.apiUrlRequired", "The Kubernetes API address is required.");
      var keepsToken = c.Token == "******" && !string.IsNullOrEmpty(existing == null ? null : ResourcePools.ConfigOf(existing).Token);
      if (string.IsNullOrWhiteSpace(c.Token) || (c.Token == "******" && !keepsToken)) return Invalid("pool.tokenRequired", "The token is required.");
      if (string.IsNullOrWhiteSpace(c.Namespace)) return Invalid("pool.namespaceRequired", "The namespace is required.");
      if (string.IsNullOrWhiteSpace(c.DeployName)) return Invalid("pool.deployNameRequired", "The deploy name is required.");
      if (c.K8sConcurrency is < 1 or > 10000) return Invalid("pool.invalidConcurrency", "Maximum concurrency must be 1 - 10000.");
    }
    return null;
  }

  private static void Apply(ResourcePool p, PoolDto dto, ResourcePool? existing)
  {
    var c = dto.Config ?? new ResourcePoolConfig();
    if (c.Token == "******" && existing != null) c.Token = ResourcePools.ConfigOf(existing).Token;
    if (dto.Type == ResourcePoolTypes.Node) { c.ApiUrl = null; c.Token = null; c.Namespace = null; c.DeployName = null; }
    else c.Nodes = new();
    foreach (var n in c.Nodes) n.Ip = n.Ip.Trim();
    p.Name = dto.Name.Trim(); p.Description = string.IsNullOrWhiteSpace(dto.Description) ? null : dto.Description.Trim(); p.Type = dto.Type;
    p.AllOrg = dto.AllOrg; p.OrgIdsJson = ResourcePools.ToJson(dto.AllOrg ? new List<int>() : dto.OrgIds.Distinct().ToList());
    p.ApiTest = dto.ApiTest; p.ConfigJson = ResourcePools.ToJson(c); p.UpdatedAt = DateTime.UtcNow;
  }

  [HttpPost("api/v1/system/resource-pools")]
  public async Task<IActionResult> Create([FromBody] PoolDto dto)
  {
    var denied = await RequireAsync(Permissions.Add); if (denied != null) return denied;
    var bad = await ValidateAsync(dto, null, null); if (bad != null) return bad;
    var p = new ResourcePool { Enabled = dto.Enabled, CreatedBy = _access.Username };
    Apply(p, dto, null);
    _db.ResourcePools.Add(p);
    await _db.SaveChangesAsync();
    await _audit.LogCrudAsync("Create", "ResourcePool", "ResourcePool", p.Id.ToString(), null, new { p.Id, p.Name, p.Type }, $"Created resource pool '{p.Name}'");
    return Ok(new { p.Id });
  }

  [HttpPut("api/v1/system/resource-pools/{id:int}")]
  public async Task<IActionResult> Update(int id, [FromBody] PoolDto dto)
  {
    var denied = await RequireAsync(Permissions.Update); if (denied != null) return denied;
    var p = await _db.ResourcePools.FirstOrDefaultAsync(x => x.Id == id);
    if (p == null) return NotFoundPool();
    var bad = await ValidateAsync(dto, id, p); if (bad != null) return bad;
    if (p.IsDefault && (!dto.AllOrg || !dto.Enabled)) return Invalid("pool.defaultRestricted", "The default resource pool stays enabled for all organizations.");
    var old = new { p.Name, p.Type, p.Enabled };
    Apply(p, dto, p);
    if (!p.IsDefault) p.Enabled = dto.Enabled;
    await _db.SaveChangesAsync();
    await _audit.LogCrudAsync("Update", "ResourcePool", "ResourcePool", p.Id.ToString(), old, new { p.Name, p.Type, p.Enabled }, $"Updated resource pool '{p.Name}'");
    return Ok();
  }

  [HttpPost("api/v1/system/resource-pools/{id:int}/{op:regex(^(enable|disable)$)}")]
  public async Task<IActionResult> Toggle(int id, string op)
  {
    var denied = await RequireAsync(Permissions.Update); if (denied != null) return denied;
    var p = await _db.ResourcePools.FirstOrDefaultAsync(x => x.Id == id);
    if (p == null) return NotFoundPool();
    if (p.IsDefault && op == "disable") return Invalid("pool.defaultRestricted", "The default resource pool cannot be disabled.");
    p.Enabled = op == "enable"; p.UpdatedAt = DateTime.UtcNow;
    await _db.SaveChangesAsync();
    await _audit.LogCrudAsync(op == "enable" ? "Enable" : "Disable", "ResourcePool", "ResourcePool", p.Id.ToString(), null, new { p.Enabled }, $"{(p.Enabled ? "Enabled" : "Disabled")} resource pool '{p.Name}'");
    return Ok();
  }

  [HttpDelete("api/v1/system/resource-pools/{id:int}")]
  public async Task<IActionResult> Delete(int id)
  {
    var denied = await RequireAsync(Permissions.Delete); if (denied != null) return denied;
    var p = await _db.ResourcePools.FirstOrDefaultAsync(x => x.Id == id);
    if (p == null) return NotFoundPool();
    if (p.IsDefault) return Invalid("pool.defaultRestricted", "The default resource pool cannot be deleted.");
    // 引用它的测试点 / 计划配置回到"默认"
    await _db.PlanCollections.IgnoreQueryFilters().Where(c => c.ResourcePoolId == id).ExecuteUpdateAsync(s => s.SetProperty(c => c.ResourcePoolId, (int?)null));
    _db.ResourcePools.Remove(p);
    await _db.SaveChangesAsync();
    await _audit.LogCrudAsync("Delete", "ResourcePool", "ResourcePool", p.Id.ToString(), new { p.Name }, null, $"Deleted resource pool '{p.Name}'");
    return Ok();
  }

}

/// <summary>项目可用的资源池（项目成员都可读）。</summary>
[ApiController]
[Authorize]
[Route("api/v1/projects/{projectId:int}/resource-pools")]
[ProjectScope(null, "project.info")]
public class ProjectResourcePoolsController : ControllerBase
{
  private readonly AppDbContext _db;
  public ProjectResourcePoolsController(AppDbContext db) { _db = db; }

  /// <summary>项目可用的资源池（计划运行配置里选择）：启用、用于接口测试、应用到项目所属组织，且在项目设置的资源池范围内。</summary>
  [HttpGet]
  public async Task<IActionResult> ForProject(int projectId)
  {
    var pools = await ResourcePools.UsableForProjectAsync(_db, projectId);
    return Ok(pools.Select(p => new { p.Id, p.Name, p.IsDefault, p.Type, maxConcurrency = ResourcePools.MaxConcurrency(p), taskConcurrency = ResourcePools.TaskConcurrency(p) }));
  }
}
