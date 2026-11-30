using System.IO.Compression;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.EntityFrameworkCore;

/// <summary>文件管理的模块树（ModuleNode Kind=file）。删除模块时其中的文件一并删除（与基线一致）。</summary>
[Route("api/v1/projects/{projectId:int}/file-modules")]
[ProjectScope(null, "project.file")]
public class FileModulesController : ModuleTreeController
{
  private readonly AttachmentStore _store;
  public FileModulesController(AppDbContext db, AttachmentStore store) : base(db) { _store = store; }
  protected override string Kind => ModuleKinds.File;

  protected override async Task<(Dictionary<int, int>, int, int)> CountsAsync()
  {
    var local = Db.ProjectFiles.Where(f => f.RepositoryId == null);
    var byModule = await local.Where(f => f.ModuleId != null).GroupBy(f => f.ModuleId!.Value).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
    return (byModule, await local.CountAsync(), await local.CountAsync(f => f.ModuleId == null));
  }

  protected override async Task OnModulesDeletedAsync(List<int> moduleIds)
  {
    var ids = await Db.ProjectFiles.Where(f => f.ModuleId != null && moduleIds.Contains(f.ModuleId.Value)).Select(f => f.Id).ToListAsync();
    await ProjectFilesController.DeleteFilesAsync(Db, _store, ids);
  }
}

/// <summary>
/// 项目管理 › 文件管理（基线 /project-management/fileManagement，权限 project.file）。
/// 左侧"模块 / 存储库"两个页签；右侧文件列表（卡片或表格）、上传、详情（预览、改名、描述、标签、更换文件、版本历史）、批量下载 / 移动 / 删除。
/// 文件存放在 FileStorage:Root（与附件同一位置），单个文件不超过 500 MB。
/// </summary>
[Route("api/v1/projects/{projectId:int}/files")]
[ProjectScope(null, "project.file")]
public class ProjectFilesController : QaControllerBase
{
  /// <summary>请求体硬上限；单个文件的实际上限是系统参数"文件大小限制"。</summary>
  public const long MaxFileSize = SystemSettingKeys.MaxFileSizeMb * 1024L * 1024L;
  private readonly AttachmentStore _store;
  private readonly GitFileClient _git;
  public ProjectFilesController(AppDbContext db, AttachmentStore store, GitFileClient git) : base(db) { _store = store; _git = git; }

  public class FileQuery : PageQuery
  {
    public int? ModuleId { get; set; }
    public bool Unplanned { get; set; }
    /// <summary>存储库文件（ID）；空 = 本地文件</summary>
    public int? RepositoryId { get; set; }
    /// <summary>文件格式（扩展名），多值逗号分隔</summary>
    public string? Types { get; set; }
    public bool? Enabled { get; set; }
    /// <summary>name / size / updatedAt / createdAt</summary>
    public string? Sort { get; set; }
    public string? Order { get; set; }
  }
  public class UpdateDto { public string? Name { get; set; } public string? Description { get; set; } public List<string>? Tags { get; set; } public int? ModuleId { get; set; } public bool? MoveModule { get; set; } public bool? Enabled { get; set; } }
  public class MoveDto { public List<int> Ids { get; set; } = new(); public int? ModuleId { get; set; } }
  public class RepoFileDto { public int RepositoryId { get; set; } public string Branch { get; set; } = string.Empty; public string FilePath { get; set; } = string.Empty; public bool Enabled { get; set; } = true; }

  private static ObjectResult NotFoundFile() => Missing("file.notFound", "The file does not exist.");
  private static readonly FileExtensionContentTypeProvider Types = new();
  private static readonly HashSet<string> PreviewExt = new(StringComparer.OrdinalIgnoreCase) { "png", "jpg", "jpeg", "gif", "bmp", "webp", "svg" };

  private static string ExtOf(string fileName) { var e = Path.GetExtension(fileName).TrimStart('.').ToLowerInvariant(); return e.Length > 20 ? e[..20] : e; }
  private static string NameOf(string fileName) { var n = Path.GetFileNameWithoutExtension(fileName).Trim(); return n.Length == 0 ? "file" : n.Length > 255 ? n[..255] : n; }

