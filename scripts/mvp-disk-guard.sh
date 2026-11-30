#!/usr/bin/env bash
# Guard MVP data disk (/mnt/talia-data) against silent fill from Docker json logs.
# Truncates oversized container logs and prints WARN/FAIL for disk use.
#
# Typical install on MVP (hourly):
#   sudo cp scripts/mvp-disk-guard.sh /usr/local/bin/talia-mvp-disk-guard
#   sudo chmod +x /usr/local/bin/talia-mvp-disk-guard
#   echo '15 * * * * root /usr/local/bin/talia-mvp-disk-guard >> /var/log/talia-disk-guard.log 2>&1' \
#     | sudo tee /etc/cron.d/talia-mvp-disk-guard
#
# Env overrides:
#   TALIA_DATA_MOUNT   default /mnt/talia-data
#   TALIA_LOG_MAX_BYTES default 104857600 (100 MiB) — truncate above this
#   TALIA_DISK_WARN_PCT default 80
#   TALIA_DISK_FAIL_PCT default 90

set -euo pipefail

MOUNT="${TALIA_DATA_MOUNT:-/mnt/talia-data}"
DOCKER_CONTAINERS="${MOUNT}/docker/containers"
LOG_MAX_BYTES="${TALIA_LOG_MAX_BYTES:-104857600}"
WARN_PCT="${TALIA_DISK_WARN_PCT:-80}"
FAIL_PCT="${TALIA_DISK_FAIL_PCT:-90}"
TS="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

if ! findmnt -n "${MOUNT}" >/dev/null 2>&1; then
  echo "${TS} FAIL data mount missing: ${MOUNT}"
  exit 2
fi

truncated=0
if [[ -d "${DOCKER_CONTAINERS}" ]]; then
  while IFS= read -r line; do
    [[ -z "$line" ]] && continue
    size=${line%% *}
    path=${line#* }
    [[ -f "$path" ]] || continue
    if truncate -s 0 "$path" 2>/dev/null || : >"$path" 2>/dev/null; then
      truncated=$((truncated + 1))
      echo "${TS} truncated ${size}B ${path}"
    else
      echo "${TS} WARN could not truncate ${path}"
    fi
  done < <(find "${DOCKER_CONTAINERS}" -name '*-json.log' -type f -size +"${LOG_MAX_BYTES}"c -printf '%s %p\n' 2>/dev/null || true)
fi

# df: filesystem size used avail use% mount
read -r _size _used _avail use_pct _mnt <<<"$(df -Ph "${MOUNT}" | awk 'NR==2 {print $2, $3, $4, $5, $6}')"
use_num="${use_pct%%%}"
echo "${TS} disk ${MOUNT} used=${_used} avail=${_avail} use=${use_pct} truncated_logs=${truncated}"

if [[ "${use_num}" =~ ^[0-9]+$ ]]; then
  if (( use_num >= FAIL_PCT )); then
    echo "${TS} FAIL data disk ${use_pct} full (threshold ${FAIL_PCT}%) — Postgres/auth will die when the mount cannot write"
    exit 2
  fi
  if (( use_num >= WARN_PCT )); then
    echo "${TS} WARN data disk ${use_pct} full (threshold ${WARN_PCT}%)"
    exit 1
  fi
fi

exit 0
