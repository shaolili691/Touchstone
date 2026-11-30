using System.Globalization;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 模板、自定义字段与缺陷状态流的公共逻辑（design.md §8.2 / §8.4）。
/// 组织第一次用到时自动补齐：每个场景一个内置默认模板，缺陷的内置状态与默认状态流。
/// </summary>
public static class QaTemplateService
{
  public record Option(string Value, string Text);
  public record FieldView(int Id, string Name, string Type, List<Option> Options, bool Required, string? DefaultValue, int Pos, string? Remark);
  public record TemplateView(int Id, string Name, string? Description, bool IsDefault, bool Internal, List<FieldView> Fields);

  private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

  public static List<Option> OptionsOf(string? json)
  {
    if (string.IsNullOrWhiteSpace(json)) return new();
    try { return JsonSerializer.Deserialize<List<Option>>(json, Json) ?? new(); } catch (JsonException) { return new(); }
  }

  public static async Task<int> OrganizationOfProjectAsync(AppDbContext db, int projectId) =>
    await db.Projects.Where(p => p.Id == projectId).Select(p => p.OrganizationId).FirstAsync();

  // ---------------- 归属：组织模板 / 项目模板 ----------------

  /// <summary>模板数据的归属：ProjectId 为空是组织级，否则是该项目自己的（组织为该场景启用了项目模板）。</summary>
  public record Owner(int OrgId, int? ProjectId);

  public static IQueryable<CustomField> Owned(this IQueryable<CustomField> q, Owner o) => q.Where(x => x.OrganizationId == o.OrgId && x.ProjectId == o.ProjectId);
  public static IQueryable<QaTemplate> Owned(this IQueryable<QaTemplate> q, Owner o) => q.Where(x => x.OrganizationId == o.OrgId && x.ProjectId == o.ProjectId);
  public static IQueryable<BugStatusDef> Owned(this IQueryable<BugStatusDef> q, Owner o) => q.Where(x => x.OrganizationId == o.OrgId && x.ProjectId == o.ProjectId);
  public static IQueryable<BugStatusFlow> Owned(this IQueryable<BugStatusFlow> q, Owner o) => q.Where(x => x.OrganizationId == o.OrgId && x.ProjectId == o.ProjectId);

  public static async Task<bool> ProjectTemplatesEnabledAsync(AppDbContext db, int orgId, string scene) =>
    await db.OrgTemplateSettings.AnyAsync(s => s.OrganizationId == orgId && s.Scene == scene && s.ProjectEnabled);

  /// <summary>项目在某个场景用谁的模板：组织启用了项目模板就用项目自己的（第一次用到时从组织复制）。</summary>
  public static async Task<Owner> OwnerForProjectAsync(AppDbContext db, int projectId, string scene)
  {
    var orgId = await OrganizationOfProjectAsync(db, projectId);
    if (!await ProjectTemplatesEnabledAsync(db, orgId, scene)) return new Owner(orgId, null);
    await EnsureProjectCopyAsync(db, orgId, projectId, scene);
    return new Owner(orgId, projectId);
  }

