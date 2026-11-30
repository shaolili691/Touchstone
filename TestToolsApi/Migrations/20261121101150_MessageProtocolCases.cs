using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace TestToolsApi.Migrations
{
    /// <inheritdoc />
    public partial class MessageProtocolCases : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AlterColumn<int>(
                name: "ConnectionProfileId",
                table: "TestCases",
                type: "int",
                nullable: true,
                oldClrType: typeof(int),
                oldType: "int");

            migrationBuilder.AddColumn<string>(
                name: "Protocol",
                table: "TestCases",
                type: "longtext",
                nullable: false)
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.AddColumn<string>(
                name: "RequestSpec",
                table: "TestCases",
                type: "longtext",
                nullable: true)
                .Annotation("MySql:CharSet", "utf8mb4");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Protocol",
                table: "TestCases");

            migrationBuilder.DropColumn(
                name: "RequestSpec",
                table: "TestCases");

            migrationBuilder.AlterColumn<int>(
                name: "ConnectionProfileId",
                table: "TestCases",
                type: "int",
                nullable: false,
                defaultValue: 0,
                oldClrType: typeof(int),
                oldType: "int",
                oldNullable: true);
        }
    }
}
