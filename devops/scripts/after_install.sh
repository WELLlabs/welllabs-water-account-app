#!/bin/bash
# CodeDeploy Hook: AfterInstall — Well Labs Water Accounting (SPA + FastAPI)
set -euo pipefail
exec >> /var/log/welllabs-deploy.log 2>&1

echo ""
echo "============================================================"
echo " AfterInstall started : $(date)"
echo "============================================================"

APP_BASE="/opt/welllabs"
RELEASES_DIR="${APP_BASE}/releases"
PACKAGE_DIR="${APP_BASE}/package"
CURRENT_LINK="${APP_BASE}/current"
API_VENV="${APP_BASE}/api-venv"
API_ENV_FILE="${APP_BASE}/api.env"
# CodeDeploy sets DEPLOYMENT_GROUP_NAME for hooks; each server's role can read only its own secret
case "${DEPLOYMENT_GROUP_NAME:-}" in
  *-prod-*) DEFAULT_SECRET_ID="well-labs-water-accounting-product/prod/app-config" ;;
  *)        DEFAULT_SECRET_ID="well-labs-water-accounting-product/dev/app-config" ;;
esac
APP_SECRET_ID="${WELLLABS_SECRET_ID:-${DEFAULT_SECRET_ID}}"
AWS_REGION="${AWS_REGION:-ap-south-1}"
# Production has historically used conf.d — keep updating that path only
NGINX_CONF="/etc/nginx/conf.d/welllabs.conf"
NGINX_UPLOAD_LIMITS="/etc/nginx/conf.d/00-upload-limits.conf"
SYSTEMD_UNIT="/etc/systemd/system/welllabs-api.service"
KEEP_RELEASES=3

# ── 1. Read & validate release name ─────────────────────────
# Read from /run (root-owned, 600) — not world-writable /tmp
RELEASE_NAME=$(cat /run/welllabs_release_name)

# Strict validation: only allow release_YYYYMMDD_HHmmss format
if [[ ! "${RELEASE_NAME}" =~ ^release_[0-9]{8}_[0-9]{6}$ ]]; then
  echo "ERROR: Invalid or tampered release name: '${RELEASE_NAME}'"
  exit 1
fi

RELEASE_DIR="${RELEASES_DIR}/${RELEASE_NAME}"
echo "[1/7] Deploying to: ${RELEASE_DIR}"

# ── 2. Copy artifact into release directory ──────────────────
echo "[2/7] Copying artifact into release directory..."
cp -a "${PACKAGE_DIR}/." "${RELEASE_DIR}/"

# Verify expected build output exists
if [ ! -f "${RELEASE_DIR}/build/index.html" ]; then
  echo "ERROR: build/index.html not found. Build may have failed."
  exit 1
fi
echo "  → build/index.html confirmed."

if [ ! -f "${RELEASE_DIR}/api/main.py" ]; then
  echo "ERROR: api/main.py not found. Artifact is missing FastAPI sources."
  exit 1
fi
echo "  → api/main.py confirmed."

# Ensure api is importable as a package
touch "${RELEASE_DIR}/api/__init__.py"

# # ── 3. Install / update Nginx configuration (conf.d — legacy path) ─
# ──────────────────────────────────────────────────────────────
# Nginx configuration
# First deployment → install configuration
# Re-deployments → preserve existing configuration
# ──────────────────────────────────────────────────────────────

if [ -f "${NGINX_CONF}" ] && nginx -t 2>/dev/null; then
    echo "✓ Existing Nginx configuration is valid."
    echo "✓ Preserving existing configuration — not overwriting."
else
    echo "ℹ Nginx configuration missing or invalid."
    echo "ℹ Installing Nginx configuration for first-time setup..."

    cp "${RELEASE_DIR}/devops/nginx/welllabs.conf" "${NGINX_CONF}"
fi

# Install upload limits only if it doesn't already exist
if [ ! -f "${NGINX_UPLOAD_LIMITS}" ]; then
    echo "ℹ Installing upload limits configuration..."

    cp "${RELEASE_DIR}/devops/nginx/00-upload-limits.conf" \
       "${NGINX_UPLOAD_LIMITS}"
else
    echo "✓ Existing upload limits configuration preserved."
fi

# Always validate final Nginx configuration
if ! nginx -t; then
    echo "ERROR: Nginx configuration test failed."
    exit 1
fi

echo "✓ Nginx configuration is valid."

# Reload only — never overwrite existing configuration
systemctl enable nginx

if systemctl is-active --quiet nginx; then
    systemctl reload nginx