  /// <summary>
  /// 把组织的字段、模板（缺陷场景还有状态与状态流）复制给项目，并把该项目已有数据里的字段值 / 模板引用改指向副本。
  /// 已复制过的不再复制。
  /// </summary>
  public static async Task EnsureProjectCopyAsync(AppDbContext db, int orgId, int projectId, string scene)
  {
    await EnsureOrgDefaultsAsync(db, orgId);
    var owner = new Owner(orgId, projectId);
    if (await db.QaTemplates.Owned(owner).AnyAsync(t => t.Scene == scene)) return;
    var org = new Owner(orgId, null);
    var fields = await db.CustomFields.Owned(org).Where(f => f.Scene == scene).AsNoTracking().ToListAsync();
    var fieldMap = new Dictionary<int, CustomField>();
    foreach (var f in fields)
    {
      var c = new CustomField { OrganizationId = orgId, ProjectId = projectId, SourceId = f.Id, Scene = scene, Name = f.Name, Type = f.Type, OptionsJson = f.OptionsJson, Remark = f.Remark, CreatedBy = f.CreatedBy };
      db.CustomFields.Add(c); fieldMap[f.Id] = c;
    }
    var templates = await db.QaTemplates.Owned(org).Where(t => t.Scene == scene).AsNoTracking().ToListAsync();
    var tplMap = new Dictionary<int, QaTemplate>();
    foreach (var t in templates)
    {
      var c = new QaTemplate { OrganizationId = orgId, ProjectId = projectId, SourceId = t.Id, Scene = scene, Name = t.Name, Description = t.Description, IsDefault = t.IsDefault, Internal = t.Internal, CreatedBy = t.CreatedBy };
      db.QaTemplates.Add(c); tplMap[t.Id] = c;
    }
    if (scene == TemplateScenes.Bug && !await db.BugStatusDefs.Owned(owner).AnyAsync())
    {
      foreach (var st in await db.BugStatusDefs.Owned(org).AsNoTracking().ToListAsync())
        db.BugStatusDefs.Add(new BugStatusDef { OrganizationId = orgId, ProjectId = projectId, Code = st.Code, Name = st.Name, Pos = st.Pos, Internal = st.Internal, IsEnd = st.IsEnd });
      foreach (var fl in await db.BugStatusFlows.Owned(org).AsNoTracking().ToListAsync())
        db.BugStatusFlows.Add(new BugStatusFlow { OrganizationId = orgId, ProjectId = projectId, FromCode = fl.FromCode, ToCode = fl.ToCode });
    }
    await db.SaveChangesAsync();
    var tplIds = templates.Select(t => t.Id).ToList();
    foreach (var tf in await db.QaTemplateFields.Where(x => tplIds.Contains(x.TemplateId)).AsNoTracking().ToListAsync())
      if (tplMap.TryGetValue(tf.TemplateId, out var nt) && fieldMap.TryGetValue(tf.FieldId, out var nf))
        db.QaTemplateFields.Add(new QaTemplateField { TemplateId = nt.Id, FieldId = nf.Id, Required = tf.Required, DefaultValue = tf.DefaultValue, Pos = tf.Pos });
    await db.SaveChangesAsync();
    await RemapAsync(db, projectId, scene, fieldMap.ToDictionary(kv => kv.Key, kv => (int?)kv.Value.Id), tplMap.ToDictionary(kv => kv.Key, kv => (int?)kv.Value.Id));
  }

  /// <summary>启用项目模板：确保有副本，并把该项目数据里仍指向组织字段 / 模板的引用改指向副本（重新启用时也需要）。</summary>
  public static async Task ApplyProjectAsync(AppDbContext db, int orgId, int projectId, string scene)
  {
    await EnsureProjectCopyAsync(db, orgId, projectId, scene);
    var owner = new Owner(orgId, projectId);
    var fieldMap = await db.CustomFields.Owned(owner).Where(f => f.Scene == scene && f.SourceId != null).ToDictionaryAsync(f => f.SourceId!.Value, f => (int?)f.Id);
    var tplMap = await db.QaTemplates.Owned(owner).Where(t => t.Scene == scene && t.SourceId != null).ToDictionaryAsync(t => t.SourceId!.Value, t => (int?)t.Id);
    await RemapAsync(db, projectId, scene, fieldMap, tplMap);
  }

  /// <summary>停用项目模板：该项目数据里的字段值 / 模板引用改回组织的（副本的来源）；没有来源的字段值保留但不再显示。</summary>
  public static async Task RevertProjectAsync(AppDbContext db, int orgId, int projectId, string scene)
  {
    var owner = new Owner(orgId, projectId);
    var fieldMap = await db.CustomFields.Owned(owner).Where(f => f.Scene == scene && f.SourceId != null).ToDictionaryAsync(f => f.Id, f => f.SourceId);
    var tplMap = await db.QaTemplates.Owned(owner).Where(t => t.Scene == scene).ToDictionaryAsync(t => t.Id, t => t.SourceId);
    await RemapAsync(db, projectId, scene, fieldMap, tplMap);
  }