  private async Task<Dictionary<int, string>> ModulePathsAsync()
  {
    var all = await Db.ModuleNodes.Where(m => m.Kind == ModuleKinds.File).Select(m => new { m.Id, m.Name, m.ParentId }).ToListAsync();
    var byId = all.ToDictionary(m => m.Id);
    return all.ToDictionary(m => m.Id, m =>
    {
      var parts = new List<string>(); var cur = m; var guard = 0;
      while (cur != null && guard++ < 50) { parts.Insert(0, cur.Name); cur = cur.ParentId != null && byId.TryGetValue(cur.ParentId.Value, out var p) ? p : null; }
      return "/" + string.Join("/", parts);
    });
  }

  private async Task<List<int>> SubtreeAsync(int rootId)
  {
    var all = await Db.ModuleNodes.Where(m => m.Kind == ModuleKinds.File).Select(m => new { m.Id, m.ParentId }).ToListAsync();
    var result = new List<int> { rootId };
    for (var i = 0; i < result.Count; i++) result.AddRange(all.Where(m => m.ParentId == result[i]).Select(m => m.Id));
    return result;
  }

  private async Task<List<object>> RowsAsync(List<ProjectFile> files)
  {
    var paths = await ModulePathsAsync();
    var names = await DisplayNamesAsync(files.SelectMany(f => new[] { f.CreatedBy, f.UpdatedBy }));
    var repos = await Db.FileRepositories.ToDictionaryAsync(r => r.Id, r => r.Name);
    return files.Select(f => (object)new
    {
      f.Id, f.Name, f.OriginalName, f.Ext, f.Size, f.Description, tags = TagsOf(f.TagsJson), f.Enabled, f.Version, f.ModuleId,
      modulePath = f.ModuleId != null ? paths.GetValueOrDefault(f.ModuleId.Value) : null,
      f.RepositoryId, repositoryName = f.RepositoryId != null ? repos.GetValueOrDefault(f.RepositoryId.Value) : null, f.Branch, f.RepositoryPath, f.CommitId,
      previewable = PreviewExt.Contains(f.Ext),
      createdBy = names(f.CreatedBy), f.CreatedAt, updatedBy = names(f.UpdatedBy), f.UpdatedAt,
    }).ToList();
  }

