#!/usr/bin/env python3
"""
Velox Python 3.11 Helper Engine (stdlib-only, isolated mode safe).

Reads a single bounded JSON object from stdin, performs pure data analysis /
parsing / scheduling / export formatting, and writes JSON to stdout.
No filesystem access, no network access, no subprocesses, no eval/exec.
"""

from __future__ import annotations

import collections
import csv
import dataclasses
import datetime as dt
import io
import json
import math
import re
import statistics
import sys
import urllib.parse
from typing import Any

MAX_HISTORY_ITEMS = 500
MAX_TEXT_CHARS = 95_000
MAX_CUES = 1_200
MAX_SCHEDULE_DAYS = 90
STANDARD_SPEEDS = (1.0, 1.25, 1.5, 2.0, 3.0, 4.0, 6.0, 8.0, 12.0, 16.0, 20.0)
WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")

_SRT_TIME_RE = re.compile(
    r"^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?$"
)
_RANGE_LINE_RE = re.compile(
    r"^\s*((?:\d{1,3}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\s*-->\s*"
    r"((?:\d{1,3}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)"
)
_SIMPLE_TS_RE = re.compile(
    r"^\s*(?:[-*•]\s*)?\[?\(?((?:\d{1,3}:)?\d{1,2}:\d{2})\)?\]?\s*(?:[-–—:]\s*)?(.*)\s*$"
)
_TAG_RE = re.compile(r"<[^>]{0,120}>")
_WS_RE = re.compile(r"\s+")
_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def _safe_float(value: Any, default: float = 0.0, low: float = 0.0, high: float = 1e9) -> float:
    try:
        num = float(value)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(num):
        return default
    return max(low, min(high, num))


def _safe_int(value: Any, default: int = 0, low: int = 0, high: int = 10_000_000) -> int:
    return int(round(_safe_float(value, float(default), float(low), float(high))))


def _safe_text(value: Any, max_len: int = 240) -> str:
    if value is None:
        return ""
    s = str(value).replace("\x00", "").strip()
    return s[:max_len]


def _csv_cell(value: Any) -> str:
    """Neutralize spreadsheet formula injection in exported CSV cells."""
    s = _safe_text(value, 500)
    if s and s[0] in _FORMULA_PREFIXES:
        return "'" + s
    return s


def _format_clock(seconds: float) -> str:
    total = max(0, int(round(seconds)))
    hrs, rem = divmod(total, 3600)
    mins, secs = divmod(rem, 60)
    if hrs > 0:
        return f"{hrs}:{mins:02d}:{secs:02d}"
    return f"{mins:02d}:{secs:02d}"


def _format_duration_human(seconds: float) -> str:
    total = max(0, int(round(seconds)))
    hrs, rem = divmod(total, 3600)
    mins, secs = divmod(rem, 60)
    if hrs > 0:
        return f"{hrs}h {mins}m"
    if mins > 0:
        return f"{mins}m {secs}s" if secs and mins < 10 else f"{mins}m"
    return f"{secs}s"


def _parse_timestamp(raw: str) -> float | None:
    match = _SRT_TIME_RE.match(raw.strip())
    if not match:
        return None
    hrs_s, mins_s, secs_s, ms_s = match.groups()
    hrs = int(hrs_s) if hrs_s else 0
    mins = int(mins_s)
    secs = int(secs_s)
    ms = int(ms_s.ljust(3, "0")[:3]) if ms_s else 0
    if mins >= 60 and hrs_s is not None:
        return None
    if secs >= 60:
        return None
    return hrs * 3600 + mins * 60 + secs + ms / 1000.0


def _extract_domain(entry: dict[str, Any]) -> str:
    raw_domain = _safe_text(entry.get("domain"), 120).lower()
    if raw_domain:
        return raw_domain.removeprefix("www.")
    raw_url = _safe_text(entry.get("url"), 500)
    if raw_url:
        try:
            host = (urllib.parse.urlparse(raw_url).hostname or "").lower()
            if host:
                return host.removeprefix("www.")
        except ValueError:
            pass
    kind = _safe_text(entry.get("sourceKind"), 32).lower()
    if kind == "youtube":
        return "youtube.com"
    if kind == "vimeo":
        return "vimeo.com"
    if kind == "twitch":
        return "twitch.tv"
    if kind == "file":
        return "local-file"
    return "other"


