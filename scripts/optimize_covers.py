#!/usr/bin/env python3
"""Optimize only newly added or modified covers in covers/ to progressive RGB JPEG.

Inspects `git status --porcelain` on `covers/` so already-committed `.jpg` files
are never re-compressed. Any newly added or modified cover that is not `.jpg`
(or whose payload is not JPEG) or whose width exceeds MAX_WIDTH (default 560px)
is converted/resized to RGB `.jpg` (quality=85, optimize=True, progressive=True),
the old non-`.jpg` file is removed if the extension changed, and any matching
local cover reference in `data/manga_meta.json` is updated.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

from PIL import Image, ImageOps

DEFAULT_MAX_WIDTH = 560
DEFAULT_QUALITY = 85
IMAGE_EXTENSIONS = {
    ".jpg",
    ".jpeg",
    ".png",
    ".webp",
    ".gif",
    ".bmp",
    ".tif",
    ".tiff",
    ".avif",
}


def get_changed_cover_paths(repo_root: Path) -> list[Path]:
    """Return newly added or modified cover files from `git status --porcelain covers/`."""
    cmd = [
        "git",
        "-C",
        str(repo_root),
        "status",
        "--porcelain=v1",
        "-z",
        "--untracked-files=all",
        "--",
        "covers/",
    ]
    proc = subprocess.run(cmd, check=True, capture_output=True)
    raw = proc.stdout.decode("utf-8", errors="surrogateescape")
    if not raw:
        return []

    parts = raw.split("\0")
    changed: list[Path] = []
    seen: set[Path] = set()
    i = 0

    while i < len(parts):
        entry = parts[i]
        i += 1
        if not entry or len(entry) < 4:
            continue

        xy = entry[:2]
        rel_path = entry[3:]

        # Rename/copy entries include a second NUL-terminated original path.
        if xy[0] in ("R", "C") or xy[1] in ("R", "C"):
            i += 1

        # Skip deleted or ignored entries.
        if xy[1] == "D" or xy in ("D ", "DD", "!!"):
            continue

        full_path = repo_root / rel_path
        if not full_path.is_file():
            continue
        if full_path.name.startswith("."):
            continue
        if full_path.suffix.lower() not in IMAGE_EXTENSIONS:
            continue

        if full_path not in seen:
            seen.add(full_path)
            changed.append(full_path)

    changed.sort(key=lambda p: p.name)
    return changed


def to_rgb_image(img: Image.Image) -> Image.Image:
    """Convert any Pillow image mode to RGB, compositing transparency onto white."""
    has_transparency = img.mode in ("RGBA", "LA", "PA") or (
        img.mode == "P" and "transparency" in img.info
    )
    if has_transparency:
        rgba = img.convert("RGBA")
        background = Image.new("RGB", rgba.size, (255, 255, 255))
        background.paste(rgba, mask=rgba.split()[3])
        return background
    if img.mode != "RGB":
        return img.convert("RGB")
    return img


def optimize_single_cover(
    src_path: Path,
    max_width: int,
    quality: int,
    dry_run: bool,
) -> dict[str, Any]:
    """Inspect a single cover file and convert/resize to .jpg only if needed."""
    slug = src_path.stem
    orig_bytes = src_path.stat().st_size

    with Image.open(src_path) as raw_img:
        orig_format = (raw_img.format or "").upper()
        img = ImageOps.exif_transpose(raw_img)
        orig_w, orig_h = img.size

        is_jpg_ext = src_path.suffix == ".jpg"
        is_jpeg_format = orig_format == "JPEG"
        needs_resize = orig_w > max_width
        needs_convert = (not is_jpg_ext) or (not is_jpeg_format)

        if not needs_convert and not needs_resize:
            return {
                "status": "already_optimal",
                "slug": slug,
                "file": src_path.name,
                "dims": [orig_w, orig_h],
                "bytes": orig_bytes,
            }

        rgb_img = to_rgb_image(img)
        new_w, new_h = rgb_img.size
        if new_w > max_width:
            new_h = max(1, round(new_h * (max_width / new_w)))
            new_w = max_width
            rgb_img = rgb_img.resize((new_w, new_h), Image.Resampling.LANCZOS)

        target_path = src_path.with_name(f"{slug}.jpg")
        ext_changed = src_path.name != target_path.name

        if dry_run:
            return {
                "status": "optimized",
                "dry_run": True,
                "slug": slug,
                "old_file": src_path.name,
                "new_file": target_path.name,
                "old_format": orig_format or src_path.suffix.lstrip(".").upper(),
                "old_dims": [orig_w, orig_h],
                "new_dims": [new_w, new_h],
                "old_bytes": orig_bytes,
                "new_bytes": None,
                "extension_changed": ext_changed,
                "resized": needs_resize,
            }

        tmp_path: Path | None = None
        try:
            with tempfile.NamedTemporaryFile(
                dir=src_path.parent,
                prefix=".tmp_cover_opt_",
                suffix=".jpg",
                delete=False,
            ) as tmp_file:
                tmp_path = Path(tmp_file.name)

            rgb_img.save(
                tmp_path,
                format="JPEG",
                quality=quality,
                optimize=True,
                progressive=True,
            )
            os.replace(tmp_path, target_path)
            tmp_path = None
        finally:
            if tmp_path is not None and tmp_path.exists():
                tmp_path.unlink(missing_ok=True)

        if ext_changed and src_path.exists():
            if not (target_path.exists() and os.path.samefile(src_path, target_path)):
                src_path.unlink()

        new_bytes = target_path.stat().st_size
        return {
            "status": "optimized",
            "slug": slug,
            "old_file": src_path.name,
            "new_file": target_path.name,
            "old_format": orig_format or src_path.suffix.lstrip(".").upper(),
            "old_dims": [orig_w, orig_h],
            "new_dims": [new_w, new_h],
            "old_bytes": orig_bytes,
            "new_bytes": new_bytes,
            "extension_changed": ext_changed,
            "resized": needs_resize,
        }


def update_meta_cover_refs(
    meta_path: Path,
    renamed_files: dict[str, tuple[str, str]],
    dry_run: bool,
) -> list[dict[str, str]]:
    """Update any local cover filename references in data/manga_meta.json."""
    if not renamed_files or not meta_path.is_file():
        return []

    meta_db = json.loads(meta_path.read_text(encoding="utf-8"))
    if not isinstance(meta_db, dict):
        return []

    updates: list[dict[str, str]] = []
    for slug, (old_name, new_name) in renamed_files.items():
        entry = meta_db.get(slug)
        if not isinstance(entry, dict):
            continue

        for field, value in list(entry.items()):
            if not isinstance(value, str):
                continue
            lower = value.lower()
            if lower.startswith("http://") or lower.startswith("https://"):
                continue

            new_value: str | None = None
            if value == old_name:
                new_value = new_name
            elif value.endswith("/" + old_name):
                new_value = value[: -len(old_name)] + new_name
            elif value.endswith("\\" + old_name):
                new_value = value[: -len(old_name)] + new_name

            if new_value is not None and new_value != value:
                entry[field] = new_value
                updates.append(
                    {
                        "slug": slug,
                        "field": field,
                        "old_value": value,
                        "new_value": new_value,
                    }
                )

    if updates and not dry_run:
        meta_path.write_text(
            json.dumps(meta_db, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )

    return updates


def format_kb(num_bytes: int | None) -> str:
    if num_bytes is None:
        return "?"
    return f"{num_bytes / 1024:.1f} KB"


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    default_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(
        description="Optimize newly added or modified covers in covers/ to .jpg."
    )
    parser.add_argument(
        "--repo-root",
        type=Path,
        default=default_root,
        help="Path to repository root (defaults to parent of scripts/).",
    )
    parser.add_argument(
        "--max-width",
        type=int,
        default=DEFAULT_MAX_WIDTH,
        help=f"Maximum cover width in pixels (default: {DEFAULT_MAX_WIDTH}).",
    )
    parser.add_argument(
        "--quality",
        type=int,
        default=DEFAULT_QUALITY,
        help=f"JPEG quality 1-95 (default: {DEFAULT_QUALITY}).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Inspect changed covers without modifying files.",
    )
    parser.add_argument(
        "--json-out",
        type=Path,
        default=None,
        help="Optional path to write machine-readable optimization report JSON.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    repo_root = args.repo_root.resolve()
    meta_path = repo_root / "data" / "manga_meta.json"

    changed_covers = get_changed_cover_paths(repo_root)
    report: dict[str, Any] = {
        "inspected": len(changed_covers),
        "optimized": [],
        "already_optimal": [],
        "meta_refs_updated": [],
        "errors": [],
    }

    if not changed_covers:
        print("No newly added or modified covers to optimize.")
    else:
        print(f"Inspecting {len(changed_covers)} newly added/modified cover(s)...")

    renamed_files: dict[str, tuple[str, str]] = {}

    for cover_path in changed_covers:
        if not cover_path.exists():
            continue
        try:
            result = optimize_single_cover(
                src_path=cover_path,
                max_width=args.max_width,
                quality=args.quality,
                dry_run=args.dry_run,
            )
        except Exception as exc:
            err_msg = f"Failed to optimize {cover_path.name}: {exc}"
            print(f"ERROR: {err_msg}", file=sys.stderr)
            report["errors"].append({"file": cover_path.name, "error": str(exc)})
            continue

        if result["status"] == "optimized":
            report["optimized"].append(result)
            if result["extension_changed"]:
                renamed_files[result["slug"]] = (result["old_file"], result["new_file"])
            old_w, old_h = result["old_dims"]
            new_w, new_h = result["new_dims"]
            prefix = "[dry-run] Would optimize" if args.dry_run else "Optimized"
            size_info = (
                f"{format_kb(result['old_bytes'])} -> {format_kb(result['new_bytes'])}"
                if not args.dry_run
                else format_kb(result["old_bytes"])
            )
            print(
                f"  {prefix}: {result['old_file']} -> {result['new_file']} "
                f"({old_w}x{old_h} -> {new_w}x{new_h}, {size_info})"
            )
        else:
            report["already_optimal"].append(result)
            w, h = result["dims"]
            print(
                f"  Kept as-is: {result['file']} "
                f"({w}x{h}, {format_kb(result['bytes'])}, already <= {args.max_width}px .jpg)"
            )

    if renamed_files:
        meta_updates = update_meta_cover_refs(meta_path, renamed_files, args.dry_run)
        report["meta_refs_updated"] = meta_updates
        for upd in meta_updates:
            prefix = "[dry-run] Would update" if args.dry_run else "Updated"
            print(
                f"  {prefix} manga_meta.json [{upd['slug']}].{upd['field']}: "
                f"{upd['old_value']} -> {upd['new_value']}"
            )

    if args.json_out is not None:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(
            json.dumps(report, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )

    return 1 if report["errors"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
