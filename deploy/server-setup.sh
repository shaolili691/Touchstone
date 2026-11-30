#!/usr/bin/env bash
# One-time setup on the Ubuntu server (192.168.1.75). Run as a sudo-capable user:
#   curl -fsSL https://raw.githubusercontent.com/shaolili691/Touchstone/main/deploy/server-setup.sh -o server-setup.sh   (or scp it)
#   RUNNER_TOKEN=<token from GitHub> bash server-setup.sh
# Get the token at: GitHub repo › Settings › Actions › Runners › New self-hosted runner (valid 1 hour).
# Safe on a host that already runs other Docker apps: it only adds a user, a folder and a runner service.
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/shaolili691/Touchstone}"
RUNNER_USER="${RUNNER_USER:-ghrunner}"
RUNNER_DIR="/home/$RUNNER_USER/actions-runner"
RUNNER_VERSION="${RUNNER_VERSION:-$(curl -fsSL https://api.github.com/repos/actions/runner/releases/latest | sed -n 's/.*"tag_name": *"v\([^"]*\)".*/\1/p')}"
[ -n "$RUNNER_VERSION" ] || { echo "Could not detect the runner version; set RUNNER_VERSION=x.y.z"; exit 1; }
TESTTOOLS_HOME=/opt/testtools
: "${RUNNER_TOKEN:?set RUNNER_TOKEN (GitHub › Settings › Actions › Runners › New self-hosted runner)}"

# 1. Prerequisites (Docker is already installed on this host; only check the compose plugin)
docker compose version >/dev/null 2>&1 || { echo "docker compose v2 plugin missing: sudo apt-get install -y docker-compose-plugin"; exit 1; }
sudo apt-get update -y && sudo apt-get install -y curl git tar gzip iproute2

# 2. Runner user with Docker access
id "$RUNNER_USER" >/dev/null 2>&1 || sudo useradd -m -s /bin/bash "$RUNNER_USER"
sudo usermod -aG docker "$RUNNER_USER"

# 3. Deployment folder: .env (secrets) + backups, outside the git checkout
sudo mkdir -p "$TESTTOOLS_HOME/backups"
sudo chown -R "$RUNNER_USER:$RUNNER_USER" "$TESTTOOLS_HOME"
if [ ! -f "$TESTTOOLS_HOME/.env" ]; then
  sudo -u "$RUNNER_USER" tee "$TESTTOOLS_HOME/.env" >/dev/null <<EOF
WEB_PORT=8088
TZ=Pacific/Auckland
MYSQL_ROOT_PASSWORD='$(openssl rand -hex 16)'
MYSQL_DATABASE=TestTools_v2
JWT_KEY='$(openssl rand -hex 32)'
INITIAL_ADMIN_USERNAME=admin
INITIAL_ADMIN_PASSWORD='Welcome1'
SUPERADMIN_ENABLED=false
SUPERADMIN_USERNAME=
SUPERADMIN_PASSWORD_HASH=''
NPM_REGISTRY=https://registry.npmjs.org
BACKUP_KEEP=10
EOF
  sudo chmod 600 "$TESTTOOLS_HOME/.env"
  echo "Created $TESTTOOLS_HOME/.env with random DB password and JWT key — review WEB_PORT / admin password."
fi

# 4. GitHub Actions runner as a systemd service (label "testtools")
if ! sudo test -f "$RUNNER_DIR/.runner"; then
  sudo -u "$RUNNER_USER" bash -c "mkdir -p '$RUNNER_DIR' && cd '$RUNNER_DIR' \
    && curl -fsSL -o runner.tgz 'https://github.com/actions/runner/releases/download/v${RUNNER_VERSION}/actions-runner-linux-x64-${RUNNER_VERSION}.tar.gz' \
    && tar xzf runner.tgz && rm runner.tgz"
  sudo bash -c "cd '$RUNNER_DIR' && ./bin/installdependencies.sh"
  sudo -u "$RUNNER_USER" bash -c "cd '$RUNNER_DIR' && ./config.sh --unattended --url '$REPO_URL' --token '$RUNNER_TOKEN' \
    --name '$(hostname)-testtools' --labels testtools --work _work --replace"
  sudo bash -c "cd '$RUNNER_DIR' && ./svc.sh install '$RUNNER_USER' && ./svc.sh start"
fi

echo
echo "Done. Ports in use on this host (pick a free WEB_PORT):"
sudo ss -ltnp | awk 'NR>1{print $4}' | sed 's/.*://' | sort -n | uniq | tr '\n' ' '; echo
echo "Next: push to main (or run the 'deploy' workflow manually) and open http://<this-host>:WEB_PORT"