  private async Task<IQueryable<ProjectFile>> FilterAsync(FileQuery q)
  {
    var query = Db.ProjectFiles.AsQueryable();
    query = q.RepositoryId != null ? query.Where(f => f.RepositoryId == q.RepositoryId) : query.Where(f => f.RepositoryId == null);
    if (q.RepositoryId == null)
    {
      if (q.Unplanned) query = query.Where(f => f.ModuleId == null);
      else if (q.ModuleId != null) { var ids = await SubtreeAsync(q.ModuleId.Value); query = query.Where(f => f.ModuleId != null && ids.Contains(f.ModuleId.Value)); }
    }
    if (!string.IsNullOrWhiteSpace(q.Keyword)) { var kw = q.Keyword.Trim(); query = query.Where(f => f.Name.Contains(kw) || f.OriginalName.Contains(kw) || (f.TagsJson != null && f.TagsJson.Contains(kw))); }
    var types = (q.Types ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Select(t => t.ToLowerInvariant()).ToList();
    if (types.Count > 0) query = query.Where(f => types.Contains(f.Ext));
    if (q.Enabled != null) query = query.Where(f => f.Enabled == q.Enabled);
    return query;
  }

  [HttpGet]
  public async Task<IActionResult> List([FromQuery] FileQuery q)
  {
    var query = await FilterAsync(q);
    var total = await query.CountAsync();
    var asc = q.Order == "asc";
    query = q.Sort switch
    {
      "name" => asc ? query.OrderBy(f => f.Name) : query.OrderByDescending(f => f.Name),
      "size" => asc ? query.OrderBy(f => f.Size) : query.OrderByDescending(f => f.Size),
      "createdAt" => asc ? query.OrderBy(f => f.CreatedAt) : query.OrderByDescending(f => f.CreatedAt),
      _ => asc ? query.OrderBy(f => f.UpdatedAt) : query.OrderByDescending(f => f.UpdatedAt),
    };
    var (skip, take) = Paging(q);
    return Ok(new { total, items = await RowsAsync(await query.Skip(skip).Take(take).ToListAsync()) });
  }

  /// <summary>文件格式（扩展名）列表，供筛选。</summary>
  [HttpGet("types")]
  public async Task<IActionResult> FileTypes() => Ok(await Db.ProjectFiles.Select(f => f.Ext).Distinct().OrderBy(e => e).ToListAsync());

  [HttpGet("{id:int}")]
  public async Task<IActionResult> Get(int id)
  {
    var f = await Db.ProjectFiles.FirstOrDefaultAsync(x => x.Id == id);
    if (f == null) return NotFoundFile();
    var versions = await Db.ProjectFileVersions.Where(v => v.FileId == id).OrderByDescending(v => v.Version).ToListAsync();
    var names = await DisplayNamesAsync(versions.Select(v => v.CreatedBy));
    return Ok(new { file = (await RowsAsync(new List<ProjectFile> { f }))[0], versions = versions.Select(v => new { v.Id, v.Version, v.OriginalName, v.Size, v.CommitId, createdBy = names(v.CreatedBy), v.CreatedAt }) });
  }

  /// <summary>上传（可一次多个）：每个文件一条记录，初始版本 1。</summary>
  [HttpPost("upload")]
  [RequestSizeLimit(MaxFileSize * 4)]
  [RequestFormLimits(MultipartBodyLengthLimit = MaxFileSize * 4)]
  public async Task<IActionResult> Upload([FromForm] List<IFormFile> files, [FromForm] int? moduleId, [FromForm] bool enabled = true, CancellationToken ct = default)
  {
    if (files.Count == 0) return Invalid("file.required", "Choose at least one file.");
    if (files.Count > 100) return Invalid("file.tooMany", "At most 100 files can be uploaded at a time.");
    var limit = await SystemSettings.FileSizeLimitBytesAsync(Db, ct);
    if (files.Any(f => f.Length > limit)) return Invalid("file.tooLarge", $"A file must not exceed {limit / 1024 / 1024} MB.");
    if (moduleId != null && !await Db.ModuleNodes.AnyAsync(m => m.Id == moduleId && m.Kind == ModuleKinds.File)) return Invalid("module.notFound", "Module does not exist.");
    var created = new List<int>();
    foreach (var file in files)
    {
      var original = Path.GetFileName(file.FileName);
      await using var stream = file.OpenReadStream();
      var path = await _store.SaveAsync(Db.CurrentProjectId, stream, original, ct);
      var f = new ProjectFile
      {
        ModuleId = moduleId, Name = NameOf(original), OriginalName = original.Length > 255 ? original[..255] : original, Ext = ExtOf(original), Size = file.Length,
        StoragePath = path, ContentType = file.ContentType, Enabled = enabled, CreatedBy = CurrentUser, UpdatedBy = CurrentUser,
      };
      Db.ProjectFiles.Add(f);
      await Db.SaveChangesAsync(ct);
      Db.ProjectFileVersions.Add(new ProjectFileVersion { FileId = f.Id, Version = 1, OriginalName = f.OriginalName, Size = f.Size, StoragePath = path, CreatedBy = CurrentUser });
      created.Add(f.Id);
    }
    await Db.SaveChangesAsync(ct);
    return Ok(new { ids = created });
  }

  /// <summary>修改别名、描述、标签、所属模块、启用状态。</summary>
  [HttpPut("{id:int}")]
  public async Task<IActionResult> Update(int id, [FromBody] UpdateDto dto)
  {
    var f = await Db.ProjectFiles.FirstOrDefaultAsync(x => x.Id == id);
    if (f == null) return NotFoundFile();
    if (dto.Name != null)
    {
      var name = dto.Name.Trim();
      if (name.Length is 0 or > 255) return Invalid("file.nameRequired", "The file name is required (up to 255 characters).");
      f.Name = name;
    }
    if (dto.Description != null) f.Description = dto.Description.Length > 1000 ? dto.Description[..1000] : dto.Description;
    if (dto.Tags != null) f.TagsJson = TagsJson(dto.Tags);
    if (dto.MoveModule == true)
    {
      if (dto.ModuleId != null && !await Db.ModuleNodes.AnyAsync(m => m.Id == dto.ModuleId && m.Kind == ModuleKinds.File)) return Invalid("module.notFound", "Module does not exist.");
      f.ModuleId = dto.ModuleId;
    }
    if (dto.Enabled != null) f.Enabled = dto.Enabled.Value;
    f.UpdatedBy = CurrentUser; f.UpdatedAt = DateTime.UtcNow;
    await Db.SaveChangesAsync();
    return Ok();
  }

  /// <summary>更换文件：生成新版本（旧版本保留，可在版本历史里下载）。</summary>
  [HttpPost("{id:int}/replace")]
  [RequestSizeLimit(MaxFileSize)]
  [RequestFormLimits(MultipartBodyLengthLimit = MaxFileSize)]
  [RequirePermission("project.file:update")]
  public async Task<IActionResult> Replace(int id, [FromForm] IFormFile file, CancellationToken ct)
  {
    var f = await Db.ProjectFiles.FirstOrDefaultAsync(x => x.Id == id, ct);
    if (f == null) return NotFoundFile();
    if (f.RepositoryId != null) return Invalid("file.repositoryReadonly", "Files from a repository are updated by pulling the latest commit.");
    if (file == null || file.Length == 0) return Invalid("file.required", "Choose a file.");
    var limit = await SystemSettings.FileSizeLimitBytesAsync(Db, ct);
    if (file.Length > limit) return Invalid("file.tooLarge", $"A file must not exceed {limit / 1024 / 1024} MB.");
    var original = Path.GetFileName(file.FileName);
    await using var stream = file.OpenReadStream();
    var path = await _store.SaveAsync(Db.CurrentProjectId, stream, original, ct);
    f.Version++; f.StoragePath = path; f.Size = file.Length; f.OriginalName = original.Length > 255 ? original[..255] : original; f.Ext = ExtOf(original); f.ContentType = file.ContentType;
    f.UpdatedBy = CurrentUser; f.UpdatedAt = DateTime.UtcNow;
    Db.ProjectFileVersions.Add(new ProjectFileVersion { FileId = f.Id, Version = f.Version, OriginalName = f.OriginalName, Size = f.Size, StoragePath = path, CreatedBy = CurrentUser });
    await Db.SaveChangesAsync(ct);
    return Ok(new { f.Version });
  }

  private IActionResult FileOf(string storagePath, string downloadName, bool inline)
  {
    var full = _store.FullPath(storagePath);
    if (!System.IO.File.Exists(full)) return Missing("file.contentMissing", "The file content is missing.");
    if (!Types.TryGetContentType(downloadName, out var type)) type = "application/octet-stream";
    // 预览只给图片；SVG 也只作为图片返回（附带 CSP，避免脚本执行）
    if (inline)
    {
      Response.Headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
      Response.Headers["X-Content-Type-Options"] = "nosniff";
      return PhysicalFile(full, type);
    }
    return PhysicalFile(full, type, downloadName);
  }

  [HttpGet("{id:int}/download")]
  [RequirePermission("project.file:download")]
  public async Task<IActionResult> Download(int id, [FromQuery] int? version)
  {
    var f = await Db.ProjectFiles.FirstOrDefaultAsync(x => x.Id == id);
    if (f == null) return NotFoundFile();
    if (version != null && version != f.Version)
    {
      var v = await Db.ProjectFileVersions.FirstOrDefaultAsync(x => x.FileId == id && x.Version == version);
      if (v == null) return Missing("file.versionNotFound", "The version does not exist.");
      return FileOf(v.StoragePath, v.OriginalName, false);
    }
    return FileOf(f.StoragePath, $"{f.Name}{(string.IsNullOrEmpty(f.Ext) ? "" : "." + f.Ext)}", false);
  }

  [HttpGet("{id:int}/preview")]
  public async Task<IActionResult> Preview(int id)
  {
    var f = await Db.ProjectFiles.FirstOrDefaultAsync(x => x.Id == id);
    if (f == null) return NotFoundFile();
    if (!PreviewExt.Contains(f.Ext)) return Invalid("file.notPreviewable", "Only images can be previewed.");
    return FileOf(f.StoragePath, f.OriginalName, true);
  }

  /// <summary>批量下载：打包成 zip。</summary>
  [HttpPost("batch-download")]
  [RequirePermission("project.file:download")]
  public async Task<IActionResult> BatchDownload([FromBody] IdsDto dto, CancellationToken ct)
  {
    if (dto.Ids.Count is 0 or > 200) return Invalid("file.tooMany", "Choose between 1 and 200 files.");
    var files = await Db.ProjectFiles.Where(f => dto.Ids.Contains(f.Id)).ToListAsync(ct);
    var ms = new MemoryStream();
    using (var zip = new ZipArchive(ms, ZipArchiveMode.Create, true))
    {
      var used = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
      foreach (var f in files)
      {
        var full = _store.FullPath(f.StoragePath);
        if (!System.IO.File.Exists(full)) continue;
        var name = $"{f.Name}{(string.IsNullOrEmpty(f.Ext) ? "" : "." + f.Ext)}";
        var unique = name; var n = 1;
        while (!used.Add(unique)) unique = $"{f.Name}({++n}){(string.IsNullOrEmpty(f.Ext) ? "" : "." + f.Ext)}";
        var entry = zip.CreateEntry(unique);
        await using var es = entry.Open();
        await using var fs = System.IO.File.OpenRead(full);
        await fs.CopyToAsync(es, ct);
      }
    }
    ms.Position = 0;
    return File(ms, "application/zip", "files.zip");
  }

  [HttpPost("batch-move")]
  [RequirePermission("project.file:update")]
  public async Task<IActionResult> BatchMove([FromBody] MoveDto dto)
  {
    if (dto.ModuleId != null && !await Db.ModuleNodes.AnyAsync(m => m.Id == dto.ModuleId && m.Kind == ModuleKinds.File)) return Invalid("module.notFound", "Module does not exist.");
    var files = await Db.ProjectFiles.Where(f => dto.Ids.Contains(f.Id) && f.RepositoryId == null).ToListAsync();
    foreach (var f in files) { f.ModuleId = dto.ModuleId; f.UpdatedBy = CurrentUser; f.UpdatedAt = DateTime.UtcNow; }
    await Db.SaveChangesAsync();
    return Ok(new { moved = files.Count });
  }

  [HttpDelete("{id:int}")]
  public async Task<IActionResult> Delete(int id)
  {
    if (!await Db.ProjectFiles.AnyAsync(x => x.Id == id)) return NotFoundFile();
    await DeleteFilesAsync(Db, _store, new List<int> { id });
    return Ok();
  }

  [HttpPost("batch-delete")]
  [RequirePermission("project.file:delete")]
  public async Task<IActionResult> BatchDelete([FromBody] IdsDto dto)
  {
    var ids = await Db.ProjectFiles.Where(f => dto.Ids.Contains(f.Id)).Select(f => f.Id).ToListAsync();
    await DeleteFilesAsync(Db, _store, ids);
    return Ok(new { deleted = ids.Count });
  }

  /// <summary>删除文件及其全部版本（记录与磁盘文件）。</summary>
  internal static async Task DeleteFilesAsync(AppDbContext db, AttachmentStore store, List<int> ids)
  {
    if (ids.Count == 0) return;
    var versions = await db.ProjectFileVersions.Where(v => ids.Contains(v.FileId)).ToListAsync();
    var files = await db.ProjectFiles.Where(f => ids.Contains(f.Id)).ToListAsync();
    foreach (var p in versions.Select(v => v.StoragePath).Concat(files.Select(f => f.StoragePath)).Distinct()) store.Delete(p);
    db.ProjectFileVersions.RemoveRange(versions);
    db.ProjectFiles.RemoveRange(files);
    await db.SaveChangesAsync();
  }

  // ---- 存储库文件 ----

  /// <summary>从存储库添加文件（分支 + 路径），保存当时的内容与提交 ID。</summary>
  [HttpPost("repository")]
  [RequirePermission("project.file:add")]
  public async Task<IActionResult> AddFromRepository([FromBody] RepoFileDto dto, CancellationToken ct)
  {
    var repo = await Db.FileRepositories.FirstOrDefaultAsync(r => r.Id == dto.RepositoryId, ct);
    if (repo == null) return Missing("repository.notFound", "The repository does not exist.");
    if (string.IsNullOrWhiteSpace(dto.Branch)) return Invalid("repository.branchRequired", "The branch is required.");
    var path = dto.FilePath?.Trim().TrimStart('/') ?? "";
    if (path.Length == 0) return Invalid("repository.pathRequired", "The file path is required.");
    if (await Db.ProjectFiles.AnyAsync(f => f.RepositoryId == repo.Id && f.Branch == dto.Branch.Trim() && f.RepositoryPath == path, ct))
      return Invalid("repository.fileExists", "This file has already been added.");
    GitFileClient.GitFile git;
    try { git = await _git.GetFileAsync(repo.Platform, repo.Url, repo.Token, dto.Branch.Trim(), path, ct); }
    catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or HttpRequestException or TaskCanceledException or FormatException or JsonException)
    { return Invalid("repository.fetchFailed", ex.Message); }
    var stored = await _store.SaveAsync(Db.CurrentProjectId, new MemoryStream(git.Content), git.FileName, ct);
    var f = new ProjectFile
    {
      RepositoryId = repo.Id, Branch = dto.Branch.Trim(), RepositoryPath = path, CommitId = git.CommitId, Name = NameOf(git.FileName), OriginalName = git.FileName,
      Ext = ExtOf(git.FileName), Size = git.Content.Length, StoragePath = stored, Enabled = dto.Enabled, CreatedBy = CurrentUser, UpdatedBy = CurrentUser,
    };
    Db.ProjectFiles.Add(f);
    await Db.SaveChangesAsync(ct);
    Db.ProjectFileVersions.Add(new ProjectFileVersion { FileId = f.Id, Version = 1, OriginalName = f.OriginalName, Size = f.Size, StoragePath = stored, CommitId = git.CommitId, CreatedBy = CurrentUser });
    await Db.SaveChangesAsync(ct);
    return Ok(new { f.Id });
  }

