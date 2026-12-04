"""
Command-Line Interface for Dusty Earth Exporter (dusty-export).
"""

from __future__ import annotations
import argparse
import os
from pathlib import Path
import sys
from typing import Optional, Sequence

from .exporter import export_forecast
from .registry import DEFAULT_REGISTRY


def parse_args(argv: Optional[Sequence[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="dusty-export",
        description="High-performance multi-model binary grid exporter for Dusty Earth (GPU-accelerated WebGL viewer).",
    )
    parser.add_argument(
        "-i", "--input",
        dest="input_path",
        required=True,
        type=Path,
        help="Path to input NetCDF file or directory containing model outputs (wrfout, icon-art, palm-4u, cams).",
    )
    parser.add_argument(
        "-o", "--output",
        dest="output_dir",
        required=True,
        type=Path,
        help="Output web root directory where binary grids and manifest.json will be written.",
    )
    parser.add_argument(
        "-c", "--cycle",
        dest="cycle_str",
        default=None,
        type=str,
        help="Cycle identifier (e.g. 20261022_00). If omitted, derived from file timestamps.",
    )
    parser.add_argument(
        "-v", "--variables",
        dest="variables",
        nargs="*",
        default=None,
        help=f"Subset of variable IDs to export. Available: {list(DEFAULT_REGISTRY.keys())}",
    )
    parser.add_argument(
        "-w", "--workers",
        dest="workers",
        type=int,
        default=min(8, os.cpu_count() or 4),
        help="Number of parallel worker processes (default: min(8, cpu_count)).",
    )
    parser.add_argument(
        "--palm-root",
        dest="palm_root",
        type=Path,
        default=None,
        help="Optional root directory of PALM-4U simulations (auto-discovers matching cycle_id runs).",
    )
    parser.add_argument(
        "--icon-root",
        dest="icon_root",
        type=Path,
        default=None,
        help="Optional root directory of ICON-ART simulations (auto-discovers matching cycle_id runs).",
    )
    parser.add_argument(
        "--rn-root",
        dest="rn_root",
        type=Path,
        default=None,
        help="Optional root directory of radionuclide dispersion derived outputs (auto-discovers matching cycle_id runs).",
    )
    parser.add_argument(
        "--roms-root",
        dest="roms_root",
        type=Path,
        default=None,
        help="Optional root directory of ROMS regional ocean forecasts (auto-discovers matching cycle_id runs).",
    )
    parser.add_argument(
        "--oil-root",
        dest="oil_root",
        type=Path,
        default=None,
        help="Optional root directory of OpenOil 3D spill forecasts (auto-discovers matching cycle_id runs).",
    )
    parser.add_argument(
        "--extra-input",
        dest="extra_inputs",
        nargs="*",
        type=Path,
        default=None,
        help="Additional model output directories/files to co-register in this cycle.",
    )
    parser.add_argument(
        "--merge-models",
        dest="merge_models",
        action="store_true",
        help="Preserve existing models registered for this cycle in manifest.json.",
    )
    return parser.parse_args(argv)


def main(argv: Optional[Sequence[str]] = None) -> None:
    args = parse_args(argv)
    try:
        export_forecast(
            input_path=args.input_path,
            output_dir=args.output_dir,
            cycle_str=args.cycle_str,
            variables=args.variables,
            workers=args.workers,
            palm_root=args.palm_root,
            icon_root=args.icon_root,
            rn_root=args.rn_root,
            roms_root=args.roms_root,
            oil_root=args.oil_root,
            extra_inputs=args.extra_inputs,
            merge_models=bool(args.merge_models),
        )
    except Exception as e:
        print(f"\n[ERROR] dusty-export failed: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