  private static async Task RemapAsync(AppDbContext db, int projectId, string scene, Dictionary<int, int?> fields, Dictionary<int, int?> templates)
  {
    var type = scene == TemplateScenes.Bug ? "bug" : "case";
    foreach (var (from, to) in fields)
      if (to != null) await db.QaFieldValues.IgnoreQueryFilters().Where(v => v.ProjectId == projectId && v.ResourceType == type && v.FieldId == from).ExecuteUpdateAsync(x => x.SetProperty(v => v.FieldId, to.Value));
    foreach (var (from, to) in templates)
    {
      if (scene == TemplateScenes.Bug) await db.Bugs.IgnoreQueryFilters().Where(b => b.ProjectId == projectId && b.TemplateId == from).ExecuteUpdateAsync(x => x.SetProperty(b => b.TemplateId, to));
      else await db.FunctionalCases.IgnoreQueryFilters().Where(c => c.ProjectId == projectId && c.TemplateId == from).ExecuteUpdateAsync(x => x.SetProperty(c => c.TemplateId, to));
    }
  }

  public static Task EnsureOrgDefaultsAsync(AppDbContext db, int orgId) => EnsureDefaultsAsync(db, new Owner(orgId, null));

  public static async Task EnsureDefaultsAsync(AppDbContext db, Owner owner)
  {
    if (owner.ProjectId != null) return; // 项目副本由 EnsureProjectCopyAsync 建立
    var orgId = owner.OrgId;
    var changed = false;
    foreach (var scene in TemplateScenes.All)
    {
      // 每个场景都有内置模板；且始终有一个默认模板（没有时由内置模板担任）
      var templates = await db.QaTemplates.Owned(owner).Where(t => t.Scene == scene).ToListAsync();
      var internalTpl = templates.FirstOrDefault(t => t.Internal);
      if (internalTpl == null)
      {
        internalTpl = new QaTemplate { OrganizationId = orgId, Scene = scene, Name = "Default", Internal = true, CreatedBy = "system" };
        db.QaTemplates.Add(internalTpl);
        changed = true;
      }
      if (!templates.Any(t => t.IsDefault) && !internalTpl.IsDefault) { internalTpl.IsDefault = true; changed = true; }
    }
    if (!await db.BugStatusDefs.Owned(owner).AnyAsync())
    {
      var pos = 0;
      foreach (var code in QaCodes.BugStatuses)
        db.BugStatusDefs.Add(new BugStatusDef { OrganizationId = orgId, Code = code, Pos = ++pos, Internal = true, IsEnd = code is QaCodes.BugClosed or QaCodes.BugRejected });
      foreach (var (from, tos) in QaCodes.BugFlow)
        foreach (var to in tos) db.BugStatusFlows.Add(new BugStatusFlow { OrganizationId = orgId, FromCode = from, ToCode = to });
      changed = true;
    }
    if (changed) await db.SaveChangesAsync();
  }

  // ---------------- 模板 ----------------

  public static Task<List<TemplateView>> TemplatesAsync(AppDbContext db, int orgId, string scene) => TemplatesAsync(db, new Owner(orgId, null), scene);

  public static async Task<List<TemplateView>> TemplatesAsync(AppDbContext db, Owner owner, string scene)
  {
    await EnsureDefaultsAsync(db, owner);
    var templates = await db.QaTemplates.Owned(owner).Where(t => t.Scene == scene).OrderByDescending(t => t.IsDefault).ThenBy(t => t.Id).ToListAsync();
    var ids = templates.Select(t => t.Id).ToList();
    var rows = await (from tf in db.QaTemplateFields.Where(x => ids.Contains(x.TemplateId))
                      join f in db.CustomFields on tf.FieldId equals f.Id
                      select new { tf, f }).ToListAsync();
    return templates.Select(t => new TemplateView(t.Id, t.Name, t.Description, t.IsDefault, t.Internal,
      rows.Where(r => r.tf.TemplateId == t.Id).OrderBy(r => r.tf.Pos)
        .Select(r => new FieldView(r.f.Id, r.f.Name, r.f.Type, OptionsOf(r.f.OptionsJson), r.tf.Required, r.tf.DefaultValue, r.tf.Pos, r.f.Remark)).ToList())).ToList();
  }

