using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace TestToolsApi.Migrations
{
    /// <inheritdoc />
    public partial class CaseListR3b : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<long>(
                name: "Pos",
                table: "FunctionalCases",
                type: "bigint",
                nullable: false,
                defaultValue: 0L);
            // existing cases keep their current order (newest first): Pos follows the business number
            migrationBuilder.Sql("UPDATE FunctionalCases SET Pos = Num * 1024;");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Pos",
                table: "FunctionalCases");
        }
    }
}
