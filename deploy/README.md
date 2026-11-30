# TestTools 内网 Docker 自动部署

目标服务器：`192.168.1.75`（Ubuntu，已有其它 Docker 程序）。
每次 push 到 `main` → 服务器上的 GitHub 自托管 Runner 拉取代码 → 构建镜像 → 备份数据库 → 更新容器 → 健康检查。

```
浏览器 ──► testtools-web (nginx, 宿主端口 WEB_PORT=8088)
              ├─ /        React 静态文件
              └─ /api/ ──► testtools-api (.NET 9, 仅内部网络 8080) ──► testtools-db (MySQL 8, 仅内部网络)
数据卷：testtools_mysql-data（数据库）、testtools_app-data（附件 / 界面图片 / 插件，/app/data）
```

与已有 Docker 程序隔离：独立 compose 项目 `testtools`、独立网络 `testtools`，只占用一个宿主端口；
清理时只删除带 `project=testtools` 标签的旧镜像，不会动其它容器。

## 文件

| 文件 | 作用 |
|---|---|
| `deploy/api.Dockerfile` | 后端镜像（构建上下文为仓库根目录，含 `TestTools.Plugin.Abstractions`） |
| `deploy/web.Dockerfile` + `nginx.conf` | 前端构建 + nginx 托管，`/api` 反向代理到后端 |
| `deploy/docker-compose.yml` | db / api / web 三个服务 |
| `deploy/.env.example` | 配置模板，真实配置放服务器 `/opt/testtools/.env`（不进 git） |
| `deploy/deploy.sh` | 构建并更新；部署前自动 `mysqldump` 备份到 `/opt/testtools/backups` |
| `deploy/server-setup.sh` | 服务器一次性初始化（Runner 用户、/opt/testtools、Runner 服务） |
| `.github/workflows/deploy.yml` | push 到 main 时在服务器 Runner 上执行 `deploy.sh` |

## 一次性准备

1. **开发机**：提交本次改动并 push（包括 `TestTools.Plugin.Abstractions/`，之前被 .gitignore 忽略，后端构建需要它）。
2. **GitHub**：仓库 › Settings › Actions › Runners › *New self-hosted runner*，复制页面里 `--token` 后面的值（1 小时内有效）。
   若仓库是公开的：Settings › Actions › General › *Fork pull request workflows* 选 “Require approval for all outside collaborators”。
3. **服务器**（在 192.168.1.75 本机或控制台执行）：
   ```bash
   git clone https://github.com/shaolili691/Touchstone.git /tmp/tt && cd /tmp/tt
   RUNNER_TOKEN=粘贴token bash deploy/server-setup.sh
   ```
   私有仓库 clone 需要凭据；也可以直接把 `deploy/server-setup.sh` 拷到服务器上运行。
   脚本会生成 `/opt/testtools/.env`（随机数据库密码和 JWT 密钥），最后打印宿主机已占用的端口。
4. 检查 `/opt/testtools/.env`：`WEB_PORT` 换成空闲端口（默认 8088）、初始管理员密码等。
5. GitHub › Actions › deploy › *Run workflow*（或随便 push 一次）。成功后访问 `http://192.168.1.75:8088`。

首次启动是空库：EF 迁移自动建表，并创建 `.env` 里的初始管理员。

## 日常

- 自动：push / 合并到 `main` 即部署（同一时间只跑一个部署，后来的排队）。
- 手动：服务器上 `cd ~ghrunner/actions-runner/_work/Touchstone/Touchstone && bash deploy/deploy.sh`。
- 日志：`docker logs -f testtools-api`；状态：`docker compose -p testtools ps`。
- 回滚代码：`git revert` 后 push。回滚数据库：
  ```bash
  gunzip -c /opt/testtools/backups/<文件>.sql.gz | docker exec -i -e MYSQL_PWD="$(grep ^MYSQL_ROOT_PASSWORD /opt/testtools/.env | cut -d"'" -f2)" testtools-db mysql -uroot
  ```

## 可选：导入开发机现有数据

```powershell
# 开发机（Windows）
mysqldump -uroot -p --single-transaction --routines --databases TestTools_v2 > TestTools_v2.sql
```
拷到服务器后：
```bash
docker exec -i -e MYSQL_PWD=<库密码> testtools-db mysql -uroot < TestTools_v2.sql
docker restart testtools-api
```
附件 / 界面图片 / 插件在开发机 `TestToolsApi/data/`，复制进数据卷：
```bash
docker cp ./data/. testtools-api:/app/data/ && docker restart testtools-api
```
数据库容器开启了 `lower_case_table_names=1`，与 Windows MySQL 一致，导入的表名不会因大小写对不上。
（该参数只在数据卷首次初始化时生效，不要在已有数据卷上改。）

## 注意

- DHCP 测试需要在局域网广播，容器的桥接网络收不到；需要时把 `api` 改为 `network_mode: host`（同时改 nginx 的 `proxy_pass` 地址和 API 端口，避免冲突）。
- 数据库默认不对外暴露；需要用客户端连接时，取消 compose 里 `db.ports` 的注释并选空闲端口。
- 服务器需要能访问 GitHub、Docker Hub、mcr.microsoft.com、npm/NuGet。npm 慢可在 `.env` 设置 `NPM_REGISTRY=https://registry.npmmirror.com`。
