using Microsoft.EntityFrameworkCore;

using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.IdentityModel.Tokens;

using System.Text;

var builder = WebApplication.CreateBuilder(args);

// 连接数据库（MySQL 示例）
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseMySql(builder.Configuration.GetConnectionString("DefaultConnection"),
        ServerVersion.AutoDetect(builder.Configuration.GetConnectionString("DefaultConnection"))));

//注册SystemConf（密码策略等系统配置）
builder.Services.AddScoped<ISystemConfRepository, SystemConfRepository>();
builder.Services.AddScoped<ISystemConfService, SystemConfService>();
builder.Services.AddScoped<IPasswordPolicyService, PasswordPolicyService>();

//注册审计日志（统一 Audit API：异步写入 + 全局自动埋点 + 保留策略清理）
builder.Services.AddHttpContextAccessor();
builder.Services.AddMemoryCache();
builder.Services.AddSingleton<AuditLogChannel>();
builder.Services.AddSingleton<AttachmentStore>();
builder.Services.AddHostedService<AuditLogBackgroundService>();
builder.Services.AddHostedService<AuditLogRetentionService>();
builder.Services.AddScoped<IAuditLogService, AuditLogService>();
builder.Services.AddScoped<AuditLogActionFilter>();
builder.Services.AddScoped<NotificationActionFilter>();
builder.Services.AddScoped<NotificationService>();
builder.Services.AddHttpClient("webhook");
// 注册协议测试平台（DESIGN.md）：服务器管理 / 用例管理 / 版本管理 / 自动化管理
builder.Services.AddScoped<IConnectionProfileRepository, ConnectionProfileRepository>();
builder.Services.AddScoped<IConnectionProfileService, ConnectionProfileService>();
builder.Services.AddScoped<IHeartbeatConfigRepository, HeartbeatConfigRepository>();
builder.Services.AddScoped<IHeartbeatConfigService, HeartbeatConfigService>();
builder.Services.AddScoped<IRequestHistoryEntryRepository, RequestHistoryEntryRepository>();
builder.Services.AddScoped<IRequestHistoryEntryService, RequestHistoryEntryService>();
builder.Services.AddScoped<ITestCaseRepository, TestCaseRepository>();
builder.Services.AddScoped<ITestCaseService, TestCaseService>();
builder.Services.AddScoped<IGlobalParameterRepository, GlobalParameterRepository>();
builder.Services.AddScoped<IGlobalParameterService, GlobalParameterService>();
builder.Services.AddScoped<IVersionRepository, VersionRepository>();
builder.Services.AddScoped<IVersionService, VersionService>();
builder.Services.AddScoped<IVersionParameterRepository, VersionParameterRepository>();
builder.Services.AddScoped<IVersionParameterService, VersionParameterService>();
builder.Services.AddScoped<IVersionTestCaseRepository, VersionTestCaseRepository>();
builder.Services.AddScoped<IVersionTestCaseService, VersionTestCaseService>();
builder.Services.AddScoped<IScheduledTaskRepository, ScheduledTaskRepository>();
builder.Services.AddScoped<IScheduledTaskService, ScheduledTaskService>();
builder.Services.AddScoped<ITestRunReportRepository, TestRunReportRepository>();
builder.Services.AddScoped<ITestRunReportService, TestRunReportService>();
builder.Services.AddScoped<ITestRunReportItemRepository, TestRunReportItemRepository>();
builder.Services.AddScoped<ITestRunReportItemService, TestRunReportItemService>();

// 协议探测执行层：HTTP 为真实实现，DNS/DHCP 先注册占位实现（未实现即抛异常），
// 使 ConnectionProfile 的协议下拉框现在就能列出全部四种协议而无需后续改动
builder.Services.AddScoped<HttpProtocolClient>();
builder.Services.AddScoped<DnsProtocolClient>();
builder.Services.AddSingleton<DnsMessageClient>();
builder.Services.AddSingleton<DhcpMessageClient>();
builder.Services.AddScoped<DhcpProtocolClient>();
builder.Services.AddScoped<IProtocolClientResolver, ProtocolClientResolver>();
builder.Services.AddScoped<VariableResolver>();
builder.Services.AddScoped<AssertionEvaluator>();
builder.Services.AddScoped<MessageAssertionEvaluator>();
builder.Services.AddScoped<MessageProtocolRunner>();
builder.Services.AddScoped<ITestRunExecutor, TestRunExecutor>();
// R3 接口测试：HTTP / DNS / DHCP 统一执行；按应用设置清理过期报告
builder.Services.AddScoped<ApiRequestRunner>();
builder.Services.AddSingleton<ScriptRunner>();
builder.Services.AddSingleton<ResourcePoolGate>();
builder.Services.AddSingleton<PlanExecutionRunner>();
builder.Services.AddSingleton<PluginManager>();
builder.Services.AddHttpClient("git");
builder.Services.AddSingleton<GitFileClient>();
builder.Services.AddHostedService<ReportCleanupService>();

