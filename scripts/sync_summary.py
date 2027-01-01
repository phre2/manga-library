#!/usr/bin/env python3
"""Generate a concise, mobile-friendly Markdown summary for GitHub Actions sync runs.

Reads diffs between HEAD and the working tree for `data/manga_meta.json`,
`data/wrapped_log.json`, and `covers/`, plus optional cover optimization metrics
and `reports/missing_covers.txt`, without mutating any repository files.
"""

from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path
from typing import Any

MAX_LIST_ITEMS = 20
COVER_EXTENSIONS = (".jpg", ".jpeg", ".png", ".webp")
SYNC_TRACKED_PATHS = ("data/manga_meta.json", "data/wrapped_log.json", "covers/")


def run_git(repo_root: Path, *args: str) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(
        ["git", "-C", str(repo_root), *args],
        capture_output=True,
        check=False,
    )


def load_git_json(repo_root: Path, rev_path: str) -> dict[str, Any]:
    proc = run_git(repo_root, "show", rev_path)
    if proc.returncode != 0:
        return {}
    try:
        data = json.loads(proc.stdout.decode("utf-8"))
        return data if isinstance(data, dict) else {}
    except json.JSONDecodeError:
        return {}


def load_local_json(path: Path) -> dict[str, Any]:
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except json.JSONDecodeError:
        return {}


def get_changed_sync_files(repo_root: Path) -> list[tuple[str, str]]:
    """Return (xy, rel_path) entries for allowed sync paths only."""
    proc = run_git(
        repo_root,
        "status",
        "--porcelain=v1",
        "-z",
        "--untracked-files=all",
        "--",
        *SYNC_TRACKED_PATHS,
    )
    if proc.returncode != 0 or not proc.stdout:
        return []

    raw = proc.stdout.decode("utf-8", errors="surrogateescape")
    parts = raw.split("\0")
    entries: list[tuple[str, str]] = []
    i = 0
    while i < len(parts):
        item = parts[i]
        i += 1
        if not item or len(item) < 4:
            continue
        xy = item[:2]
        rel_path = item[3:]
        if xy[0] in ("R", "C") or xy[1] in ("R", "C"):
            i += 1
        entries.append((xy, rel_path))
    return entries


def prettify_slug_title(slug: str) -> str:
    title_part = slug.split("__", 1)[0]
    return title_part.replace("-", " ").strip().title() or slug


def collect_wrapped_titles(wrapped_log: dict[str, Any]) -> dict[str, str]:
    titles: dict[str, str] = {}
    for year_bucket in wrapped_log.values():
        if not isinstance(year_bucket, dict):
            continue
        for key in ("new_series", "volumes_added", "series_completed"):
            events = year_bucket.get(key)
            if not isinstance(events, list):
                continue
            for ev in events:
                if not isinstance(ev, dict):
                    continue
                slug = ev.get("slug")
                title = (ev.get("title_en") or ev.get("title_jp") or "").strip()
                if slug and title:
                    titles[slug] = title
    return titles


def display_title(
    slug: str,
    meta_entry: dict[str, Any] | None,
    wrapped_titles: dict[str, str],
) -> str:
    if slug in wrapped_titles:
        return wrapped_titles[slug]
    if isinstance(meta_entry, dict):
        for key in ("anilist_title_en", "anilist_title_romaji"):
            val = (meta_entry.get(key) or "").strip()
            if val:
                return val
    return prettify_slug_title(slug)


def diff_list_events(prev_list: Any, curr_list: Any) -> list[dict[str, Any]]:
    prev = prev_list if isinstance(prev_list, list) else []
    curr = curr_list if isinstance(curr_list, list) else []
    if len(curr) >= len(prev) and curr[: len(prev)] == prev:
        return [ev for ev in curr[len(prev) :] if isinstance(ev, dict)]

    # Fallback when earlier entries changed or reordered.
    prev_counts: dict[str, int] = {}
    for item in prev:
        sig = json.dumps(item, sort_keys=True, ensure_ascii=False)
        prev_counts[sig] = prev_counts.get(sig, 0) + 1

    added: list[dict[str, Any]] = []
    for item in curr:
        sig = json.dumps(item, sort_keys=True, ensure_ascii=False)
        if prev_counts.get(sig, 0) > 0:
            prev_counts[sig] -= 1
        elif isinstance(item, dict):
            added.append(item)
    return added