  /// <summary>指定模板（不属于该组织 / 场景时退回默认模板）。</summary>
  public static Task<TemplateView> ResolveAsync(AppDbContext db, int orgId, string scene, int? templateId) => ResolveAsync(db, new Owner(orgId, null), scene, templateId);

  public static async Task<TemplateView> ResolveAsync(AppDbContext db, Owner owner, string scene, int? templateId)
  {
    var all = await TemplatesAsync(db, owner, scene);
    return all.FirstOrDefault(t => t.Id == templateId) ?? all.First(t => t.IsDefault);
  }

  // ---------------- 字段值 ----------------

  /// <summary>
  /// 校验并规范化前端提交的字段值（键为字段 ID）。返回 ID → JSON；失败返回错误码与字段名。
  /// isCreate 时未提交的字段取模板默认值。
  /// </summary>
  public static (Dictionary<int, string?> values, string? error, string? fieldName) Validate(
    TemplateView template, Dictionary<string, JsonElement>? input, HashSet<int> members, bool isCreate)
  {
    var result = new Dictionary<int, string?>();
    foreach (var f in template.Fields)
    {
      JsonElement? v = input != null && input.TryGetValue(f.Id.ToString(), out var e) ? e : null;
      if (v == null && isCreate && !string.IsNullOrEmpty(f.DefaultValue))
        try { v = JsonDocument.Parse(f.DefaultValue).RootElement.Clone(); } catch (JsonException) { }
      var (json, err) = Normalize(f, v, members);
      if (err != null) return (result, err, f.Name);
      if (json == null && f.Required) return (result, "field.required", f.Name);
      result[f.Id] = json;
    }
    return (result, null, null);
  }

  private static bool Empty(JsonElement? v) => v == null || v.Value.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined
    || (v.Value.ValueKind == JsonValueKind.String && string.IsNullOrWhiteSpace(v.Value.GetString()))
    || (v.Value.ValueKind == JsonValueKind.Array && v.Value.GetArrayLength() == 0);