def _percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    if len(sorted_vals) == 1:
        return sorted_vals[0]
    pos = (len(sorted_vals) - 1) * max(0.0, min(1.0, pct))
    lo = int(math.floor(pos))
    hi = int(math.ceil(pos))
    if lo == hi:
        return sorted_vals[lo]
    weight = pos - lo
    return sorted_vals[lo] * (1.0 - weight) + sorted_vals[hi] * weight


def _handle_capabilities() -> dict[str, Any]:
    return {
        "ok": True,
        "pythonVersion": sys.version.split()[0],
        "isolatedMode": bool(sys.flags.isolated),
        "tools": [
            "analyze_history",
            "parse_subtitles",
            "plan_pacing",
        ],
        "stdlibModules": [
            "statistics",
            "collections",
            "csv",
            "re",
            "dataclasses",
            "datetime",
            "math",
            "urllib.parse",
        ],
    }


def _handle_analyze_history(payload: dict[str, Any]) -> dict[str, Any]:
    raw_entries = payload.get("entries")
    if not isinstance(raw_entries, list):
        return {"ok": False, "error": "Expected a list of watch history entries."}

    export_format = _safe_text(payload.get("exportFormat"), 16).lower() or "none"
    if export_format not in ("none", "csv", "markdown", "json"):
        export_format = "none"

    entries = [item for item in raw_entries[:MAX_HISTORY_ITEMS] if isinstance(item, dict)]

    speeds: list[float] = []
    hour_counter: collections.Counter[int] = collections.Counter()
    weekday_counter: collections.Counter[int] = collections.Counter()
    domain_stats: dict[str, dict[str, Any]] = {}
    export_rows: list[dict[str, Any]] = []

    total_media_sec = 0.0
    total_real_sec = 0.0
    completed_count = 0

    for item in entries:
        title = _safe_text(item.get("title"), 160) or "Untitled video"
        domain = _extract_domain(item)
        source_kind = _safe_text(item.get("sourceKind"), 24) or "url"
        duration_sec = _safe_float(item.get("durationSec"), 0.0, 0.0, 86_400 * 14)
        watched_sec = _safe_float(item.get("watchedSec"), 0.0, 0.0, 86_400 * 14)
        last_pos_sec = _safe_float(item.get("lastPositionSec"), 0.0, 0.0, 86_400 * 14)
        speed = _safe_float(item.get("playbackSpeed"), 1.0, 0.1, 20.0)
        play_count = _safe_int(item.get("playCount"), 1, 1, 10_000)
        last_watched_ms = _safe_float(item.get("lastWatchedAt"), 0.0, 0.0, 4.1e12)

        effective_media_sec = watched_sec if watched_sec > 0 else last_pos_sec
        effective_real_sec = effective_media_sec / speed if speed > 0 else effective_media_sec
        saved_sec = effective_media_sec - effective_real_sec
        completion_pct = (
            min(100.0, (last_pos_sec / duration_sec) * 100.0)
            if duration_sec > 0
            else 0.0
        )
        is_completed = completion_pct >= 90.0 or bool(item.get("completed"))

        total_media_sec += effective_media_sec
        total_real_sec += effective_real_sec
        if is_completed:
            completed_count += 1

        speeds.append(speed)

        watched_iso = ""
        if last_watched_ms > 0:
            try:
                timestamp = dt.datetime.fromtimestamp(last_watched_ms / 1000.0, tz=dt.timezone.utc)
                hour_counter[timestamp.hour] += 1
                weekday_counter[timestamp.weekday()] += 1
                watched_iso = timestamp.strftime("%Y-%m-%d %H:%M UTC")
            except (OverflowError, OSError, ValueError):
                pass

        bucket = domain_stats.setdefault(
            domain,
            {
                "domain": domain,
                "videos": 0,
                "plays": 0,
                "completed": 0,
                "mediaSec": 0.0,
                "realSec": 0.0,
                "speeds": [],
                "completedSpeeds": [],
            },
        )
        bucket["videos"] += 1
        bucket["plays"] += play_count
        bucket["mediaSec"] += effective_media_sec
        bucket["realSec"] += effective_real_sec
        bucket["speeds"].append(speed)
        if is_completed:
            bucket["completed"] += 1
            bucket["completedSpeeds"].append(speed)

        export_rows.append(
            {
                "title": title,
                "domain": domain,
                "sourceKind": source_kind,
                "speed": round(speed, 2),
                "duration": _format_clock(duration_sec),
                "watched": _format_clock(effective_media_sec),
                "saved": _format_duration_human(max(0.0, saved_sec)),
                "completionPct": round(completion_pct, 1),
                "plays": play_count,
                "lastWatched": watched_iso,
            }
        )

    sorted_speeds = sorted(speeds)
    mean_speed = round(statistics.mean(speeds), 2) if speeds else 1.0
    median_speed = round(statistics.median(speeds), 2) if speeds else 1.0
    p90_speed = round(_percentile(sorted_speeds, 0.90), 2) if speeds else 1.0
    std_dev_speed = round(statistics.pstdev(speeds), 2) if len(speeds) > 1 else 0.0
    min_speed = round(sorted_speeds[0], 2) if sorted_speeds else 1.0
    max_speed = round(sorted_speeds[-1], 2) if sorted_speeds else 1.0

    peak_hour = hour_counter.most_common(1)[0][0] if hour_counter else None
    peak_weekday_idx = weekday_counter.most_common(1)[0][0] if weekday_counter else None
    peak_weekday = WEEKDAYS[peak_weekday_idx] if peak_weekday_idx is not None else "N/A"

    domain_breakdown: list[dict[str, Any]] = []
    for bucket in sorted(domain_stats.values(), key=lambda b: b["mediaSec"], reverse=True)[:8]:
        d_speeds: list[float] = bucket["speeds"]
        d_completed_speeds: list[float] = bucket["completedSpeeds"]
        d_med = statistics.median(d_speeds) if d_speeds else 1.0
        # Recommend median of completed sessions if available, else overall median rounded to 0.25x
        rec_raw = statistics.median(d_completed_speeds) if d_completed_speeds else d_med
        rec_speed = max(0.5, min(20.0, round(rec_raw * 4.0) / 4.0))
        saved_sec = bucket["mediaSec"] - bucket["realSec"]
        comp_rate = (bucket["completed"] / bucket["videos"]) * 100.0 if bucket["videos"] > 0 else 0.0
        domain_breakdown.append(
            {
                "domain": bucket["domain"],
                "videos": bucket["videos"],
                "plays": bucket["plays"],
                "mediaSec": round(bucket["mediaSec"], 1),
                "timeSavedSec": round(saved_sec, 1),
                "medianSpeed": round(d_med, 2),
                "recommendedSpeed": round(rec_speed, 2),
                "completionRatePct": round(comp_rate, 1),
            }
        )

    time_saved_sec = total_media_sec - total_real_sec
    efficiency_gain_pct = (
        round(((total_media_sec - total_real_sec) / total_media_sec) * 100.0, 1)
        if total_media_sec > 0
        else 0.0
    )

    if std_dev_speed <= 0.35:
        consistency_label = "Very steady"
    elif std_dev_speed <= 1.0:
        consistency_label = "Balanced"
    else:
        consistency_label = "Wide range"

    summary = {
        "entryCount": len(entries),
        "completedCount": completed_count,
        "completionRatePct": round((completed_count / len(entries)) * 100.0, 1) if entries else 0.0,
        "meanSpeed": mean_speed,
        "medianSpeed": median_speed,
        "p90Speed": p90_speed,
        "stdDevSpeed": std_dev_speed,
        "minSpeed": min_speed,
        "maxSpeed": max_speed,
        "consistencyLabel": consistency_label,
        "peakHourUtc": peak_hour,
        "peakWeekday": peak_weekday,
        "totalMediaSec": round(total_media_sec, 1),
        "totalRealSec": round(total_real_sec, 1),
        "timeSavedSec": round(time_saved_sec, 1),
        "efficiencyGainPct": efficiency_gain_pct,
    }

    export_content: str | None = None
    export_mime: str | None = None
    export_filename: str | None = None

    if export_format == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf, lineterminator="\n")
        writer.writerow(
            [
                "Title",
                "Domain",
                "Source",
                "Speed (x)",
                "Duration",
                "Watched",
                "Time Saved",
                "Completion (%)",
                "Plays",
                "Last Watched",
            ]
        )
        for row in export_rows:
            writer.writerow(
                [
                    _csv_cell(row["title"]),
                    _csv_cell(row["domain"]),
                    _csv_cell(row["sourceKind"]),
                    row["speed"],
                    row["duration"],
                    row["watched"],
                    row["saved"],
                    row["completionPct"],
                    row["plays"],
                    _csv_cell(row["lastWatched"]),
                ]
            )
        export_content = buf.getvalue()
        export_mime = "text/csv;charset=utf-8"
        export_filename = "velox-watch-history.csv"
    elif export_format == "markdown":
        lines = [
            "# Velox Watch History Report",
            "",
            f"- Entries analyzed: {summary['entryCount']} ({summary['completedCount']} completed, {summary['completionRatePct']}%)",
            f"- Median speed: {summary['medianSpeed']:.2f}x (Mean: {summary['meanSpeed']:.2f}x, P90: {summary['p90Speed']:.2f}x)",
            f"- Speed consistency: {summary['consistencyLabel']} (std dev {summary['stdDevSpeed']:.2f}x)",
            f"- Total media watched: {_format_duration_human(total_media_sec)} ({_format_duration_human(total_real_sec)} real time)",
            f"- Time delta: {_format_duration_human(abs(time_saved_sec))} {'saved' if time_saved_sec >= 0 else 'slow-mo added'} ({efficiency_gain_pct}%)",
            "",
            "## Domain Breakdown",
            "",
            "| Domain | Videos | Median Speed | Recommended | Completion | Time Saved |",
            "| :--- | ---: | ---: | ---: | ---: | ---: |",
        ]
        for dom in domain_breakdown:
            lines.append(
                f"| {dom['domain'].replace('|', '/')} | {dom['videos']} | {dom['medianSpeed']:.2f}x | "
                f"{dom['recommendedSpeed']:.2f}x | {dom['completionRatePct']:.0f}% | "
                f"{_format_duration_human(max(0.0, dom['timeSavedSec']))} |"
            )
        lines.extend(["", "## Recent Entries", ""])
        for row in export_rows[:100]:
            safe_title = row["title"].replace("\n", " ").replace("|", "/")
            lines.append(
                f"- **{safe_title}** ({row['domain']}) — {row['speed']:.2f}x · {row['watched']} / {row['duration']} ({row['completionPct']:.0f}%)"
            )
        export_content = "\n".join(lines) + "\n"
        export_mime = "text/markdown;charset=utf-8"
        export_filename = "velox-watch-report.md"
    elif export_format == "json":
        export_content = json.dumps(
            {"summary": summary, "domains": domain_breakdown, "entries": export_rows},
            indent=2,
            ensure_ascii=False,
        )
        export_mime = "application/json;charset=utf-8"
        export_filename = "velox-watch-history.json"

    return {
        "ok": True,
        "pythonVersion": sys.version.split()[0],
        "summary": summary,
        "domains": domain_breakdown,
        "exportContent": export_content,
        "exportMime": export_mime,
        "exportFilename": export_filename,
    }


