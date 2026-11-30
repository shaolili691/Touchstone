using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace TestToolsApi.Migrations
{
    /// <inheritdoc />
    public partial class ProjectResourcePools : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "AllResourcePools",
                table: "Projects",
                type: "tinyint(1)",
                nullable: false,
                defaultValue: true); // existing projects keep using every resource pool of their organization

            migrationBuilder.AddColumn<string>(
                name: "ResourcePoolIdsJson",
                table: "Projects",
                type: "longtext",
                nullable: true)
                .Annotation("MySql:CharSet", "utf8mb4");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "AllResourcePools",
                table: "Projects");

            migrationBuilder.DropColumn(
                name: "ResourcePoolIdsJson",
                table: "Projects");
        }
    }
}
