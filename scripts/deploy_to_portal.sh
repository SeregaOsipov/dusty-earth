#!/usr/bin/env bash
# ==============================================================================
# Dusty Earth Operational Integration & Deployment Hook (Stage 4)
#
# Automatically executes after forecast completion:
#   1. Resolves completed forecast NetCDF/wrfout outputs.
#   2. Syncs Dusty Earth static frontend assets (`web/`) into the portal root.
#   3. Runs `dusty-export` to generate zero-overhead Float32 binary grids (.bin)
#      and manifest.json.
#   4. Prunes rendered cycles older than RETENTION_DAYS (default: 5 days).
# ==============================================================================
set -eo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

# Default Configuration
CYCLE=""
INPUT_DIR=""
OUTPUT_DIR="/scratch/operational_forecast/portal_web"
RN_RUN_ROOT="${RN_RUN_ROOT:-${WORK_DIR:-/scratch/sims}/WRF_run/operational_forecast_rn}"
OIL_RUN_ROOT="${OIL_RUN_ROOT:-${WORK_DIR:-/scratch/sims}/OIL_run/operational_forecast}"
WORKERS=16
RETENTION_DAYS=5

usage() {
    cat << EOF
Usage: $(basename "$0") [OPTIONS]

Exports operational numerical forecast fields to Dusty Earth GPU-accelerated binary format.

Options:
  --input PATH          Path to directory or file containing model outputs (wrfout, icon, etc.)
  --cycle ID            Forecast cycle ID (e.g. 20261022_00). Auto-derived if omitted.
  --output PATH         Target web portal directory (default: ${OUTPUT_DIR})
  --workers N           Number of parallel export processes (default: ${WORKERS})
  --retention-days N    Number of daily cycles to retain (default: ${RETENTION_DAYS})
  --rn-root PATH        Optional radionuclide derived outputs root (default: ${RN_RUN_ROOT})
  --oil-root PATH       Optional OpenOil 3D spill derived outputs root (default: ${OIL_RUN_ROOT})
  -h, --help            Show this help message
EOF
    exit 0
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        --input)
            INPUT_DIR="$2"
            shift 2
            ;;
        --cycle)
            CYCLE="$2"
            shift 2
            ;;
        --output)
            OUTPUT_DIR="$2"
            shift 2
            ;;
        --workers)
            WORKERS="$2"
            shift 2
            ;;
        --retention-days)
            RETENTION_DAYS="$2"
            shift 2
            ;;
        --rn-root)
            RN_RUN_ROOT="$2"
            shift 2
            ;;
        --oil-root)
            OIL_RUN_ROOT="$2"
            shift 2
            ;;
        -h|--help)
            usage
            ;;
        *)
            echo "Unknown option: $1"
            usage
            ;;
    esac
done

# 1. Bootstrap Python Environment
PYTHON_BIN=""
if [ -x "${HOME}/apps/miniforge3/envs/py312/bin/python" ]; then
    PYTHON_BIN="${HOME}/apps/miniforge3/envs/py312/bin/python"
elif command -v python3 &>/dev/null; then
    PYTHON_BIN="$(command -v python3)"
else
    echo "ERROR: Python 3 not found!"
    exit 1
fi

# 2. Locate Latest Model Output Directory if not specified
if [ -z "${INPUT_DIR}" ]; then
    CANDIDATE_RUN_DIRS=(
        "/scratch/sims/WRF_run/operational_forecast/ag_daily_1day_cycle/run"
        "/scratch/sims/WRF_run/operational_forecast/ag_weekly_7day_cycle/run"
        "/scratch/sims/WRF_run/operational_forecast/wrf_ag_2026_test/run"
    )
    for d in "${CANDIDATE_RUN_DIRS[@]}"; do
        if [ -d "${d}" ] && compgen -G "${d}/wrfout_d01_*" > /dev/null; then
            INPUT_DIR="${d}"
            break
        fi
    done
fi

if [ -z "${INPUT_DIR}" ] || [ ! -e "${INPUT_DIR}" ]; then
    echo "ERROR: Could not find valid forecast output in INPUT_DIR: '${INPUT_DIR}'"
    exit 1
fi

# 3. Synchronize Web Frontend Assets into Target Web Root
echo "[Dusty Earth] Synchronizing static WebGL frontend to ${OUTPUT_DIR}..."
mkdir -p "${OUTPUT_DIR}/cycles"
cp -f "${REPO_DIR}/web/index.html" "${OUTPUT_DIR}/index.html"
ASSET_VER="$(date -u +%Y%m%dT%H%M%SZ)"
sed -i -E "s|href=\"css/styles\.css(\?[^\"]*)?\"|href=\"css/styles.css?v=${ASSET_VER}\"|g; s|src=\"js/app\.js(\?[^\"]*)?\"|src=\"js/app.js?v=${ASSET_VER}\"|g" "${OUTPUT_DIR}/index.html"
mkdir -p "${OUTPUT_DIR}/css" "${OUTPUT_DIR}/js" "${OUTPUT_DIR}/vendor"
cp -rf "${REPO_DIR}/web/css/"* "${OUTPUT_DIR}/css/"
cp -rf "${REPO_DIR}/web/js/"* "${OUTPUT_DIR}/js/"
sed -i -E "s|from \"(\./[a-z0-9_-]+\.js)(\?[^\"]*)?\"|from \"\1?v=${ASSET_VER}\"|g" "${OUTPUT_DIR}/js/"*.js
if [ -d "${REPO_DIR}/web/vendor" ]; then
    cp -rf "${REPO_DIR}/web/vendor/"* "${OUTPUT_DIR}/vendor/"