  /// <summary>拉取存储库里的最新内容：提交变了就生成新版本。</summary>
  [HttpPost("{id:int}/pull")]
  [RequirePermission("project.file:update")]
  public async Task<IActionResult> Pull(int id, CancellationToken ct)
  {
    var f = await Db.ProjectFiles.FirstOrDefaultAsync(x => x.Id == id, ct);
    if (f == null) return NotFoundFile();
    var repo = f.RepositoryId == null ? null : await Db.FileRepositories.FirstOrDefaultAsync(r => r.Id == f.RepositoryId, ct);
    if (repo == null) return Missing("repository.notFound", "The repository does not exist.");
    GitFileClient.GitFile git;
    try { git = await _git.GetFileAsync(repo.Platform, repo.Url, repo.Token, f.Branch ?? "", f.RepositoryPath ?? "", ct); }
    catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or HttpRequestException or TaskCanceledException or FormatException or JsonException)
    { return Invalid("repository.fetchFailed", ex.Message); }
    if (git.CommitId != null && git.CommitId == f.CommitId) return Ok(new { updated = false, f.Version });
    var stored = await _store.SaveAsync(Db.CurrentProjectId, new MemoryStream(git.Content), git.FileName, ct);
    f.Version++; f.StoragePath = stored; f.Size = git.Content.Length; f.CommitId = git.CommitId; f.UpdatedBy = CurrentUser; f.UpdatedAt = DateTime.UtcNow;
    Db.ProjectFileVersions.Add(new ProjectFileVersion { FileId = f.Id, Version = f.Version, OriginalName = f.OriginalName, Size = f.Size, StoragePath = stored, CommitId = git.CommitId, CreatedBy = CurrentUser });
    await Db.SaveChangesAsync(ct);
    return Ok(new { updated = true, f.Version });
  }
}