@dataclasses.dataclass
class SubtitleCue:
    start_sec: float
    end_sec: float
    text: str


def _clean_cue_text(raw_lines: list[str]) -> str:
    joined = " ".join(line.strip() for line in raw_lines if line.strip())
    stripped = _TAG_RE.sub("", joined)
    return _WS_RE.sub(" ", stripped).strip()


def _handle_parse_subtitles(payload: dict[str, Any]) -> dict[str, Any]:
    raw_text = str(payload.get("text") or "").replace("\x00", "")
    if len(raw_text) > MAX_TEXT_CHARS:
        return {"ok": False, "error": f"Input text exceeds {MAX_TEXT_CHARS:,} characters."}
    text = raw_text.replace("\r\n", "\n").replace("\r", "\n").strip()
    if not text:
        return {"ok": False, "error": "Paste SRT, WebVTT, or timestamped chapter lines to parse."}

    chapter_gap_sec = _safe_float(payload.get("chapterGapSec"), 12.0, 2.0, 300.0)
    cues: list[SubtitleCue] = []
    detected_format = "timestamps"

    if "-->" in text:
        detected_format = "vtt" if text.lstrip().upper().startswith("WEBVTT") else "srt"
        blocks = re.split(r"\n{2,}", text)
        for block in blocks:
            lines = [ln for ln in block.split("\n") if ln.strip()]
            if not lines:
                continue
            range_idx = -1
            range_match = None
            for idx, ln in enumerate(lines[:3]):
                m = _RANGE_LINE_RE.match(ln)
                if m:
                    range_idx = idx
                    range_match = m
                    break
            if range_match is None:
                continue
            start = _parse_timestamp(range_match.group(1))
            end = _parse_timestamp(range_match.group(2))
            if start is None or end is None:
                continue
            body = _clean_cue_text(lines[range_idx + 1 :])
            if not body:
                continue
            cues.append(SubtitleCue(start_sec=start, end_sec=max(start, end), text=body))
            if len(cues) >= MAX_CUES:
                break
    else:
        for line in text.split("\n"):
            m = _SIMPLE_TS_RE.match(line)
            if not m:
                continue
            ts = _parse_timestamp(m.group(1))
            if ts is None:
                continue
            label = _WS_RE.sub(" ", _TAG_RE.sub("", m.group(2) or "")).strip()
            cues.append(SubtitleCue(start_sec=ts, end_sec=ts, text=label or "Chapter"))
            if len(cues) >= MAX_CUES:
                break

    if not cues:
        return {
            "ok": False,
            "error": "No valid SRT, WebVTT, or timestamp lines (e.g. 00:00 Intro) were found.",
        }

    cues.sort(key=lambda c: c.start_sec)

    # Deduplicate overlapping identical rolling captions common in YouTube auto-VTT
    deduped: list[SubtitleCue] = []
    for cue in cues:
        if deduped and cue.text == deduped[-1].text and abs(cue.start_sec - deduped[-1].start_sec) < 3.0:
            deduped[-1].end_sec = max(deduped[-1].end_sec, cue.end_sec)
            continue
        deduped.append(cue)

    total_duration_sec = max(c.end_sec for c in deduped)
    transcript_text = "\n".join(c.text for c in deduped)
    words = re.findall(r"[A-Za-z0-9'’-]+", transcript_text)
    word_count = len(words)
    duration_min = max(total_duration_sec / 60.0, 1.0 / 60.0)
    words_per_min = round(word_count / duration_min, 1)

    # Build auto-detected chapters
    chapters: list[dict[str, Any]] = []
    if detected_format == "timestamps":
        for cue in deduped[:60]:
            chapters.append(
                {
                    "startSec": round(cue.start_sec, 1),
                    "clock": _format_clock(cue.start_sec),
                    "title": cue.text[:80],
                }
            )
    else:
        last_marker_sec = -999.0
        for idx, cue in enumerate(deduped):
            gap = cue.start_sec - deduped[idx - 1].end_sec if idx > 0 else 999.0
            is_boundary = idx == 0 or (gap >= chapter_gap_sec and cue.start_sec - last_marker_sec >= 20.0)
            if not is_boundary:
                continue
            snippet = cue.text[:64].rstrip(".,;:!?-")
            if len(cue.text) > 64:
                snippet = snippet.rsplit(" ", 1)[0] or snippet
            chapters.append(
                {
                    "startSec": round(cue.start_sec, 1),
                    "clock": _format_clock(cue.start_sec),
                    "title": snippet or f"Section {len(chapters) + 1}",
                }
            )
            last_marker_sec = cue.start_sec
            if len(chapters) >= 40:
                break

    chapters_text = "\n".join(f"{ch['clock']} {ch['title']}" for ch in chapters)

    return {
        "ok": True,
        "pythonVersion": sys.version.split()[0],
        "format": detected_format,
        "cueCount": len(deduped),
        "wordCount": word_count,
        "wordsPerMinute": words_per_min,
        "durationSec": round(total_duration_sec, 1),
        "durationLabel": _format_duration_human(total_duration_sec),
        "chapters": chapters,
        "chaptersText": chapters_text,
        "transcript": transcript_text[:45_000],
    }


