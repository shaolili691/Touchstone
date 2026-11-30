using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace TestToolsApi.Migrations
{
    /// <inheritdoc />
    public partial class PlanReportSummary : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "EndTime",
                table: "TestPlanReports",
                type: "datetime(6)",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "StartTime",
                table: "TestPlanReports",
                type: "datetime(6)",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Summary",
                table: "TestPlanReports",
                type: "longtext",
                nullable: true)
                .Annotation("MySql:CharSet", "utf8mb4");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "EndTime",
                table: "TestPlanReports");

            migrationBuilder.DropColumn(
                name: "StartTime",
                table: "TestPlanReports");

            migrationBuilder.DropColumn(
                name: "Summary",
                table: "TestPlanReports");
        }
    }
}
