using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 项目管理 › 环境管理（基线 /project-management/environmentManagement，权限 project.env）。
/// 左侧：全局参数（全局请求头 + 全局变量）与环境列表；右侧按页签编辑：环境变量、HTTP（域名 + 启用条件）、HOST、前置、后置、断言。
/// 接口调试 / 用例 / 场景执行时选择环境（ApiRequestRunner.UseEnvironmentAsync）。
/// </summary>
[Route("api/v1/projects/{projectId:int}/environments")]
[ProjectScope(null, "project.env")]
public class EnvironmentsController : QaControllerBase
{
  public EnvironmentsController(AppDbContext db) : base(db) { }

  public class EnvDto
  {
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public EnvConfig? Config { get; set; }
  }
  public class OrderDto { public List<int> Ids { get; set; } = new(); }
  public class ImportDto { public List<EnvDto> Environments { get; set; } = new(); public bool Cover { get; set; } }

  private static ObjectResult NotFoundEnv() => Missing("environment.notFound", "The environment does not exist.");
  private IQueryable<ProjectEnvironment> Envs => Db.ProjectEnvironments.Where(e => e.Kind == EnvironmentKinds.Environment);

  private static object View(ProjectEnvironment e, Func<string?, string?> names) => new
  {
    e.Id, e.Name, e.Description, e.Pos, config = EnvironmentService.Parse(e.ConfigJson), createdBy = names(e.CreatedBy), e.CreatedAt, updatedBy = names(e.UpdatedBy), e.UpdatedAt,
  };

  [HttpGet]
  public async Task<IActionResult> List() =>
    Ok(await Envs.OrderBy(e => e.Pos).ThenBy(e => e.Id).Select(e => new { e.Id, e.Name, e.Description, e.Pos }).ToListAsync());

  /// <summary>接口测试页的环境下拉。</summary>
  [HttpGet("options")]
  public async Task<IActionResult> Options() => Ok(await Envs.OrderBy(e => e.Pos).ThenBy(e => e.Id).Select(e => new { e.Id, e.Name }).ToListAsync());

  [HttpGet("{id:int}")]
  public async Task<IActionResult> Get(int id)
  {
    var e = await Envs.FirstOrDefaultAsync(x => x.Id == id);
    return e == null ? NotFoundEnv() : Ok(View(e, await DisplayNamesAsync(new[] { e.CreatedBy, e.UpdatedBy })));
  }

  /// <summary>配置校验：变量名唯一；HTTP 域名必填、"无条件"最多一个、按模块要选模块、按路径要填路径；Host 的 IP 与域名必填。</summary>
  private static IActionResult? ValidateConfig(EnvConfig c, bool global)
  {
    var keys = c.Variables.Select(v => v.Key?.Trim() ?? "").ToList();
    if (keys.Any(k => k.Length is 0 or > 255)) return ApiError.BadRequest("environment.variableRequired", "Variable names are required.");
    if (keys.Distinct().Count() != keys.Count) return ApiError.BadRequest("environment.variableDuplicate", "Variable names must be unique.");
    if (c.Headers.Any(h => string.IsNullOrWhiteSpace(h.Key))) return ApiError.BadRequest("environment.headerRequired", "Header names are required.");
    if (global) return null;
    foreach (var h in c.Http)
    {
      if (string.IsNullOrWhiteSpace(h.Host)) return ApiError.BadRequest("environment.hostRequired", "The domain is required.");
      if (h.Protocol is not ("http" or "https")) return ApiError.BadRequest("environment.invalidProtocol", "Protocol must be http or https.");
      if (h.Condition is not ("NONE" or "MODULE" or "PATH")) return ApiError.BadRequest("environment.invalidCondition", "Invalid condition.");
      if (h.Condition == "MODULE" && (h.ModuleIds == null || h.ModuleIds.Count == 0)) return ApiError.BadRequest("environment.moduleRequired", "Choose at least one module.");
      if (h.Condition == "PATH" && string.IsNullOrWhiteSpace(h.Path)) return ApiError.BadRequest("environment.pathRequired", "The path is required.");
    }
    if (c.Http.Count(h => h.Condition == "NONE") > 1) return ApiError.BadRequest("environment.noneExists", "Only one domain can apply to all requests.");
    if (c.Hosts.Any(h => string.IsNullOrWhiteSpace(h.Ip) || string.IsNullOrWhiteSpace(h.Domain))) return ApiError.BadRequest("environment.hostMapRequired", "Host entries need an IP and a domain.");
    foreach (var p in c.PreProcessors.Concat(c.PostProcessors))
    {
      if (p.Type is not ("SCRIPT" or "WAIT")) return ApiError.BadRequest("environment.invalidProcessor", "Invalid processor type.");
      if (p.Type == "SCRIPT" && p.Source == "COMMON" && p.CommonScriptId == null) return ApiError.BadRequest("environment.scriptRequired", "Choose a common script.");
    }
    foreach (var h in c.Http) h.Id ??= Guid.NewGuid().ToString("N")[..12];
    foreach (var p in c.PreProcessors.Concat(c.PostProcessors)) p.Id ??= Guid.NewGuid().ToString("N")[..12];
    return null;
  }