def diff_wrapped_log(
    prev_wrapped: dict[str, Any],
    curr_wrapped: dict[str, Any],
) -> dict[str, Any]:
    new_years: list[str] = []
    new_series: list[tuple[str, dict[str, Any]]] = []
    volumes_added: list[tuple[str, dict[str, Any]]] = []
    series_completed: list[tuple[str, dict[str, Any]]] = []

    for year in sorted(curr_wrapped.keys()):
        curr_bucket = curr_wrapped.get(year)
        if not isinstance(curr_bucket, dict):
            continue
        prev_bucket = prev_wrapped.get(year)
        if year not in prev_wrapped:
            new_years.append(year)
        if not isinstance(prev_bucket, dict):
            prev_bucket = {}

        for ev in diff_list_events(
            prev_bucket.get("new_series"), curr_bucket.get("new_series")
        ):
            new_series.append((year, ev))
        for ev in diff_list_events(
            prev_bucket.get("volumes_added"), curr_bucket.get("volumes_added")
        ):
            volumes_added.append((year, ev))
        for ev in diff_list_events(
            prev_bucket.get("series_completed"), curr_bucket.get("series_completed")
        ):
            series_completed.append((year, ev))

    return {
        "new_years": new_years,
        "new_series": new_series,
        "volumes_added": volumes_added,
        "series_completed": series_completed,
    }


def parse_missing_covers(repo_root: Path, curr_meta: dict[str, Any]) -> list[dict[str, str]]:
    """Read missing covers from reports/missing_covers.txt if generated, else scan covers/."""
    report_path = repo_root / "reports" / "missing_covers.txt"
    if report_path.is_file():
        missing: list[dict[str, str]] = []
        in_body = False
        for raw_line in report_path.read_text(encoding="utf-8", errors="replace").splitlines():
            line = raw_line.strip()
            if line.startswith("===="):
                in_body = True
                continue
            if not in_body or not line:
                continue
            if line.startswith("All rows have a cover image"):
                return []
            if " | " in line:
                parts = [p.strip() for p in line.split(" | ")]
                slug = parts[0]
                title = ""
                for part in parts[1:]:
                    if part.startswith("Title: "):
                        title = part[len("Title: ") :].strip()
                        break
                missing.append({"slug": slug, "title": title or prettify_slug_title(slug)})
        return missing

    # Fallback: scan covers/ against current manga_meta.json.
    covers_dir = repo_root / "covers"
    missing = []
    for slug, entry in curr_meta.items():
        if not any((covers_dir / f"{slug}{ext}").is_file() for ext in COVER_EXTENSIONS):
            missing.append(
                {
                    "slug": slug,
                    "title": display_title(slug, entry, {}),
                }
            )
    return missing


def find_missing_synopses(
    curr_meta: dict[str, Any],
    wrapped_titles: dict[str, str],
) -> list[dict[str, str]]:
    missing: list[dict[str, str]] = []
    for slug, entry in curr_meta.items():
        if not isinstance(entry, dict):
            continue
        synopsis = (entry.get("synopsis_en") or "").strip()
        if not synopsis:
            missing.append(
                {
                    "slug": slug,
                    "title": display_title(slug, entry, wrapped_titles),
                }
            )
    return missing


def format_kb(num_bytes: int | None) -> str:
    if num_bytes is None:
        return "?"
    return f"{num_bytes / 1024:.1f} KB"


def append_capped_bullets(lines: list[str], items: list[str], cap: int = MAX_LIST_ITEMS) -> None:
    for item in items[:cap]:
        lines.append(f"- {item}")
    if len(items) > cap:
        lines.append(f"- _...and {len(items) - cap} more_")


