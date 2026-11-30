/// <summary>
/// 权限点清单（design.md §6.3，与 MeterSphere 3.x permission.json 的资源一一对应）。
/// 权限点是代码里的常量，格式 "资源:操作"；前后端共用这一份（GET /api/v1/permissions/catalog），
/// "用户组"页据此画出"功能 / 操作对象 / 权限"的勾选矩阵。
/// 资源前缀决定作用域：system.* / personal.* → 系统；org.* → 组织；其余 → 项目。
/// </summary>
public static class Permissions
{
  public const string Read = "read", Add = "add", Update = "update", Delete = "delete", Execute = "execute",
    Import = "import", Export = "export", Share = "share", Comment = "comment", Review = "review", Associate = "associate",
    Recover = "recover", Invite = "invite", AddMember = "add_member", UpdateMember = "update_member", RemoveMember = "remove_member",
    Stop = "stop", ScheduleUpdate = "schedule_update", Enable = "enable", Download = "download";

  /// <param name="Scope">System / Organization / Project</param>
  /// <param name="Feature">功能分组，前端显示 permission.feature.&lt;Feature&gt;</param>
  /// <param name="Resource">操作对象，前端显示 permission.resource.&lt;Resource&gt;</param>
  /// <param name="Module">所属的项目功能模块（case/plan/bug/api），没有则为空</param>
  public record Def(string Scope, string Feature, string Resource, string[] Actions, string? Module = null);

  private static string[] A(params string[] actions) => actions;
  private static readonly string[] Crud = { Read, Add, Update, Delete };
  private static readonly string[] Task = { Read, Stop, Delete, ScheduleUpdate };
  private static readonly string[] OrgProject = { Read, Add, Update, Delete, Recover, AddMember, UpdateMember, RemoveMember };

  public static readonly Def[] Catalog =
  {
    // ---- 系统 ----
    new(Scopes.System, "system", "system.user", A(Read, Add, Update, Delete, Import, Invite)),
    new(Scopes.System, "system", "system.group", Crud),
    new(Scopes.System, "system", "system.org", OrgProject),
    new(Scopes.System, "system", "system.parameter", A(Read, Update)),
    new(Scopes.System, "system", "system.pool", Crud),
    new(Scopes.System, "system", "system.plugin", Crud),
    new(Scopes.System, "system", "system.log", A(Read)),
    new(Scopes.System, "system", "system.task", Task),
    new(Scopes.System, "personal", "personal.apikey", Crud),

    // ---- 组织 ----
    new(Scopes.Organization, "organization", "org.member", A(Read, Add, Invite, Update, Delete)),
    new(Scopes.Organization, "organization", "org.group", Crud),
    new(Scopes.Organization, "organization", "org.project", OrgProject),
    new(Scopes.Organization, "organization", "org.template", A(Read, Add, Update, Delete, Enable)),
    new(Scopes.Organization, "organization", "org.integration", Crud),
    new(Scopes.Organization, "organization", "org.log", A(Read)),
    new(Scopes.Organization, "organization", "org.task", Task),

    // ---- 项目管理 ----
    new(Scopes.Project, "projectSettings", "project.info", A(Read, Update)),
    new(Scopes.Project, "projectSettings", "project.member", A(Read, Add, Invite, Update, Delete)),
    new(Scopes.Project, "projectSettings", "project.group", Crud),
    new(Scopes.Project, "projectSettings", "project.application", A(Read, Update)),
    new(Scopes.Project, "projectSettings", "project.env", A(Read, Add, Update, Delete, Import, Export)),
    new(Scopes.Project, "projectSettings", "project.template", Crud),
    new(Scopes.Project, "projectSettings", "project.message", Crud),
    new(Scopes.Project, "projectSettings", "project.file", A(Read, Add, Update, Download, Delete)),
    new(Scopes.Project, "projectSettings", "project.script", Crud),
    new(Scopes.Project, "projectSettings", "project.log", A(Read)),
    new(Scopes.Project, "projectSettings", "project.task", Task),

    // ---- 业务模块 ----
    new(Scopes.Project, "case", "case", A(Read, Add, Update, Delete, Comment, Import, Export), ProjectModules.Case),
    new(Scopes.Project, "case", "case.review", A(Read, Add, Update, Delete, Review, Associate), ProjectModules.Case),
    new(Scopes.Project, "plan", "plan", A(Read, Add, Update, Delete, Associate, Execute), ProjectModules.Plan),
    new(Scopes.Project, "plan", "plan.report", A(Read, Update, Share, Delete, Export), ProjectModules.Plan),
    new(Scopes.Project, "api", "api.debug", A(Read, Add, Update, Delete, Execute), ProjectModules.Api),
    new(Scopes.Project, "api", "api.definition", A(Read, Add, Update, Delete, Import, Export, Execute, Share), ProjectModules.Api),
    new(Scopes.Project, "api", "api.case", A(Read, Add, Update, Delete, Execute), ProjectModules.Api),
    new(Scopes.Project, "api", "api.mock", Crud, ProjectModules.Api),
    new(Scopes.Project, "api", "api.scenario", A(Read, Add, Update, Delete, Execute, Import, Export), ProjectModules.Api),
    new(Scopes.Project, "api", "api.report", A(Read, Update, Delete, Share, Export), ProjectModules.Api),
    new(Scopes.Project, "bug", "bug", A(Read, Add, Update, Delete, Export, Comment), ProjectModules.Bug),
  };

