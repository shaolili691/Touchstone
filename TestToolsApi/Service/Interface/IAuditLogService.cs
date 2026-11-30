public interface IAuditLogService
{
  Task LogAsync(AuditLogEntry entry);

  Task LogLoginAsync(string userName, int? userId, bool success, string? failReason, long durationMs);
  Task LogLogoutAsync(int? userId, string? userName);
  Task LogCrudAsync(string operation, string module, string? entityName, string? entityId, object? oldData, object? newData, string? description = null);
  Task LogApprovalAsync(string operation, string module, string? entityName, string? entityId, string? comment, string? step, string? description = null);
  Task LogFileAsync(string operation, string module, string fileName, long? sizeBytes, string? version = null);

  Task<(List<AuditLogDto> items, int totalCount)> QueryAsync(int skip, int take, Dictionary<string, string>? filters);
  Task<AuditLogDto?> GetByIdAsync(long id);
}
