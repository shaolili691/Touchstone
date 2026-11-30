using System;
using Microsoft.EntityFrameworkCore.Metadata;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace TestToolsApi.Migrations
{
    /// <inheritdoc />
    public partial class PlanR3e : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "RepeatCase",
                table: "TestPlans",
                type: "tinyint(1)",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "RunConfigJson",
                table: "TestPlans",
                type: "longtext",
                nullable: true)
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.AddColumn<int>(
                name: "ApiError",
                table: "TestPlanReports",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "ApiSuccess",
                table: "TestPlanReports",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "ApiTotal",
                table: "TestPlanReports",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "ExecutionId",
                table: "TestPlanReports",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "LayoutJson",
                table: "TestPlanReports",
                type: "longtext",
                nullable: true)
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.AddColumn<int>(
                name: "ScenarioError",
                table: "TestPlanReports",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "ScenarioSuccess",
                table: "TestPlanReports",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "ScenarioTotal",
                table: "TestPlanReports",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "EnvironmentId",
                table: "PlanCollections",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ExecuteMethod",
                table: "PlanCollections",
                type: "longtext",
                nullable: false)
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.AddColumn<bool>(
                name: "Extended",
                table: "PlanCollections",
                type: "tinyint(1)",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<int>(
                name: "RetryInterval",
                table: "PlanCollections",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<bool>(
                name: "RetryOnFail",
                table: "PlanCollections",
                type: "tinyint(1)",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<int>(
                name: "RetryTimes",
                table: "PlanCollections",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<bool>(
                name: "StopOnFail",
                table: "PlanCollections",
                type: "tinyint(1)",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "Type",
                table: "PlanCollections",
                type: "longtext",
                nullable: false)
                .Annotation("MySql:CharSet", "utf8mb4");

            // 已有测试集都是功能用例分支；运行配置取默认值（继承、串行、重试 1 次 / 1000 ms）
            migrationBuilder.Sql("UPDATE PlanCollections SET Type = 'FUNCTIONAL', ExecuteMethod = 'SERIAL', Extended = 1, RetryTimes = 1, RetryInterval = 1000;");

            migrationBuilder.CreateTable(
                name: "PlanApiCases",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("MySql:ValueGenerationStrategy", MySqlValueGenerationStrategy.IdentityColumn),
                    ProjectId = table.Column<int>(type: "int", nullable: false),
                    PlanId = table.Column<int>(type: "int", nullable: false),
                    CollectionId = table.Column<int>(type: "int", nullable: false),
                    ApiCaseId = table.Column<int>(type: "int", nullable: false),
                    ExecutorId = table.Column<int>(type: "int", nullable: true),
                    LastExecResult = table.Column<string>(type: "longtext", nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    LastReportId = table.Column<int>(type: "int", nullable: true),
                    LastExecutedAt = table.Column<DateTime>(type: "datetime(6)", nullable: true),
                    Pos = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PlanApiCases", x => x.Id);
                })
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.CreateTable(
                name: "PlanApiScenarios",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("MySql:ValueGenerationStrategy", MySqlValueGenerationStrategy.IdentityColumn),
                    ProjectId = table.Column<int>(type: "int", nullable: false),
                    PlanId = table.Column<int>(type: "int", nullable: false),
                    CollectionId = table.Column<int>(type: "int", nullable: false),
                    ScenarioId = table.Column<int>(type: "int", nullable: false),
                    ExecutorId = table.Column<int>(type: "int", nullable: true),
                    LastExecResult = table.Column<string>(type: "longtext", nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    LastReportId = table.Column<int>(type: "int", nullable: true),
                    LastExecutedAt = table.Column<DateTime>(type: "datetime(6)", nullable: true),
                    Pos = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PlanApiScenarios", x => x.Id);
                })
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.CreateTable(
                name: "PlanExecutions",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("MySql:ValueGenerationStrategy", MySqlValueGenerationStrategy.IdentityColumn),
                    ProjectId = table.Column<int>(type: "int", nullable: false),
                    PlanId = table.Column<int>(type: "int", nullable: false),
                    Num = table.Column<int>(type: "int", nullable: false),
                    TriggerMode = table.Column<string>(type: "longtext", nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    Status = table.Column<string>(type: "longtext", nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    Result = table.Column<string>(type: "longtext", nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    Total = table.Column<int>(type: "int", nullable: false),
                    Done = table.Column<int>(type: "int", nullable: false),
                    ReportId = table.Column<int>(type: "int", nullable: true),
                    Operator = table.Column<string>(type: "longtext", nullable: true)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    StartTime = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    EndTime = table.Column<DateTime>(type: "datetime(6)", nullable: true),
                    Error = table.Column<string>(type: "longtext", nullable: true)
                        .Annotation("MySql:CharSet", "utf8mb4")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PlanExecutions", x => x.Id);
                })
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.CreateTable(
                name: "TestPlanReportApiItems",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("MySql:ValueGenerationStrategy", MySqlValueGenerationStrategy.IdentityColumn),
                    ProjectId = table.Column<int>(type: "int", nullable: false),
                    ReportId = table.Column<int>(type: "int", nullable: false),
                    Type = table.Column<string>(type: "longtext", nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    ResourceId = table.Column<int>(type: "int", nullable: false),
                    Num = table.Column<int>(type: "int", nullable: false),
                    Name = table.Column<string>(type: "longtext", nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    Priority = table.Column<string>(type: "longtext", nullable: true)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    CollectionName = table.Column<string>(type: "longtext", nullable: true)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    PlanName = table.Column<string>(type: "longtext", nullable: true)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    Result = table.Column<string>(type: "longtext", nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    ApiReportId = table.Column<int>(type: "int", nullable: true),
                    Executor = table.Column<string>(type: "longtext", nullable: true)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    ExecutedAt = table.Column<DateTime>(type: "datetime(6)", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_TestPlanReportApiItems", x => x.Id);
                })
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.CreateIndex(
                name: "IX_PlanApiCases_PlanId_CollectionId",
                table: "PlanApiCases",
                columns: new[] { "PlanId", "CollectionId" });

            migrationBuilder.CreateIndex(
                name: "IX_PlanApiScenarios_PlanId_CollectionId",
                table: "PlanApiScenarios",
                columns: new[] { "PlanId", "CollectionId" });

            migrationBuilder.CreateIndex(
                name: "IX_PlanExecutions_PlanId",
                table: "PlanExecutions",
                column: "PlanId");

            migrationBuilder.CreateIndex(
                name: "IX_TestPlanReportApiItems_ReportId",
                table: "TestPlanReportApiItems",
                column: "ReportId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "PlanApiCases");

            migrationBuilder.DropTable(
                name: "PlanApiScenarios");

            migrationBuilder.DropTable(
                name: "PlanExecutions");

            migrationBuilder.DropTable(
                name: "TestPlanReportApiItems");

            migrationBuilder.DropColumn(
                name: "RepeatCase",
                table: "TestPlans");

            migrationBuilder.DropColumn(
                name: "RunConfigJson",
                table: "TestPlans");

            migrationBuilder.DropColumn(
                name: "ApiError",
                table: "TestPlanReports");

            migrationBuilder.DropColumn(
                name: "ApiSuccess",
                table: "TestPlanReports");

            migrationBuilder.DropColumn(
                name: "ApiTotal",
                table: "TestPlanReports");

            migrationBuilder.DropColumn(
                name: "ExecutionId",
                table: "TestPlanReports");

            migrationBuilder.DropColumn(
                name: "LayoutJson",
                table: "TestPlanReports");

            migrationBuilder.DropColumn(
                name: "ScenarioError",
                table: "TestPlanReports");

            migrationBuilder.DropColumn(
                name: "ScenarioSuccess",
                table: "TestPlanReports");

            migrationBuilder.DropColumn(
                name: "ScenarioTotal",
                table: "TestPlanReports");

            migrationBuilder.DropColumn(
                name: "EnvironmentId",
                table: "PlanCollections");

            migrationBuilder.DropColumn(
                name: "ExecuteMethod",
                table: "PlanCollections");

            migrationBuilder.DropColumn(
                name: "Extended",
                table: "PlanCollections");

            migrationBuilder.DropColumn(
                name: "RetryInterval",
                table: "PlanCollections");

            migrationBuilder.DropColumn(
                name: "RetryOnFail",
                table: "PlanCollections");

            migrationBuilder.DropColumn(
                name: "RetryTimes",
                table: "PlanCollections");

            migrationBuilder.DropColumn(
                name: "StopOnFail",
                table: "PlanCollections");

            migrationBuilder.DropColumn(
                name: "Type",
                table: "PlanCollections");
        }
    }
}
