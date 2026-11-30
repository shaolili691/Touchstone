using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 用例 / 缺陷的附件（基线 functional_case_attachment、bug_local_attachment）。
/// 所需权限随资源而定：查看 = {case|bug}:read，上传与删除 = {case|bug}:update。
/// </summary>
[Route("api/v1/projects/{projectId:int}/attachments")]
[ProjectScope(null, "project.info")]
public class AttachmentsController : QaControllerBase
{
  private readonly AttachmentStore _store;
  private readonly PlatformAccess _access;
  public AttachmentsController(AppDbContext db, AttachmentStore store, PlatformAccess access) : base(db) { _store = store; _access = access; }

  private static readonly Dictionary<string, string> Modules = new() { ["case"] = ProjectModules.Case, ["bug"] = ProjectModules.Bug };

  private async Task<IActionResult?> CheckAsync(string type, int resourceId, string action)
  {
    if (!Modules.ContainsKey(type)) return Invalid("attachment.invalidType", "Invalid resource type.");
    var project = await Db.Projects.AsNoTracking().FirstAsync(p => p.Id == Db.CurrentProjectId);
    if (!ProjectModules.Parse(project.EnabledModules).Contains(Modules[type])) return ApiError.Forbidden("project.moduleDisabled", "This module is turned off for the project.");
    var needed = Permissions.Of(type, action);
    if ((await _access.ProjectPermissionsAsync(project))?.Contains(needed) != true) return ApiError.Denied(needed);
    var exists = type == "case" ? await Db.FunctionalCases.AnyAsync(c => c.Id == resourceId) : await Db.Bugs.AnyAsync(b => b.Id == resourceId);
    return exists ? null : Missing($"{type}.notFound", "The item does not exist.");
  }

  [HttpGet]
  public async Task<IActionResult> List([FromQuery] string resourceType, [FromQuery] int resourceId)
  {
    var err = await CheckAsync(resourceType, resourceId, Permissions.Read); if (err != null) return err;
    var rows = await Db.QaAttachments.Where(a => a.ResourceType == resourceType && a.ResourceId == resourceId).OrderBy(a => a.Id).ToListAsync();
    var name = await DisplayNamesAsync(rows.Select(r => r.CreatedBy));
    return Ok(rows.Select(a => new { a.Id, a.FileName, a.Size, a.ContentType, createdBy = name(a.CreatedBy), a.CreatedAt }));
  }

  [HttpPost]
  [RequirePermission("project.info:read")] // 真正的权限在 CheckAsync 里按 case / bug 判定
  [RequestSizeLimit(AttachmentStore.MaxSize + 1024 * 1024)] // 硬上限；实际上限取系统参数"文件大小限制"
  [RequestFormLimits(MultipartBodyLengthLimit = AttachmentStore.MaxSize + 1024 * 1024)]
  public async Task<IActionResult> Upload([FromForm] string resourceType, [FromForm] int resourceId, IFormFile file)
  {
    var err = await CheckAsync(resourceType, resourceId, Permissions.Update); if (err != null) return err;
    if (file == null || file.Length == 0) return Invalid("attachment.empty", "Choose a file to upload.");
    var limit = await SystemSettings.FileSizeLimitBytesAsync(Db);
    if (file.Length > limit) return Invalid("attachment.tooLarge", $"A file can be at most {limit / 1024 / 1024} MB.");
    if (await Db.QaAttachments.CountAsync(a => a.ResourceType == resourceType && a.ResourceId == resourceId) >= 50) return Invalid("attachment.tooMany", "At most 50 attachments per item.");
    var fileName = Path.GetFileName(file.FileName);
    if (fileName.Length > 255) fileName = fileName[^255..];
    await using var stream = file.OpenReadStream();
    var path = await _store.SaveAsync(Db.CurrentProjectId, stream, fileName);
    var a = new QaAttachment { ResourceType = resourceType, ResourceId = resourceId, FileName = fileName, Size = file.Length, ContentType = file.ContentType, StoragePath = path, CreatedBy = CurrentUser };
    Db.QaAttachments.Add(a);
    Log(resourceType, resourceId, "attach", fileName);
    await Db.SaveChangesAsync();
    return Ok(new { a.Id, a.FileName, a.Size });
  }

  [HttpGet("{id:int}/download")]
  public async Task<IActionResult> Download(int id)
  {
    var a = await Db.QaAttachments.FirstOrDefaultAsync(x => x.Id == id);
    if (a == null) return Missing("attachment.notFound", "Attachment does not exist.");
    var err = await CheckAsync(a.ResourceType, a.ResourceId, Permissions.Read); if (err != null) return err;
    var full = _store.FullPath(a.StoragePath);
    if (!System.IO.File.Exists(full)) return Missing("attachment.fileMissing", "The file is missing from storage.");
    var type = a.ContentType;
    if (string.IsNullOrEmpty(type) && !new FileExtensionContentTypeProvider().TryGetContentType(a.FileName, out type)) type = "application/octet-stream";
    return PhysicalFile(full, type!, a.FileName);
  }

  [HttpDelete("{id:int}")]
  [RequirePermission("project.info:read")]
  public async Task<IActionResult> Delete(int id)
  {
    var a = await Db.QaAttachments.FirstOrDefaultAsync(x => x.Id == id);
    if (a == null) return Missing("attachment.notFound", "Attachment does not exist.");
    var err = await CheckAsync(a.ResourceType, a.ResourceId, Permissions.Update); if (err != null) return err;
    _store.Delete(a.StoragePath);
    Db.QaAttachments.Remove(a);
    Log(a.ResourceType, a.ResourceId, "detach", a.FileName);
    await Db.SaveChangesAsync();
    return Ok();
  }
}
