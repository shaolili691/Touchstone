using Microsoft.AspNetCore.Mvc;

/// <summary>保存时发现引用了不在当前项目里的数据（见 AppDbContext.CheckReferences）。对外表现为 400 和稳定的错误码。</summary>
public class ProjectReferenceException : Exception
{
  public string Target { get; }

  public ProjectReferenceException(string target) : base($"The referenced {target} does not exist in this project.") { Target = target; }

  public string Code => Target switch
  {
    nameof(ConnectionProfile) => "api.connectionNotFound",
    nameof(TestCase) => "api.caseNotFound",
    nameof(Version) => "api.versionNotFound",
    nameof(ScheduledTask) => "api.taskNotFound",
    nameof(TestRunReport) => "api.reportNotFound",
    _ => "project.referenceNotFound",
  };

  public ObjectResult ToResult() => ApiError.BadRequest(Code, Message);
}