else
    systemctl start nginx
fi

echo "✓ Nginx is running."

# ── 4. Python runtime + shared venv for FastAPI ──────────────
echo "[4/7] Ensuring Python venv and API dependencies..."

# Skip apt when Python is already there. Every-deploy apt-get races
# unattended-upgrades (dpkg lock → exit 100 → HEALTH_CONSTRAINTS).
if [ ! -x "${API_VENV}/bin/python" ]; then
  echo "  → Python venv missing; installing python3 via apt..."
  export DEBIAN_FRONTEND=noninteractive
  systemctl stop unattended-upgrades || true
  for i in {1..36}; do
    if ! fuser /var/lib/dpkg/lock-frontend >/dev/null 2>&1 \
      && ! fuser /var/lib/apt/lists/lock >/dev/null 2>&1 \
      && ! pgrep -f "unattended-upgr" >/dev/null \
      && ! pgrep -x apt-get >/dev/null \
      && ! pgrep -x apt >/dev/null \
      && ! pgrep -x dpkg >/dev/null; then
      break
    fi
    echo "  apt lock held. Waiting 5s (attempt $i/36)..."
    sleep 5
  done
  apt-get update -qq
  apt-get install -y -qq python3 python3-venv python3-pip
  echo "  → Creating venv at ${API_VENV}"
  python3 -m venv "${API_VENV}"
else
  echo "  → Reusing existing venv at ${API_VENV} (skipping apt)."
fi

"${API_VENV}/bin/pip" install --upgrade pip -q
"${API_VENV}/bin/pip" install -r "${RELEASE_DIR}/api/requirements.txt" -q
chown -R ubuntu:ubuntu "${API_VENV}"
echo "  → API dependencies installed."

# ── 4b. Generate API env file from AWS Secrets Manager ───────
# Uses the EC2 instance role; the secret is a flat JSON object of KEY: value
echo "[4b/7] Generating ${API_ENV_FILE} from ${APP_SECRET_ID}..."
if (umask 077 && "${API_VENV}/bin/python" - "${APP_SECRET_ID}" "${AWS_REGION}" > "${API_ENV_FILE}.tmp" <<'PY'
import json, sys
import boto3

secret_id, region = sys.argv[1], sys.argv[2]
values = json.loads(
    boto3.client("secretsmanager", region_name=region).get_secret_value(SecretId=secret_id)["SecretString"]
)
for key, value in values.items():
    escaped = str(value).replace("\\", "\\\\").replace('"', '\\"')
    print(f'{key}="{escaped}"')
PY
); then
  mv "${API_ENV_FILE}.tmp" "${API_ENV_FILE}"
  chown root:root "${API_ENV_FILE}"
  chmod 600 "${API_ENV_FILE}"
  echo "  → $(wc -l < "${API_ENV_FILE}") variable(s) written."
else
  rm -f "${API_ENV_FILE}.tmp"
  if [ -f "${API_ENV_FILE}" ]; then
    echo "WARNING: could not read ${APP_SECRET_ID}; keeping the existing ${API_ENV_FILE}."
  else
    echo "ERROR: could not read ${APP_SECRET_ID} and no ${API_ENV_FILE} exists."
    exit 1
  fi
fi

