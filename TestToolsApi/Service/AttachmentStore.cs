using Microsoft.EntityFrameworkCore;

/// <summary>
/// 附件的本地文件存储。根目录取配置 FileStorage:Root，默认 {ContentRoot}/data/attachments。
/// 文件按 项目 ID / 随机名 存放，数据库只存相对路径，下载时校验所属项目。
/// </summary>
public class AttachmentStore
{
  /// <summary>请求体硬上限；实际上限是系统参数"文件大小限制"（最多 1024 MB）。</summary>
  public const long MaxSize = SystemSettingKeys.MaxFileSizeMb * 1024L * 1024L;
  public string Root { get; }

  public AttachmentStore(IConfiguration config, IWebHostEnvironment env)
  {
    var configured = config["FileStorage:Root"];
    Root = Path.GetFullPath(string.IsNullOrWhiteSpace(configured) ? Path.Combine(env.ContentRootPath, "data", "attachments") : configured);
    Directory.CreateDirectory(Root);
  }

  public async Task<string> SaveAsync(int projectId, Stream content, string fileName, CancellationToken ct = default)
  {
    var ext = Path.GetExtension(fileName);
    if (ext.Length > 16 || ext.Any(ch => !char.IsLetterOrDigit(ch) && ch != '.')) ext = "";
    var relative = Path.Combine(projectId.ToString(), $"{Guid.NewGuid():N}{ext}");
    var full = FullPath(relative);
    Directory.CreateDirectory(Path.GetDirectoryName(full)!);
    await using var fs = File.Create(full);
    await content.CopyToAsync(fs, ct);
    return relative.Replace('\\', '/');
  }

  /// <summary>相对路径 → 绝对路径；拒绝跳出根目录的路径。</summary>
  public string FullPath(string relative)
  {
    var full = Path.GetFullPath(Path.Combine(Root, relative));
    if (!full.StartsWith(Root, StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("Invalid storage path.");
    return full;
  }

  public void Delete(string relative)
  {
    try { var p = FullPath(relative); if (File.Exists(p)) File.Delete(p); } catch { /* 文件已不存在或路径无效时忽略 */ }
  }

  /// <summary>删除某些资源的全部附件（记录与文件）。</summary>
  public static async Task DeleteForAsync(AppDbContext db, AttachmentStore store, string type, IEnumerable<int> ids)
  {
    var list = ids.ToList();
    var rows = await db.QaAttachments.Where(a => a.ResourceType == type && list.Contains(a.ResourceId)).ToListAsync();
    foreach (var r in rows) store.Delete(r.StoragePath);
    db.QaAttachments.RemoveRange(rows);
    await db.SaveChangesAsync();
  }
}