/// <summary>文件存储库（GitHub / Gitee / GitLab）。Token 只写不读（列表里只给是否已设置）。</summary>
[Route("api/v1/projects/{projectId:int}/file-repositories")]
[ProjectScope(null, "project.file")]
public class FileRepositoriesController : QaControllerBase
{
  private readonly GitFileClient _git;
  private readonly AttachmentStore _store;
  public FileRepositoriesController(AppDbContext db, GitFileClient git, AttachmentStore store) : base(db) { _git = git; _store = store; }

  public class RepoDto { public string Name { get; set; } = string.Empty; public string Platform { get; set; } = "GITHUB"; public string Url { get; set; } = string.Empty; public string? UserName { get; set; } public string? Token { get; set; } }
  private static readonly string[] Platforms = { "GITHUB", "GITEE", "GITLAB" };

  [HttpGet]
  public async Task<IActionResult> List()
  {
    var counts = await Db.ProjectFiles.Where(f => f.RepositoryId != null).GroupBy(f => f.RepositoryId!.Value).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
    return Ok((await Db.FileRepositories.OrderBy(r => r.Id).ToListAsync()).Select(r => new { r.Id, r.Name, r.Platform, r.Url, r.UserName, hasToken = !string.IsNullOrEmpty(r.Token), count = counts.GetValueOrDefault(r.Id) }));
  }