fi
if [ -d "${REPO_DIR}/web/assets" ]; then
    mkdir -p "${OUTPUT_DIR}/assets"
    cp -rf "${REPO_DIR}/web/assets/"* "${OUTPUT_DIR}/assets/"
fi

# 4. Execute dusty-export Binary Grid Pipeline
echo "[Dusty Earth] Exporting binary Float32/Uint16 grids from ${INPUT_DIR}..."
export PYTHONPATH="${REPO_DIR}/src:${PYTHONPATH:-}"
CMD=("${PYTHON_BIN}" -m dusty.cli -i "${INPUT_DIR}" -o "${OUTPUT_DIR}" -w "${WORKERS}" --merge-models)
if [ -n "${CYCLE}" ]; then
    CMD+=(-c "${CYCLE}")
fi
PALM_RUN_ROOT="${PALM_RUN_ROOT:-${WORK_DIR:-/scratch/sims}/PALM_run/operational_forecast}"
if [ -n "${PALM_RUN_ROOT}" ] && [ -d "${PALM_RUN_ROOT}" ]; then
    CMD+=(--palm-root "${PALM_RUN_ROOT}")
fi

ICON_RUN_ROOT="${ICON_RUN_ROOT:-${WORK_DIR:-/scratch/sims}/ICON_run/operational_forecast}"
if [ -n "${ICON_RUN_ROOT}" ] && [ -d "${ICON_RUN_ROOT}" ]; then
    CMD+=(--icon-root "${ICON_RUN_ROOT}")
fi

if [ -n "${RN_RUN_ROOT}" ] && [ -d "${RN_RUN_ROOT}" ]; then
    CMD+=(--rn-root "${RN_RUN_ROOT}")
fi

ROMS_RUN_ROOT="${ROMS_RUN_ROOT:-${WORK_DIR:-/scratch/sims}/ROMS_run/operational_forecast}"
if [ -n "${ROMS_RUN_ROOT}" ] && [ -d "${ROMS_RUN_ROOT}" ]; then
    CMD+=(--roms-root "${ROMS_RUN_ROOT}")
fi

if [ -n "${OIL_RUN_ROOT}" ] && [ -d "${OIL_RUN_ROOT}" ]; then
    CMD+=(--oil-root "${OIL_RUN_ROOT}")
fi

"${CMD[@]}"

# 5. Prune Old Rendered Cycles (Keep newest RETENTION_DAYS non-starred cycles + all starred cycles)
if [ -d "${OUTPUT_DIR}/cycles" ] && [ "${RETENTION_DAYS}" -gt 0 ]; then
    "${PYTHON_BIN}" - "${OUTPUT_DIR}/manifest.json" "${OUTPUT_DIR}/cycles" "${RETENTION_DAYS}" "${STATE_DIR:-}" << 'PYEOF'
import json
import os
import shutil
import sys
from pathlib import Path
from dusty.exporter import write_manifest_meta, _load_starred_cycles_map

mpath = Path(sys.argv[1])
cdir = Path(sys.argv[2])
keep_newest = int(sys.argv[3])
state_arg = sys.argv[4].strip()

if state_arg and not os.environ.get("STATE_DIR"):
    os.environ["STATE_DIR"] = state_arg

starred_map = _load_starred_cycles_map(cdir.parent)
all_cycles = sorted([p.name for p in cdir.iterdir() if p.is_dir()], reverse=True)
non_starred = [cid for cid in all_cycles if cid not in starred_map]
to_prune = non_starred[keep_newest:]
if to_prune:
    print(f"[Dusty Earth Retention] Pruning {len(to_prune)} expired non-starred cycle(s) (preserving {len(starred_map)} starred)...")
    for old_cid in to_prune:
        victim = cdir / old_cid
        print(f"  -> Removing expired cycle: {victim}")
        shutil.rmtree(victim, ignore_errors=True)

if mpath.exists():
    with open(mpath, "r", encoding="utf-8") as f:
        data = json.load(f)
    kept = []
    for c in data.get("cycles", []):
        cid = c.get("id", "")
        if cid and (cdir / cid).exists():
            c["starred"] = cid in starred_map
            c["star_note"] = starred_map.get(cid, "")
            kept.append(c)
    data["cycles"] = kept
    data["default_cycle"] = next(
        (
            c["id"]
            for c in kept
            if any(m.get("model_family") in ("wrf", "icon") for m in c.get("models", []))
        ),
        kept[0]["id"] if kept else None,
    )
    tmp = mpath.with_suffix(".json.tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, separators=(",", ":"))
    tmp.replace(mpath)
    write_manifest_meta(mpath.parent, data)
PYEOF
fi

echo "[Dusty Earth] Stage 4 Deployment complete: ${OUTPUT_DIR}/manifest.json"