  private async Task<IActionResult?> ValidateAsync(EnvDto d, int? selfId)
  {
    var name = d.Name?.Trim() ?? "";
    if (name.Length is 0 or > 255) return Invalid("environment.nameRequired", "Environment name is required (up to 255 characters).");
    if (await Envs.AnyAsync(e => e.Name == name && e.Id != selfId)) return Invalid("environment.nameExists", "An environment with this name already exists.");
    return ValidateConfig(d.Config ??= new EnvConfig(), false);
  }

  [HttpPost]
  public async Task<IActionResult> Create([FromBody] EnvDto dto)
  {
    var err = await ValidateAsync(dto, null); if (err != null) return err;
    var pos = (await Envs.MaxAsync(e => (int?)e.Pos) ?? 0) + 1;
    var e = new ProjectEnvironment { Name = dto.Name.Trim(), Description = dto.Description, Pos = pos, ConfigJson = EnvironmentService.Serialize(dto.Config!), CreatedBy = CurrentUser, UpdatedBy = CurrentUser };
    Db.ProjectEnvironments.Add(e);
    await Db.SaveChangesAsync();
    return Ok(new { e.Id });
  }

  [HttpPut("{id:int}")]
  public async Task<IActionResult> Update(int id, [FromBody] EnvDto dto)
  {
    var e = await Envs.FirstOrDefaultAsync(x => x.Id == id);
    if (e == null) return NotFoundEnv();
    var err = await ValidateAsync(dto, id); if (err != null) return err;
    e.Name = dto.Name.Trim(); e.Description = dto.Description; e.ConfigJson = EnvironmentService.Serialize(dto.Config!);
    e.UpdatedBy = CurrentUser; e.UpdatedAt = DateTime.UtcNow;
    await Db.SaveChangesAsync();
    return Ok();
  }

  [HttpDelete("{id:int}")]
  public async Task<IActionResult> Delete(int id)
  {
    var e = await Envs.FirstOrDefaultAsync(x => x.Id == id);
    if (e == null) return NotFoundEnv();
    Db.ProjectEnvironments.Remove(e);
    await Db.SaveChangesAsync();
    return Ok();
  }