  private async Task<IActionResult?> ValidateAsync(RepoDto d, int? selfId)
  {
    var name = d.Name?.Trim() ?? "";
    if (name.Length is 0 or > 255) return Invalid("repository.nameRequired", "Repository name is required.");
    if (!Platforms.Contains(d.Platform)) return Invalid("repository.invalidPlatform", "Invalid platform.");
    if (!Uri.TryCreate(d.Url?.Trim(), UriKind.Absolute, out var u) || (u.Scheme != "https" && u.Scheme != "http")) return Invalid("repository.invalidUrl", "The repository URL is invalid.");
    if (await Db.FileRepositories.AnyAsync(r => r.Name == name && r.Id != selfId)) return Invalid("repository.nameExists", "A repository with this name already exists.");
    return null;
  }

  [HttpPost]
  public async Task<IActionResult> Create([FromBody] RepoDto dto)
  {
    var err = await ValidateAsync(dto, null); if (err != null) return err;
    var r = new FileRepository { Name = dto.Name.Trim(), Platform = dto.Platform, Url = dto.Url.Trim(), UserName = dto.UserName, Token = dto.Token, CreatedBy = CurrentUser };
    Db.FileRepositories.Add(r);
    await Db.SaveChangesAsync();
    return Ok(new { r.Id });
  }

