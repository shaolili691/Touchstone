using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class systemConfController : ControllerBase
{
  private readonly ISystemConfService _service;
  private readonly PlatformAccess _access;

  public systemConfController(ISystemConfService service, PlatformAccess access)
  {
    _service = service;
    _access = access;
  }

  [HttpGet]
  public async Task<IActionResult> GetAll()
  {
    try
    {
      var configs = await _service.GetAllAsync();
      // 邮件设置（含密码）走 /api/v1/system/mail；内部标记不展示
      return Ok(configs.Where(c => !c.Name.StartsWith("smtp.") && !c.Name.StartsWith("permission.granted.")));
    }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取系统配置失败", detail = ex.Message });
    }
  }

  [HttpGet("{id}")]
  public async Task<IActionResult> Get(int id)
  {
    try
    {
      var config = await _service.GetByIdAsync(id);
      if (config == null || config.Name.StartsWith("smtp.")) return NotFound();
      return Ok(config);
    }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取系统配置失败", detail = ex.Message });
    }
  }

  [HttpGet("by-name/{name}")]
  public async Task<IActionResult> GetByName(string name)
  {
    try
    {
      var config = await _service.GetByNameAsync(name);
      if (config == null) return NotFound();
      return Ok(config);
    }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "获取系统配置失败", detail = ex.Message });
    }
  }

  [HttpPut("{id}")]
  public async Task<IActionResult> Update(int id, SystemConfDto dto)
  {
    // 读取对所有登录用户开放（修改密码页要用密码策略）；修改需要"系统参数-编辑"权限点
    if (!await _access.HasSystemAsync("system.parameter:update")) return ApiError.Denied("system.parameter:update");
    var current = await _service.GetByIdAsync(id);
    if (current == null) return NotFound();
    var invalid = SystemSettingKeys.Validate(current.Name, dto.Value);
    if (invalid != null) return ApiError.BadRequest("parameter.invalid", invalid);
    try
    {
      await _service.UpdateValueAsync(id, dto);
      return Ok();
    }
    catch (KeyNotFoundException)
    {
      return NotFound();
    }
    catch (Exception ex)
    {
      return StatusCode(500, new { message = "更新系统配置失败", detail = ex.Message });
    }
  }
}