  /// <summary>复制：名称加 _copy（重名时继续追加序号）。</summary>
  [HttpPost("{id:int}/copy")]
  [RequirePermission("project.env:add")]
  public async Task<IActionResult> Copy(int id)
  {
    var e = await Envs.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id);
    if (e == null) return NotFoundEnv();
    var baseName = (e.Name.Length > 240 ? e.Name[..240] : e.Name) + "_copy";
    var name = baseName; var n = 1;
    while (await Envs.AnyAsync(x => x.Name == name)) name = $"{baseName}{++n}";
    var copy = new ProjectEnvironment { Name = name, Description = e.Description, ConfigJson = e.ConfigJson, Pos = (await Envs.MaxAsync(x => (int?)x.Pos) ?? 0) + 1, CreatedBy = CurrentUser, UpdatedBy = CurrentUser };
    Db.ProjectEnvironments.Add(copy);
    await Db.SaveChangesAsync();
    return Ok(new { copy.Id });
  }

  [HttpPut("order")]
  public async Task<IActionResult> Order([FromBody] OrderDto dto)
  {
    var list = await Envs.ToListAsync();
    var pos = 0;
    foreach (var id in dto.Ids) { var e = list.FirstOrDefault(x => x.Id == id); if (e != null) e.Pos = ++pos; }
    foreach (var e in list.Where(x => !dto.Ids.Contains(x.Id)).OrderBy(x => x.Pos)) e.Pos = ++pos;
    await Db.SaveChangesAsync();
    return Ok();
  }

  // ---- 全局参数 ----

  [HttpGet("global")]
  public async Task<IActionResult> Global()
  {
    var g = await EnvironmentService.EnsureGlobalAsync(Db, CurrentUser);
    var c = EnvironmentService.Parse(g.ConfigJson);
    return Ok(new { headers = c.Headers, variables = c.Variables, g.UpdatedAt });
  }

  public class GlobalDto { public List<ApiRequestRunner.KeyValueItem> Headers { get; set; } = new(); public List<EnvVariable> Variables { get; set; } = new(); }

  [HttpPut("global")]
  [RequirePermission("project.env:update")]
  public async Task<IActionResult> SaveGlobal([FromBody] GlobalDto dto)
  {
    var c = new EnvConfig { Headers = dto.Headers, Variables = dto.Variables };
    var err = ValidateConfig(c, true); if (err != null) return err;
    var g = await EnvironmentService.EnsureGlobalAsync(Db, CurrentUser);
    g.ConfigJson = EnvironmentService.Serialize(c); g.UpdatedBy = CurrentUser; g.UpdatedAt = DateTime.UtcNow;
    await Db.SaveChangesAsync();
    return Ok();
  }

  // ---- 导入 / 导出（JSON） ----

  [HttpPost("export")]
  [RequirePermission("project.env:export")]
  public async Task<IActionResult> Export([FromBody] OrderDto dto)
  {
    var list = await Envs.Where(e => dto.Ids.Count == 0 || dto.Ids.Contains(e.Id)).OrderBy(e => e.Pos).ToListAsync();
    return Ok(new { environments = list.Select(e => new EnvDto { Name = e.Name, Description = e.Description, Config = EnvironmentService.Parse(e.ConfigJson) }) });
  }

  /// <summary>导入：Cover=true 时同名环境覆盖，否则同名跳过。引用的公共脚本若在本项目不存在则去掉引用。</summary>
  [HttpPost("import")]
  [RequirePermission("project.env:import")]
  public async Task<IActionResult> Import([FromBody] ImportDto dto)
  {
    if (dto.Environments.Count > 200) return Invalid("environment.tooMany", "At most 200 environments can be imported at a time.");
    var scriptIds = (await Db.CommonScripts.Select(s => s.Id).ToListAsync()).ToHashSet();
    int created = 0, updated = 0, skipped = 0;
    var pos = await Envs.MaxAsync(e => (int?)e.Pos) ?? 0;
    foreach (var d in dto.Environments)
    {
      var name = d.Name?.Trim() ?? "";
      d.Config ??= new EnvConfig();
      foreach (var p in d.Config.PreProcessors.Concat(d.Config.PostProcessors).Where(p => p.Source == "COMMON" && (p.CommonScriptId == null || !scriptIds.Contains(p.CommonScriptId.Value))))
      { p.Source = "INLINE"; p.CommonScriptId = null; p.Script ??= ""; }
      if (name.Length is 0 or > 255 || ValidateConfig(d.Config, false) != null) { skipped++; continue; }
      var existing = await Envs.FirstOrDefaultAsync(e => e.Name == name);
      if (existing != null)
      {
        if (!dto.Cover) { skipped++; continue; }
        existing.Description = d.Description; existing.ConfigJson = EnvironmentService.Serialize(d.Config); existing.UpdatedBy = CurrentUser; existing.UpdatedAt = DateTime.UtcNow;
        updated++;
      }
      else
      {
        Db.ProjectEnvironments.Add(new ProjectEnvironment { Name = name, Description = d.Description, ConfigJson = EnvironmentService.Serialize(d.Config), Pos = ++pos, CreatedBy = CurrentUser, UpdatedBy = CurrentUser });
        created++;
      }
      await Db.SaveChangesAsync();
    }
    return Ok(new { created, updated, skipped });
  }
}