  public static string Of(string resource, string action) => $"{resource}:{action}";

  private static readonly Dictionary<string, HashSet<string>> ByScope = Scopes.All.ToDictionary(
    scope => scope,
    scope => Catalog.Where(d => d.Scope == scope).SelectMany(d => d.Actions.Select(a => Of(d.Resource, a))).ToHashSet());

  /// <summary>某个作用域的全部权限点（管理员组拥有的集合）。</summary>
  public static IReadOnlySet<string> All(string scope) => ByScope[scope];

  public static bool IsValid(string scope, string permission) => ByScope.TryGetValue(scope, out var set) && set.Contains(permission);

  /// <summary>
  /// 勾选了某资源的任一操作即隐含该资源的"查询"（与基线 READ+ADD 的语义一致）。
  /// 资源没有 read 操作时不补。
  /// </summary>
  public static List<string> WithImpliedRead(string scope, IEnumerable<string> permissions)
  {
    var set = permissions.ToHashSet();
    foreach (var p in set.ToList())
    {
      var resource = p.Split(':')[0];
      var read = Of(resource, Read);
      if (IsValid(scope, read)) set.Add(read);
    }
    return set.OrderBy(x => x).ToList();
  }

  /// <summary>内置非管理员组的默认权限（安装时写入，之后可在界面上调整）。</summary>
  public static IEnumerable<string> BuiltinDefaults(string code) => code switch
  {
    // 项目成员：业务数据与环境、文件的全部操作；项目设置的其余部分只读
    BuiltinGroups.ProjectMember => Catalog.Where(d => d.Scope == Scopes.Project).SelectMany(d =>
      d.Feature != "projectSettings" || d.Resource is "project.env" or "project.file" or "project.script"
        ? d.Actions.Select(a => Of(d.Resource, a))
        : d.Actions.Contains(Read) ? new[] { Of(d.Resource, Read) } : Array.Empty<string>()),
    // 只读成员：只有各项的查询
    BuiltinGroups.ProjectViewer => Catalog.Where(d => d.Scope == Scopes.Project && d.Actions.Contains(Read)).Select(d => Of(d.Resource, Read)),
    BuiltinGroups.OrganizationMember => new[] { Of("org.member", Read), Of("org.group", Read), Of("org.project", Read), Of("org.template", Read) },
    BuiltinGroups.SystemMember => Crud.Select(a => Of("personal.apikey", a)),
    _ => Enumerable.Empty<string>(),
  };

  /// <summary>
  /// 系统级"组织与项目"权限向下覆盖的范围：有这些权限的人可以在系统设置里管理任意组织的项目与成员，
  /// 不必先加入它们（与基线"系统 › 组织与项目"页的能力一致）。不包含任何业务数据权限。
  /// </summary>
  public static readonly Dictionary<string, (string[] Organization, string[] Project)> SystemOrganizationGrants = new()
  {
    [Of("system.org", Read)] = (new[] { Of("org.project", Read), Of("org.member", Read), Of("org.group", Read) },
                             new[] { Of("project.info", Read), Of("project.member", Read), Of("project.group", Read) }),
    [Of("system.org", Add)] = (new[] { Of("org.project", Add) }, Array.Empty<string>()),
    [Of("system.org", Update)] = (new[] { Of("org.project", Update) }, new[] { Of("project.info", Update) }),
    [Of("system.org", Delete)] = (new[] { Of("org.project", Delete) }, Array.Empty<string>()),
    [Of("system.org", Recover)] = (new[] { Of("org.project", Recover) }, Array.Empty<string>()),
    [Of("system.org", AddMember)] = (new[] { Of("org.member", Add), Of("org.project", AddMember) }, new[] { Of("project.member", Add) }),
    [Of("system.org", UpdateMember)] = (new[] { Of("org.member", Update), Of("org.project", UpdateMember) }, new[] { Of("project.member", Update) }),
    [Of("system.org", RemoveMember)] = (new[] { Of("org.member", Delete), Of("org.project", RemoveMember) }, new[] { Of("project.member", Delete) }),
  };
}