// 平台域：项目上下文（行级隔离）、成员关系判断、待删除数据的到期清除
builder.Services.AddScoped<ITenantContext, TenantContext>();
builder.Services.AddScoped<PlatformAccess>();
builder.Services.AddHostedService<PlatformPurgeService>();

builder.Services.Configure<SuperAdminOptions>(builder.Configuration.GetSection("SuperAdmin"));

builder.Services.AddControllers(options =>
    {
      options.Filters.Add<AuditLogActionFilter>();
      options.Filters.Add<NotificationActionFilter>();
    })
    .AddJsonOptions(options =>
    {
      options.JsonSerializerOptions.ReferenceHandler = System.Text.Json.Serialization.ReferenceHandler.IgnoreCycles;
      options.JsonSerializerOptions.WriteIndented = true; // 可选，美化 JSON
      // 枚举以字符串形式序列化（如 "Http" 而非 0），协议测试平台的前端依赖可读的枚举值
      options.JsonSerializerOptions.Converters.Add(new System.Text.Json.Serialization.JsonStringEnumConverter());
    });

builder.Services.AddCors(options =>
{
  options.AddPolicy("AllowReactDev", policy =>
  {
    policy.WithOrigins("http://localhost:3000", "http://10.7.228.159:3000", "https://aibiblebook.com")
             .AllowAnyHeader()
             .AllowAnyMethod().AllowCredentials();
  });
});

builder.Services.AddEndpointsApiExplorer();
// 多个控制器有同名的嵌套 DTO（MoveDto、OrderDto…），用带外层类名的全名作为 schema id，避免 swagger.json 生成失败
static string SchemaId(Type t) => t.IsGenericType
  ? $"{t.Name.Split('`')[0]}Of{string.Join("And", t.GetGenericArguments().Select(SchemaId))}"
  : (t.FullName ?? t.Name).Replace("+", ".");
builder.Services.AddSwaggerGen(c => c.CustomSchemaIds(SchemaId));

// 读取 JWT 配置，提供默认值防止 null
var jwtIssuer = builder.Configuration["Jwt:Issuer"] ?? "dev-issuer";
var jwtAudience = builder.Configuration["Jwt:Audience"] ?? "dev-audience";
var jwtKey = builder.Configuration["Jwt:Key"];

// 添加身份验证服务
builder.Services.AddAuthentication("Bearer")
    .AddJwtBearer("Bearer", options =>
    {
      // 如果 Key 为空，抛出异常并提示
      if (string.IsNullOrWhiteSpace(jwtKey))
        throw new Exception("JWT Key is not configured. Please set Jwt:Key in appsettings or environment variables.");

      options.TokenValidationParameters = new TokenValidationParameters
      {
        ValidateIssuer = true,
        ValidateAudience = true,
        ValidateLifetime = true,
        ValidateIssuerSigningKey = true,
        ValidIssuer = jwtIssuer,
        ValidAudience = jwtAudience,
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey))
      };
    });


var app = builder.Build();

// nginx/IIS sits in front of Kestrel on the same host and forwards over loopback, so
// Connection.RemoteIpAddress is always 127.0.0.1 unless we read the real client IP back
// out of X-Forwarded-For. Default KnownProxies/KnownNetworks already trust loopback only,
// so this doesn't open us up to IP spoofing from arbitrary clients.
var forwardedOptions = new ForwardedHeadersOptions
{
  ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto
};
// In Docker the nginx container is not on loopback; the API is reachable only through it,
// so deployment sets ForwardedHeaders:TrustAllProxies=true to keep real client IPs.
if (app.Configuration.GetValue<bool>("ForwardedHeaders:TrustAllProxies"))
{
  forwardedOptions.KnownNetworks.Clear();
  forwardedOptions.KnownProxies.Clear();
}
app.UseForwardedHeaders(forwardedOptions);

app.UseSwagger();
app.UseSwaggerUI();

app.MapControllers();

app.UseCors("AllowReactDev");

app.UseAuthentication();
app.UseAuthorization();


using (var scope = app.Services.CreateScope())
{
  var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
  db.Database.Migrate(); // 空库会按基线迁移建出全部表

  // 安装时的初始数据：内置用户组、系统参数、默认组织与项目、初始管理员
  PlatformSeeder.Run(db, app.Configuration);
  app.Services.GetRequiredService<PluginManager>().LoadAll(db);
}
// 运行应用
app.Run();