  /// <summary>Token 留空表示不修改。</summary>
  [HttpPut("{id:int}")]
  public async Task<IActionResult> Update(int id, [FromBody] RepoDto dto)
  {
    var r = await Db.FileRepositories.FirstOrDefaultAsync(x => x.Id == id);
    if (r == null) return Missing("repository.notFound", "The repository does not exist.");
    var err = await ValidateAsync(dto, id); if (err != null) return err;
    r.Name = dto.Name.Trim(); r.Platform = dto.Platform; r.Url = dto.Url.Trim(); r.UserName = dto.UserName;
    if (!string.IsNullOrEmpty(dto.Token)) r.Token = dto.Token;
    await Db.SaveChangesAsync();
    return Ok();
  }

  [HttpDelete("{id:int}")]
  public async Task<IActionResult> Delete(int id)
  {
    var r = await Db.FileRepositories.FirstOrDefaultAsync(x => x.Id == id);
    if (r == null) return Missing("repository.notFound", "The repository does not exist.");
    var ids = await Db.ProjectFiles.Where(f => f.RepositoryId == id).Select(f => f.Id).ToListAsync();
    await ProjectFilesController.DeleteFilesAsync(Db, _store, ids);
    Db.FileRepositories.Remove(r);
    await Db.SaveChangesAsync();
    return Ok();
  }

  /// <summary>测试连接（用表单里的值；编辑时 Token 留空则用已保存的）。</summary>
  [HttpPost("test")]
  [RequirePermission("project.file:read")]
  public async Task<IActionResult> Test([FromBody] RepoDto dto, [FromQuery] int? id, CancellationToken ct)
  {
    var token = dto.Token;
    if (string.IsNullOrEmpty(token) && id != null) token = await Db.FileRepositories.Where(r => r.Id == id).Select(r => r.Token).FirstOrDefaultAsync(ct);
    if (!Platforms.Contains(dto.Platform)) return Invalid("repository.invalidPlatform", "Invalid platform.");
    try { await _git.TestAsync(dto.Platform, dto.Url ?? "", token, ct); return Ok(new { success = true }); }
    catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or HttpRequestException or TaskCanceledException)
    { return Invalid("repository.connectFailed", ex.Message); }
  }
}