# ── 4c. Local PostGIS for saved Data Explorer AOIs ───────────
# Only when the secret has a DATABASE_URL on this machine (localhost); safe to re-run.
DB_PARTS=$("${API_VENV}/bin/python" - "${API_ENV_FILE}" <<'PY' || true
import shlex, sys
from urllib.parse import urlsplit, unquote
url = ""
for line in open(sys.argv[1]):
    if line.startswith("DATABASE_URL="):
        url = shlex.split(line.split("=", 1)[1])[0] if line.split("=", 1)[1].strip() else ""
u = urlsplit(url)
if u.scheme.startswith("postgres") and u.hostname in ("localhost", "127.0.0.1") and u.username and u.password:
    print(u.username, unquote(u.password), u.path.lstrip("/"))
PY
)
if [ -n "${DB_PARTS}" ]; then
  read -r DB_USER DB_PASS DB_NAME <<< "${DB_PARTS}"
  echo "[4c/7] Ensuring PostGIS database ${DB_NAME} for user ${DB_USER}..."
  # Install once. PostGIS must match the server's PostgreSQL version (16 on Ubuntu 24.04, 14 on 22.04).
  if ! dpkg -l 'postgresql-*-postgis-3' 2>/dev/null | grep -q '^ii'; then
    export DEBIAN_FRONTEND=noninteractive
    systemctl stop unattended-upgrades || true
    for i in {1..36}; do
      if ! fuser /var/lib/dpkg/lock-frontend >/dev/null 2>&1 \
        && ! fuser /var/lib/apt/lists/lock >/dev/null 2>&1 \
        && ! pgrep -f "unattended-upgr" >/dev/null \
        && ! pgrep -x apt-get >/dev/null \
        && ! pgrep -x apt >/dev/null \
        && ! pgrep -x dpkg >/dev/null; then
        break
      fi
      echo "  apt lock held. Waiting 5s (attempt $i/36)..."
      sleep 5
    done
    apt-get update -qq
    PG_VERSION=$(apt-cache depends postgresql 2>/dev/null | grep -oE 'postgresql-[0-9]+' | head -1 | cut -d- -f2)
    if [ -z "${PG_VERSION}" ]; then
      echo "ERROR: could not tell which PostgreSQL version this server offers."
      exit 1
    fi
    echo "  → Installing PostgreSQL ${PG_VERSION} with PostGIS..."
    apt-get install -y -qq postgresql "postgresql-${PG_VERSION}-postgis-3"
    systemctl start unattended-upgrades || true
  fi
  systemctl enable --now postgresql
  if [[ "${DB_USER}" =~ ^[a-z_][a-z0-9_]*$ && "${DB_NAME}" =~ ^[a-z_][a-z0-9_]*$ ]]; then
    PASS_SQL=${DB_PASS//\'/\'\'}
    sudo -u postgres psql -v ON_ERROR_STOP=1 -q <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${DB_USER}') THEN
    CREATE ROLE ${DB_USER} LOGIN PASSWORD '${PASS_SQL}';
  ELSE
    ALTER ROLE ${DB_USER} LOGIN PASSWORD '${PASS_SQL}';
  END IF;
END \$\$;
SQL
    if ! sudo -u postgres psql -Atc "SELECT 1 FROM pg_database WHERE datname = '${DB_NAME}'" | grep -q 1; then
      sudo -u postgres createdb -O "${DB_USER}" "${DB_NAME}"
    fi
    sudo -u postgres psql -v ON_ERROR_STOP=1 -q -d "${DB_NAME}" -c "CREATE EXTENSION IF NOT EXISTS postgis;"
    echo "  → database ready."
  else
    echo "WARNING: DATABASE_URL user or database name has unexpected characters; skipping database setup."
  fi
else
  echo "[4c/7] No local DATABASE_URL in ${API_ENV_FILE}; skipping PostGIS setup."
fi

# ── 5. Install systemd unit for FastAPI ──────────────────────
echo "[5/7] Installing systemd unit welllabs-api.service..."
cp "${RELEASE_DIR}/devops/systemd/welllabs-api.service" "${SYSTEMD_UNIT}"
systemctl daemon-reload
systemctl enable welllabs-api.service
echo "  → systemd unit installed and enabled."

# ── 6. Atomic symlink swap ───────────────────────────────────
echo "[6/7] Swapping symlink: current → ${RELEASE_NAME}"
ln -sfn "${RELEASE_DIR}" "${CURRENT_LINK}"

chown -R ubuntu:ubuntu "${RELEASES_DIR}" 2>/dev/null || true
# Use the real path (not the symlink) for chmod to avoid following to wrong dir
chmod -R 755 "${RELEASE_DIR}/build"

# ── 7. Prune old releases ────────────────────────────────────
echo "[7/7] Pruning old releases (keeping last ${KEEP_RELEASES})..."
RELEASE_COUNT=$(ls -1 "${RELEASES_DIR}" | wc -l)
if [ "${RELEASE_COUNT}" -gt "${KEEP_RELEASES}" ]; then
  # Collect names into an array first — avoids pipe subshell losing set -e
  mapfile -t OLD_RELEASES < <(ls -1t "${RELEASES_DIR}" | tail -n +"$((KEEP_RELEASES + 1))")
  for OLD in "${OLD_RELEASES[@]}"; do
    # Validate before rm -rf to prevent path traversal
    if [[ "${OLD}" =~ ^release_[0-9]{8}_[0-9]{6}$ ]]; then
      echo "  → Removing: ${OLD}"
      rm -rf "${RELEASES_DIR:?}/${OLD}"
    else
      echo "  → Skipping unexpected entry: ${OLD}"
    fi
  done
else
  echo "  → ${RELEASE_COUNT} release(s) present, nothing to prune."
fi

echo ""
echo "✓ AfterInstall complete. Symlink → ${RELEASE_NAME}"