def _handle_plan_pacing(payload: dict[str, Any]) -> dict[str, Any]:
    total_minutes = _safe_float(payload.get("totalMinutes"), 0.0, 0.0, 100_000.0)
    target_budget_min = _safe_float(payload.get("targetBudgetMinutes"), 0.0, 0.0, 100_000.0)
    daily_minutes = _safe_float(payload.get("dailyMinutes"), 45.0, 5.0, 960.0)
    break_every_min = _safe_float(payload.get("breakEveryMinutes"), 25.0, 0.0, 240.0)
    break_dur_min = _safe_float(payload.get("breakDurationMinutes"), 5.0, 0.0, 60.0)
    current_speed = _safe_float(payload.get("currentSpeed"), 1.5, 0.25, 20.0)

    if total_minutes <= 0:
        return {"ok": False, "error": "Enter a total video or course duration greater than 0 minutes."}

    exact_required_speed = (total_minutes / target_budget_min) if target_budget_min > 0 else current_speed
    exceeds_velox_max = exact_required_speed > 20.0
    recommended_speed = max(0.25, min(20.0, exact_required_speed))

    total_sec = total_minutes * 60.0
    effective_minutes = total_minutes / recommended_speed
    saved_minutes = total_minutes - effective_minutes

    # Account for breaks when planning daily watch sessions
    def _with_breaks(watch_min: float) -> float:
        if break_every_min <= 0 or break_dur_min <= 0 or watch_min <= break_every_min:
            return watch_min
        breaks = max(0, math.ceil(watch_min / break_every_min) - 1)
        return watch_min + breaks * break_dur_min

    speed_matrix = []
    for spd in STANDARD_SPEEDS:
        real_min = total_minutes / spd
        days_needed = max(1, math.ceil(real_min / daily_minutes))
        speed_matrix.append(
            {
                "speed": spd,
                "realMinutes": round(real_min, 1),
                "realLabel": _format_duration_human(real_min * 60.0),
                "savedLabel": _format_duration_human(max(0.0, (total_minutes - real_min) * 60.0)),
                "daysAtDailyBudget": days_needed,
            }
        )

    schedule = []
    remaining_media_min = total_minutes
    start_date = dt.date.today()
    day_index = 0
    while remaining_media_min > 0.05 and day_index < MAX_SCHEDULE_DAYS:
        day_date = start_date + dt.timedelta(days=day_index)
        media_capacity = daily_minutes * current_speed
        chunk_media_min = min(remaining_media_min, media_capacity)
        chunk_real_min = chunk_media_min / current_speed
        total_with_breaks = _with_breaks(chunk_real_min)
        remaining_media_min = max(0.0, remaining_media_min - chunk_media_min)
        schedule.append(
            {
                "day": day_index + 1,
                "date": day_date.isoformat(),
                "weekday": WEEKDAYS[day_date.weekday()][:3],
                "mediaMinutes": round(chunk_media_min, 1),
                "watchMinutes": round(chunk_real_min, 1),
                "totalWithBreaksMinutes": round(total_with_breaks, 1),
                "remainingMediaMinutes": round(remaining_media_min, 1),
                "progressPct": round(((total_minutes - remaining_media_min) / total_minutes) * 100.0, 1),
            }
        )
        day_index += 1

    return {
        "ok": True,
        "pythonVersion": sys.version.split()[0],
        "totalDurationLabel": _format_duration_human(total_sec),
        "currentSpeed": round(current_speed, 2),
        "exactRequiredSpeed": round(exact_required_speed, 2),
        "recommendedSpeed": round(recommended_speed, 2),
        "exceedsVeloxMax": exceeds_velox_max,
        "effectiveWatchMinutes": round(effective_minutes, 1),
        "effectiveWatchLabel": _format_duration_human(effective_minutes * 60.0),
        "timeSavedMinutes": round(saved_minutes, 1),
        "timeSavedLabel": _format_duration_human(abs(saved_minutes) * 60.0),
        "totalDaysAtCurrentSpeed": len(schedule),
        "projectedFinishDate": schedule[-1]["date"] if schedule else start_date.isoformat(),
        "scheduleTruncated": remaining_media_min > 0.05,
        "speedMatrix": speed_matrix,
        "schedule": schedule[:30],
    }


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stdin.reconfigure(encoding="utf-8")
    except AttributeError:
        pass

    try:
        raw = sys.stdin.read(140_000)
        if not raw.strip():
            print(json.dumps({"ok": False, "error": "Empty request payload."}))
            return 0
        payload = json.loads(raw)
        if not isinstance(payload, dict):
            print(json.dumps({"ok": False, "error": "Invalid JSON object payload."}))
            return 0
    except json.JSONDecodeError:
        print(json.dumps({"ok": False, "error": "Malformed JSON payload."}))
        return 0

    action = _safe_text(payload.get("action"), 40)
    if action == "capabilities":
        result = _handle_capabilities()
    elif action == "analyze_history":
        result = _handle_analyze_history(payload)
    elif action == "parse_subtitles":
        result = _handle_parse_subtitles(payload)
    elif action == "plan_pacing":
        result = _handle_plan_pacing(payload)
    else:
        result = {"ok": False, "error": f"Unsupported action: {action or 'none'}"}

    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