  private static (string? json, string? error) Normalize(FieldView f, JsonElement? v, HashSet<int> members)
  {
    if (Empty(v)) return (null, null);
    var e = v!.Value;
    var options = f.Options.Select(o => o.Value).ToHashSet();
    switch (f.Type)
    {
      case FieldTypes.Input:
      case FieldTypes.Textarea:
        if (e.ValueKind != JsonValueKind.String) return (null, "field.invalid");
        var s = e.GetString()!.Trim();
        return s.Length > (f.Type == FieldTypes.Input ? 1000 : 5000) ? (null, "field.tooLong") : (JsonSerializer.Serialize(s), null);
      case FieldTypes.Select:
      case FieldTypes.Radio:
        return e.ValueKind == JsonValueKind.String && options.Contains(e.GetString()!) ? (JsonSerializer.Serialize(e.GetString()), null) : (null, "field.invalidOption");
      case FieldTypes.MultipleSelect:
      case FieldTypes.Checkbox:
      {
        if (e.ValueKind != JsonValueKind.Array) return (null, "field.invalid");
        var list = e.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!).Distinct().ToList();
        return list.All(options.Contains) ? (JsonSerializer.Serialize(list), null) : (null, "field.invalidOption");
      }
      case FieldTypes.MultipleInput:
      {
        if (e.ValueKind != JsonValueKind.Array) return (null, "field.invalid");
        var list = e.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!.Trim()).Where(x => x.Length > 0).Distinct().Take(50).ToList();
        return (JsonSerializer.Serialize(list), null);
      }
      case FieldTypes.Member:
        return e.ValueKind == JsonValueKind.Number && e.TryGetInt32(out var uid) && members.Contains(uid) ? (uid.ToString(), null) : (null, "field.invalidMember");
      case FieldTypes.MultipleMember:
      {
        if (e.ValueKind != JsonValueKind.Array) return (null, "field.invalid");
        var ids = e.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.Number).Select(x => x.GetInt32()).Distinct().ToList();
        return ids.All(members.Contains) ? (JsonSerializer.Serialize(ids), null) : (null, "field.invalidMember");
      }
      case FieldTypes.Int:
        return e.ValueKind == JsonValueKind.Number && e.TryGetInt64(out var l) ? (l.ToString(CultureInfo.InvariantCulture), null) : (null, "field.invalidNumber");
      case FieldTypes.Float:
        return e.ValueKind == JsonValueKind.Number ? (e.GetDouble().ToString(CultureInfo.InvariantCulture), null) : (null, "field.invalidNumber");
      case FieldTypes.Date:
      case FieldTypes.DateTime:
        return e.ValueKind == JsonValueKind.String && DateTime.TryParse(e.GetString(), CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out _)
          ? (JsonSerializer.Serialize(e.GetString()), null) : (null, "field.invalidDate");
      default:
        return (null, "field.invalid");
    }
  }

  /// <summary>
  /// 导入（Excel / XMind）时的文本值 → 字段值：选项按值或显示名匹配，成员按用户名或姓名匹配，多值用 | 或 , 分隔。
  /// 无法识别的值忽略（返回 null）。
  /// </summary>
  public static JsonElement? FromText(FieldView f, string? text, Dictionary<string, int> memberByName)
  {
    if (string.IsNullOrWhiteSpace(text)) return null;
    var t = text.Trim();
    string[] Parts() => t.Split(new[] { '|', '｜', ',', '，', ';', '；' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
    string? Opt(string x) => f.Options.FirstOrDefault(o => o.Value == x || string.Equals(o.Text, x, StringComparison.OrdinalIgnoreCase))?.Value;
    object? value = f.Type switch
    {
      FieldTypes.Input or FieldTypes.Textarea => t,
      FieldTypes.Select or FieldTypes.Radio => Opt(t),
      FieldTypes.MultipleSelect or FieldTypes.Checkbox => Parts().Select(Opt).Where(x => x != null).ToList(),
      FieldTypes.MultipleInput => Parts().ToList(),
      FieldTypes.Member => memberByName.TryGetValue(t.ToLowerInvariant(), out var id) ? id : null,
      FieldTypes.MultipleMember => Parts().Select(p => memberByName.TryGetValue(p.ToLowerInvariant(), out var id) ? (int?)id : null).Where(x => x != null).ToList(),
      FieldTypes.Int => long.TryParse(t, out var l) ? l : null,
      FieldTypes.Float => double.TryParse(t, NumberStyles.Float, CultureInfo.InvariantCulture, out var d) ? d : null,
      FieldTypes.Date or FieldTypes.DateTime => DateTime.TryParse(t, CultureInfo.InvariantCulture, DateTimeStyles.AssumeLocal, out var dt) ? dt.ToString("o") : null,
      _ => null,
    };
    return value == null ? null : JsonSerializer.SerializeToElement(value);
  }

  /// <summary>字段值 → 导出文本（与 FromText 互逆）。</summary>
  public static string ToText(FieldView f, string? json, Dictionary<int, string> memberNames)
  {
    if (string.IsNullOrEmpty(json)) return string.Empty;
    try
    {
      var e = JsonDocument.Parse(json).RootElement;
      string OptText(string v) => f.Options.FirstOrDefault(o => o.Value == v)?.Text ?? v;
      return f.Type switch
      {
        FieldTypes.Select or FieldTypes.Radio => OptText(e.GetString() ?? ""),
        FieldTypes.MultipleSelect or FieldTypes.Checkbox => string.Join("|", e.EnumerateArray().Select(x => OptText(x.GetString() ?? ""))),
        FieldTypes.MultipleInput => string.Join("|", e.EnumerateArray().Select(x => x.GetString())),
        FieldTypes.Member => memberNames.GetValueOrDefault(e.GetInt32(), e.GetInt32().ToString()),
        FieldTypes.MultipleMember => string.Join("|", e.EnumerateArray().Select(x => memberNames.GetValueOrDefault(x.GetInt32(), x.GetInt32().ToString()))),
        _ => e.ValueKind == JsonValueKind.String ? e.GetString() ?? "" : e.ToString(),
      };
    }
    catch { return string.Empty; }
  }

  public static async Task SaveValuesAsync(AppDbContext db, string type, int id, Dictionary<int, string?> values)
  {
    var current = await db.QaFieldValues.Where(v => v.ResourceType == type && v.ResourceId == id).ToListAsync();
    db.QaFieldValues.RemoveRange(current.Where(c => !values.ContainsKey(c.FieldId) || values[c.FieldId] == null));
    foreach (var (fieldId, json) in values.Where(v => v.Value != null))
    {
      var row = current.FirstOrDefault(c => c.FieldId == fieldId);
      if (row != null) row.Value = json;
      else db.QaFieldValues.Add(new QaFieldValue { ResourceType = type, ResourceId = id, FieldId = fieldId, Value = json });
    }
  }

  /// <summary>资源 ID → (字段 ID → JSON)。</summary>
  public static async Task<Dictionary<int, Dictionary<int, string?>>> LoadValuesAsync(AppDbContext db, string type, IEnumerable<int> ids)
  {
    var list = ids.Distinct().ToList();
    return (await db.QaFieldValues.Where(v => v.ResourceType == type && list.Contains(v.ResourceId)).ToListAsync())
      .GroupBy(v => v.ResourceId).ToDictionary(g => g.Key, g => g.ToDictionary(v => v.FieldId, v => v.Value));
  }

  /// <summary>JSON 文本 → 前端可直接用的值（字符串、数字或数组）。</summary>
  public static object? ParseJson(string? json)
  {
    if (string.IsNullOrEmpty(json)) return null;
    try { return JsonSerializer.Deserialize<JsonElement>(json); } catch (JsonException) { return json; }
  }

  // ---------------- 缺陷状态流 ----------------

  public static Task<List<BugStatusDef>> BugStatusesAsync(AppDbContext db, int orgId) => BugStatusesAsync(db, new Owner(orgId, null));

  public static async Task<List<BugStatusDef>> BugStatusesAsync(AppDbContext db, Owner owner)
  {
    await EnsureDefaultsAsync(db, owner);
    return await db.BugStatusDefs.Owned(owner).OrderBy(s => s.Pos).ThenBy(s => s.Id).ToListAsync();
  }

  public static Task<Dictionary<string, string[]>> BugFlowAsync(AppDbContext db, int orgId) => BugFlowAsync(db, new Owner(orgId, null));

  public static async Task<Dictionary<string, string[]>> BugFlowAsync(AppDbContext db, Owner owner)
  {
    await EnsureDefaultsAsync(db, owner);
    return (await db.BugStatusFlows.Owned(owner).ToListAsync())
      .GroupBy(f => f.FromCode).ToDictionary(g => g.Key, g => g.Select(f => f.ToCode).ToArray());
  }

  /// <summary>项目里用的缺陷状态 / 状态流（按缺陷场景的归属）。</summary>
  public static async Task<List<BugStatusDef>> ProjectBugStatusesAsync(AppDbContext db, int projectId) =>
    await BugStatusesAsync(db, await OwnerForProjectAsync(db, projectId, TemplateScenes.Bug));
  public static async Task<Dictionary<string, string[]>> ProjectBugFlowAsync(AppDbContext db, int projectId) =>
    await BugFlowAsync(db, await OwnerForProjectAsync(db, projectId, TemplateScenes.Bug));
}