def build_summary_markdown(
    repo_root: Path,
    dry_run: bool,
    has_changes: bool,
    cover_report_path: Path | None,
) -> str:
    prev_meta = load_git_json(repo_root, "HEAD:data/manga_meta.json")
    curr_meta = load_local_json(repo_root / "data" / "manga_meta.json")
    prev_wrapped = load_git_json(repo_root, "HEAD:data/wrapped_log.json")
    curr_wrapped = load_local_json(repo_root / "data" / "wrapped_log.json")

    wrapped_titles = collect_wrapped_titles(curr_wrapped)
    wrapped_diff = diff_wrapped_log(prev_wrapped, curr_wrapped)
    changed_files = get_changed_sync_files(repo_root)
    cover_report = load_local_json(cover_report_path) if cover_report_path else {}

    # Compute manga_meta diffs
    new_slugs = [s for s in curr_meta if s not in prev_meta]
    removed_slugs = [s for s in prev_meta if s not in curr_meta]

    vol_status_updates: list[str] = []
    other_meta_updated = 0
    for slug, curr_entry in curr_meta.items():
        if slug not in prev_meta:
            continue
        prev_entry = prev_meta[slug]
        if curr_entry == prev_entry:
            continue

        prev_vols = prev_entry.get("last_volumes_owned")
        curr_vols = curr_entry.get("last_volumes_owned")
        prev_status = (prev_entry.get("last_status") or "").strip()
        curr_status = (curr_entry.get("last_status") or "").strip()

        changes: list[str] = []
        if prev_vols != curr_vols and (prev_vols is not None or curr_vols is not None):
            p_v = prev_vols if prev_vols is not None else 0
            c_v = curr_vols if curr_vols is not None else 0
            delta = c_v - p_v
            delta_str = f" (+{delta})" if delta > 0 else f" ({delta})" if delta < 0 else ""
            changes.append(f"{p_v} → {c_v} vols{delta_str}")
        if prev_status != curr_status and (prev_status or curr_status):
            changes.append(f"{prev_status or '—'} → {curr_status or '—'}")

        if changes:
            title = display_title(slug, curr_entry, wrapped_titles)
            vol_status_updates.append(f"**{title}** (`{slug}`) — {', '.join(changes)}")
        else:
            other_meta_updated += 1

    # Cover changes
    optimized_covers = cover_report.get("optimized", []) if isinstance(cover_report.get("optimized"), list) else []
    optimal_covers = (
        cover_report.get("already_optimal", [])
        if isinstance(cover_report.get("already_optimal"), list)
        else []
    )
    changed_cover_files = [rel for _, rel in changed_files if rel.startswith("covers/")]

    # Warnings
    missing_covers = parse_missing_covers(repo_root, curr_meta)
    missing_synopses = find_missing_synopses(curr_meta, wrapped_titles)

    mode_label = "Dry Run" if dry_run else "Live Sync"
    if not has_changes:
        status_line = "No changes detected"
    elif dry_run:
        status_line = f"Changes detected ({len(changed_files)} file(s)) — skipped commit & deploy"
    else:
        status_line = f"Changes detected ({len(changed_files)} file(s))"

    lines: list[str] = [
        "## Manga Library Sync Summary",
        "",
        f"- **Mode:** `{mode_label}`",
        f"- **Status:** {status_line}",
        f"- **Tracked series:** {len(curr_meta)}",
        "",
    ]

    # New series section
    if new_slugs:
        lines.append(f"### New Series Added ({len(new_slugs)})")
        new_items: list[str] = []
        for slug in new_slugs:
            entry = curr_meta.get(slug, {})
            title = display_title(slug, entry, wrapped_titles)
            vols = entry.get("last_volumes_owned")
            status = (entry.get("last_status") or "").strip()
            detail_parts = []
            if vols is not None:
                detail_parts.append(f"{vols} vol{'s' if vols != 1 else ''}")
            if status:
                detail_parts.append(status)
            suffix = f" — {' · '.join(detail_parts)}" if detail_parts else ""
            new_items.append(f"**{title}** (`{slug}`){suffix}")
        append_capped_bullets(lines, new_items)
        lines.append("")

    # Volume / status / metadata / Wrapped updates
    has_updates_section = any(
        [
            vol_status_updates,
            other_meta_updated,
            removed_slugs,
            wrapped_diff["new_years"],
            wrapped_diff["new_series"],
            wrapped_diff["volumes_added"],
            wrapped_diff["series_completed"],
        ]
    )
    if has_updates_section:
        lines.append("### Volume & Wrapped Updates")
        if vol_status_updates:
            append_capped_bullets(lines, vol_status_updates)
        if wrapped_diff["series_completed"]:
            comp_items = []
            for year, ev in wrapped_diff["series_completed"]:
                slug = ev.get("slug", "")
                title = display_title(slug, curr_meta.get(slug), wrapped_titles)
                comp_items.append(f"Wrapped {year} completed: **{title}** (`{slug}`)")
            append_capped_bullets(lines, comp_items)
        if wrapped_diff["new_series"] or wrapped_diff["volumes_added"]:
            lines.append(
                f"- **Wrapped log events added:** "
                f"{len(wrapped_diff['new_series'])} new series, "
                f"{len(wrapped_diff['volumes_added'])} volume update(s), "
                f"{len(wrapped_diff['series_completed'])} completed"
            )
        elif wrapped_diff["new_years"]:
            years_str = ", ".join(wrapped_diff["new_years"])
            lines.append(f"- Initialized Wrapped log bucket for **{years_str}**")
        if other_meta_updated:
            lines.append(f"- Metadata refreshed for **{other_meta_updated}** existing series")
        if removed_slugs:
            lines.append(f"- Removed entries: **{len(removed_slugs)}**")
        lines.append("")

    # Covers section
    if optimized_covers or optimal_covers or changed_cover_files:
        total_new_covers = len(optimized_covers) + len(optimal_covers)
        header_count = total_new_covers or len(changed_cover_files)
        lines.append(f"### Covers ({header_count})")
        cover_items: list[str] = []
        for item in optimized_covers:
            old_w, old_h = item.get("old_dims", [0, 0])
            new_w, new_h = item.get("new_dims", [0, 0])
            old_f = item.get("old_file", "?")
            new_f = item.get("new_file", "?")
            name_part = f"`{old_f}` → `{new_f}`" if old_f != new_f else f"`{new_f}`"
            size_part = (
                f", {format_kb(item.get('old_bytes'))} → {format_kb(item.get('new_bytes'))}"
                if item.get("new_bytes") is not None
                else ""
            )
            cover_items.append(
                f"Optimized {name_part} ({old_w}×{old_h} → {new_w}×{new_h}{size_part})"
            )
        for item in optimal_covers:
            w, h = item.get("dims", [0, 0])
            cover_items.append(
                f"Downloaded `{item.get('file', '?')}` ({w}×{h}, already optimal `.jpg`)"
            )
        if not cover_items:
            for rel in changed_cover_files:
                cover_items.append(f"Updated `{rel}`")
        append_capped_bullets(lines, cover_items)
        lines.append("")

    # Warnings section
    lines.append("### Warnings")
    if missing_covers:
        lines.append(f"- **Missing covers ({len(missing_covers)}):**")
        for item in missing_covers[:MAX_LIST_ITEMS]:
            lines.append(f"  - {item['title']} (`{item['slug']}`)")
        if len(missing_covers) > MAX_LIST_ITEMS:
            lines.append(f"  - _...and {len(missing_covers) - MAX_LIST_ITEMS} more_")
    else:
        lines.append("- Missing covers: **0**")

    if missing_synopses:
        lines.append(f"- **Missing synopses ({len(missing_synopses)}):**")
        for item in missing_synopses[:MAX_LIST_ITEMS]:
            lines.append(f"  - {item['title']} (`{item['slug']}`)")
        if len(missing_synopses) > MAX_LIST_ITEMS:
            lines.append(f"  - _...and {len(missing_synopses) - MAX_LIST_ITEMS} more_")
    else:
        lines.append("- Missing synopses: **0**")

    if changed_files:
        lines.append("")
        file_list = ", ".join(f"`{rel}`" for _, rel in changed_files[:8])
        if len(changed_files) > 8:
            file_list += f", _+{len(changed_files) - 8} more_"
        lines.append(f"**Changed sync files:** {file_list}")

    return "\n".join(lines).rstrip() + "\n"


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    default_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(
        description="Write a mobile-friendly Markdown summary of manga library sync changes."
    )
    parser.add_argument(
        "--repo-root",
        type=Path,
        default=default_root,
        help="Repository root directory.",
    )
    parser.add_argument(
        "--cover-report",
        type=Path,
        default=None,
        help="Optional JSON report path produced by scripts/optimize_covers.py.",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help="Optional output Markdown file (e.g. $GITHUB_STEP_SUMMARY). Appends if present.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Indicate Dry Run mode in the summary.",
    )
    parser.add_argument(
        "--has-changes",
        action="store_true",
        help="Explicitly indicate staged data/cover changes exist.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    repo_root = args.repo_root.resolve()

    has_changes = args.has_changes or bool(get_changed_sync_files(repo_root))
    summary = build_summary_markdown(
        repo_root=repo_root,
        dry_run=args.dry_run,
        has_changes=has_changes,
        cover_report_path=args.cover_report,
    )

    print(summary, end="")
    if args.output is not None:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        with args.output.open("a", encoding="utf-8") as fh:
            fh.write(summary)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
