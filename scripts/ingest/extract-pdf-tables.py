#!/usr/bin/env python3
"""
Zero-dependency Public Accounts PDF table extractor for CanadaSpends.

Uses `pdftotext -layout` to scan Canadian provincial, territorial, municipal, or
federal Public Accounts PDFs for Statement of Operations, Revenue, Expense, and
Financial Position / Debt tables, then outputs structured JSON or Markdown slices.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Set, Tuple

# Bilingual (English / French) section scoring patterns
CATEGORY_PATTERNS: Dict[str, List[Tuple[re.Pattern[str], int]]] = {
    "operations": [
        (re.compile(r"\bconsolidated\s+statement\s+of\s+operations\b", re.I), 8),
        (re.compile(r"\bstatement\s+of\s+operations\b", re.I), 7),
        (re.compile(r"\bétat\s+consolidé\s+des\s+résultats\b", re.I), 8),
        (re.compile(r"\bétat\s+des\s+résultats\b", re.I), 7),
        (re.compile(r"\bannual\s+(surplus|deficit)\b", re.I), 4),
        (re.compile(r"\b(surplus|deficit)\s*\(\s*(deficit|surplus)\s*\)", re.I), 4),
        (re.compile(r"\bexcédent\s*\(\s*déficit\s*\)", re.I), 4),
        (re.compile(r"\btotal\s+revenues?\b", re.I), 3),
        (re.compile(r"\btotal\s+expenses?\b", re.I), 3),
        (re.compile(r"\brevenus?\s+totaux\b", re.I), 3),
        (re.compile(r"\bdépenses?\s+totales?\b|\bcharges?\s+totales?\b", re.I), 3),
    ],
    "revenue": [
        (re.compile(r"\bschedule\s+of\s+revenues?\b", re.I), 7),
        (re.compile(r"\brevenues?\s+by\s+source\b", re.I), 7),
        (re.compile(r"\brevenus?\s+par\s+source\b|\btableau\s+des\s+revenus\b", re.I), 7),
        (re.compile(r"\bpersonal\s+income\s+tax", re.I), 3),
        (re.compile(r"\bcorporate\s+income\s+tax", re.I), 3),
        (re.compile(r"\bimpôt\s+sur\s+le\s+revenu\b", re.I), 3),
        (re.compile(r"\bfederal\s+transfers?\b|\btransfers?\s+from\s+government\s+of\s+canada\b", re.I), 3),
        (re.compile(r"\btransferts?\s+fédéraux\b", re.I), 3),
        (re.compile(r"\bproperty\s+tax", re.I), 3),
        (re.compile(r"\btaxes?\s+foncières?\b", re.I), 3),
        (re.compile(r"\bcanada\s+health\s+transfer\b|\bequalization\b", re.I), 2),
    ],
    "expense": [
        (re.compile(r"\bexpenses?\s+by\s+(ministry|department|function|segment|sector|object)\b", re.I), 7),
        (re.compile(r"\bschedule\s+of\s+expenses?\b", re.I), 7),
        (re.compile(r"\b(dépenses|charges)\s+par\s+(ministère|portefeuille|fonction|secteur)\b", re.I), 7),
        (re.compile(r"\bministry\s+of\s+health\b|\bhealth\s+and\s+wellness\b|\bsanté\s+et\s+services\s+sociaux\b", re.I), 3),
        (re.compile(r"\bministry\s+of\s+education\b|\beducation\s+and\s+early\b|\béducation\b", re.I), 2),
        (re.compile(r"\bpublic\s+debt\s+charges?\b|\bdebt\s+servicing\b|\bservice\s+de\s+la\s+dette\b", re.I), 3),
        (re.compile(r"\bconsolidated\s+revenue\s+fund\b", re.I), 3),
        (re.compile(r"\bgeneral\s+government\b|\bprotection\s+of\s+persons\b", re.I), 2),
    ],
    "debt": [
        (re.compile(r"\bstatement\s+of\s+financial\s+position\b", re.I), 7),
        (re.compile(r"\bétat\s+(consolidé\s+)?de\s+la\s+situation\s+financière\b", re.I), 7),
        (re.compile(r"\bnet\s+debt\b|\bdette\s+nette\b", re.I), 4),
        (re.compile(r"\baccumulated\s+(deficit|surplus)\b|\bdéficit\s+accumulé\b", re.I), 3),
        (re.compile(r"\blong[- ]term\s+debt\b|\btotal\s+debt\b|\bdette\s+brute\b", re.I), 3),
    ],
}

UNIT_PATTERNS: List[Tuple[re.Pattern[str], str]] = [
    (re.compile(r"\(\s*(?:in\s+)?(?:\$\s*)?billions(?:\s+of\s+dollars)?\s*\)", re.I), "billions"),
    (re.compile(r"\(\s*en\s+milliards\s+de\s+dollars\s*\)", re.I), "billions"),
    (re.compile(r"\(\s*(?:in\s+)?(?:\$\s*)?millions(?:\s+of\s+dollars)?\s*\)", re.I), "millions"),
    (re.compile(r"\(\s*en\s+millions\s+de\s+dollars\s*\)", re.I), "millions"),
    (re.compile(r"\b(?:in\s+)?millions\s+of\s+dollars\b|\$\s*millions\b", re.I), "millions"),
    (re.compile(r"\(\s*(?:in\s+)?(?:\$\s*)?thousands(?:\s+of\s+dollars)?\s*\)", re.I), "thousands"),
    (re.compile(r"\(\s*en\s+milliers\s+de\s+dollars\s*\)", re.I), "thousands"),
    (re.compile(r"\(\s*\$?\s*000(?:'?s)?\s*\)|\bin\s+thousands\s+of\s+dollars\b|\$\s*thousands\b", re.I), "thousands"),
    (re.compile(r"\(\s*(?:in\s+)?dollars\s*\)", re.I), "dollars"),
]

# Matches English or French accounting numeric tokens:
#   e.g. "12,345", "$12,345.67", "(1,234)", "12 345", "12 345,6", "(1 234)", "-"
NUMERIC_TOKEN_RE = re.compile(
    r"^(?:\$\s*)?(?:\(\s*)?-?"
    r"(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,3}(?: \d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)"
    r"(?:\s*\$)?(?:\s*\))?$|^[-–—]$"
)

TOTAL_ROW_RE = re.compile(
    r"^(?:total|sub[- ]?total|net\s+|annual\s+(?:surplus|deficit)|"
    r"operating\s+(?:surplus|deficit)|excess\s+of|surplus\s*\(|deficit\s*\(|"
    r"sous[- ]?total|revenus?\s+totaux|dépenses?\s+totales?|charges?\s+totales?|"
    r"excédent|déficit|dette\s+nette)",
    re.I,
)

HEADER_YEAR_RE = re.compile(r"\b20\d{2}(?:\s*[-/]\s*\d{2,4})?\b|\b(?:actual|budget|restated|réel|budgeté)\b", re.I)


@dataclass
class ExtractedRow:
    lineNumber: int
    indent: int
    label: str
    values: List[Optional[float]]
    rawValues: List[str]
    isTotal: bool


@dataclass
class PageSlice:
    page: int
    score: int
    categories: List[str]
    unit: Optional[str]
    headers: List[str]
    rowCount: int
    rows: List[ExtractedRow]
    rawText: Optional[str] = None


def parse_page_spec(spec: str) -> Set[int]:
    pages: Set[int] = set()
    for part in spec.split(","):
        chunk = part.strip()
        if not chunk:
            continue
        if "-" in chunk:
            bounds = chunk.split("-", 1)
            start, end = int(bounds[0]), int(bounds[1])
            if start > end or start < 1:
                raise ValueError(f"Invalid page range: {chunk}")
            pages.update(range(start, end + 1))
        else:
            p = int(chunk)
            if p < 1:
                raise ValueError(f"Invalid page number: {chunk}")
            pages.add(p)
    return pages


def extract_layout_text(pdf_path: Path) -> str:
    pdftotext = shutil.which("pdftotext")
    if not pdftotext:
        raise RuntimeError(
            "pdftotext not found on PATH. Install poppler-utils (expected at /usr/bin/pdftotext)."
        )
    proc = subprocess.run(
        [pdftotext, "-layout", str(pdf_path), "-"],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"pdftotext failed ({proc.returncode}): {proc.stderr.strip()}")
    return proc.stdout


def detect_unit(text: str) -> Optional[str]:
    for pattern, unit in UNIT_PATTERNS:
        if pattern.search(text):
            return unit
    return None


def parse_number_token(token: str) -> Optional[float]:
    cleaned = token.strip()
    if cleaned in ("-", "–", "—"):
        return None
    negative = False
    if cleaned.startswith("(") and cleaned.endswith(")"):
        negative = True
        cleaned = cleaned[1:-1].strip()
    cleaned = cleaned.replace("$", "").strip()
    # Handle French decimal comma (e.g. "12 345,6" or "45,2") vs English thousand commas ("12,345.6")
    if " " in cleaned:
        cleaned = cleaned.replace(" ", "").replace(",", ".")
    elif re.fullmatch(r"-?\d+,\d{1,2}", cleaned):
        cleaned = cleaned.replace(",", ".")
    else:
        cleaned = cleaned.replace(",", "")
    if cleaned.startswith("-"):
        negative = not negative
        cleaned = cleaned[1:]
    val = float(cleaned)
    return -val if negative and val != 0 else val


def split_row_columns(line: str) -> Optional[Tuple[int, str, List[str]]]:
    """Split a layout-preserved line into (indent, label, numeric_tokens) if it looks like a table row."""
    stripped = line.rstrip()
    if not stripped:
        return None
    indent = len(stripped) - len(stripped.lstrip(" "))
    # Split on 2+ spaces (standard pdftotext -layout column separation)
    chunks = [c.strip() for c in re.split(r"\s{2,}", stripped.strip()) if c.strip()]
    if len(chunks) < 2:
        return None

    # Walk backwards from the right while chunks look like numeric/dash cells
    numeric_tokens: List[str] = []
    idx = len(chunks) - 1
    while idx >= 1:
        cell = chunks[idx]
        # Handle occasional "$ 12,345" or "12,345  67,890" where single spaces separate short columns
        if NUMERIC_TOKEN_RE.match(cell):
            numeric_tokens.append(cell)
            idx -= 1
        elif cell == "$":
            idx -= 1
        else:
            break

    if not numeric_tokens:
        return None

    numeric_tokens.reverse()
    # Ignore pure dash lines or footnote-only lines where no actual number exists
    has_real_number = any(t not in ("-", "–", "—") for t in numeric_tokens)
    if not has_real_number:
        return None

    label = " ".join(chunks[: idx + 1]).strip()
    # Strip trailing dot leaders ("Health ........") and footnote markers like "(Note 12)"
    label = re.sub(r"[\.\s]{3,}$", "", label).strip()
    if not label or re.fullmatch(r"[\d\s\.,\-$()%]+", label):
        return None
    # Skip standalone page numbers / dates / table of contents lines with huge dot leaders
    if re.search(r"\.{5,}", stripped):
        return None

    return indent, label, numeric_tokens


def extract_rows_from_page(page_text: str) -> Tuple[List[str], List[ExtractedRow]]:
    lines = page_text.splitlines()
    rows: List[ExtractedRow] = []
    headers: List[str] = []
    first_row_line: Optional[int] = None

    for line_idx, raw_line in enumerate(lines, start=1):
        parsed = split_row_columns(raw_line)
        if not parsed:
            continue
        indent, label, raw_tokens = parsed
        values: List[Optional[float]] = []
        valid = True
        for tok in raw_tokens:
            try:
                values.append(parse_number_token(tok))
            except ValueError:
                valid = False
                break
        if not valid:
            continue

        if first_row_line is None:
            first_row_line = line_idx

        rows.append(
            ExtractedRow(
                lineNumber=line_idx,
                indent=indent,
                label=label,
                values=values,
                rawValues=raw_tokens,
                isTotal=bool(TOTAL_ROW_RE.search(label)),
            )
        )

    # Capture compact column header lines just above the first numeric row
    if first_row_line is not None:
        window_start = max(1, first_row_line - 8)
        for line_idx in range(window_start, first_row_line):
            candidate = lines[line_idx - 1].strip()
            if not candidate:
                continue
            if HEADER_YEAR_RE.search(candidate) or detect_unit(candidate):
                headers.append(re.sub(r"\s{2,}", " | ", candidate))

    return headers, rows


def score_page(
    page_text: str,
    rows: Sequence[ExtractedRow],
    category_filter: str,
) -> Tuple[int, List[str]]:
    category_scores: Dict[str, int] = {}
    for cat, patterns in CATEGORY_PATTERNS.items():
        cat_score = 0
        for regex, weight in patterns:
            if regex.search(page_text):
                cat_score += weight
        if cat_score > 0:
            category_scores[cat] = cat_score

    if category_filter != "all" and category_filter not in category_scores:
        return 0, []

    base_score = (
        category_scores[category_filter]
        if category_filter != "all"
        else sum(category_scores.values())
    )

    # Boost pages with substantive numeric tables and total rows
    if len(rows) >= 5:
        base_score += 3
    elif len(rows) >= 2:
        base_score += 1
    if any(r.isTotal for r in rows):
        base_score += 2
    if detect_unit(page_text):
        base_score += 2

    matched_categories = sorted(
        category_scores.keys(),
        key=lambda k: (-category_scores[k], k),
    )
    return base_score, matched_categories


def analyze_pages(
    full_text: str,
    selected_pages: Optional[Set[int]] = None,
    category_filter: str = "all",
    min_score: int = 3,
    top: int = 20,
    include_raw: bool = False,
) -> Tuple[int, Optional[str], List[PageSlice]]:
    raw_pages = full_text.split("\f")
    # Drop trailing empty slice after final form-feed
    if raw_pages and not raw_pages[-1].strip():
        raw_pages.pop()

    total_pages = len(raw_pages)
    global_unit = detect_unit(full_text[:40000])
    candidates: List[PageSlice] = []

    for page_num, page_text in enumerate(raw_pages, start=1):
        if selected_pages is not None and page_num not in selected_pages:
            continue
        if not page_text.strip():
            continue

        headers, rows = extract_rows_from_page(page_text)
        if not rows:
            continue

        score, categories = score_page(page_text, rows, category_filter)
        if selected_pages is None and score < min_score:
            continue
        if category_filter != "all" and category_filter not in categories:
            continue

        page_unit = detect_unit(page_text) or global_unit
        candidates.append(
            PageSlice(
                page=page_num,
                score=score,
                categories=categories,
                unit=page_unit,
                headers=headers,
                rowCount=len(rows),
                rows=rows,
                rawText=page_text if include_raw else None,
            )
        )

    candidates.sort(key=lambda s: (-s.score, s.page))
    if top > 0 and len(candidates) > top:
        candidates = candidates[:top]
    # Present selected top pages in natural document page order for easy reading
    candidates.sort(key=lambda s: s.page)

    return total_pages, global_unit, candidates


def format_markdown(
    source_path: str,
    total_pages: int,
    global_unit: Optional[str],
    slices: Sequence[PageSlice],
) -> str:
    lines: List[str] = [
        f"# Public Accounts PDF Extraction: `{Path(source_path).name}`",
        "",
        f"- **Source:** `{source_path}`",
        f"- **Total Pages:** {total_pages}",
        f"- **Matched Candidate Pages:** {len(slices)}",
        f"- **Default Detected Unit:** {global_unit or 'unknown'}",
        "",
    ]

    if not slices:
        lines.append("_No matching financial statement tables found. Try lowering `--min-score` or passing `--pages`._")
        return "\n".join(lines) + "\n"

    lines.extend(
        [
            "## Candidate Pages Summary",
            "",
            "| Page | Score | Categories | Unit | Rows |",
            "| ---: | ---: | --- | --- | ---: |",
        ]
    )
    for s in slices:
        cats = ", ".join(s.categories) if s.categories else "table"
        lines.append(
            f"| {s.page} | {s.score} | {cats} | {s.unit or 'unknown'} | {s.rowCount} |"
        )
    lines.append("")

    for s in slices:
        cats = ", ".join(s.categories) if s.categories else "table"
        lines.append(f"## Page {s.page} (score {s.score} — {cats})")
        lines.append("")
        if s.unit:
            lines.append(f"- **Detected Unit:** `{s.unit}`")
        if s.headers:
            lines.append("- **Header Context:**")
            for h in s.headers:
                lines.append(f"  - `{h}`")
        lines.append("")

        max_cols = max((len(r.rawValues) for r in s.rows), default=1)
        col_headers = " | ".join(f"Col {i}" for i in range(1, max_cols + 1))
        col_align = " | ".join("---:" for _ in range(max_cols))
        lines.append(f"| Line | Label | {col_headers} |")
        lines.append(f"| ---: | --- | {col_align} |")

        for r in s.rows:
            prefix = "  " * min(r.indent // 2, 4)
            label_escaped = r.label.replace("|", "\\|")
            label_cell = f"**{prefix}{label_escaped}**" if r.isTotal else f"{prefix}{label_escaped}"
            padded_vals = list(r.rawValues) + [""] * (max_cols - len(r.rawValues))
            val_cells = " | ".join(v.replace("|", "\\|") for v in padded_vals)
            lines.append(f"| {r.lineNumber} | {label_cell} | {val_cells} |")

        lines.append("")

        if s.rawText is not None:
            lines.append("<details><summary>Raw layout slice</summary>")
            lines.append("")
            lines.append("```text")
            lines.append(s.rawText.rstrip())
            lines.append("```")
            lines.append("")
            lines.append("</details>")
            lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def format_json(
    source_path: str,
    total_pages: int,
    global_unit: Optional[str],
    slices: Sequence[PageSlice],
) -> str:
    payload = {
        "source": source_path,
        "totalPages": total_pages,
        "matchedPages": len(slices),
        "defaultUnit": global_unit,
        "pages": [
            {
                k: v
                for k, v in asdict(s).items()
                if not (k == "rawText" and v is None)
            }
            for s in slices
        ],
    }
    return json.dumps(payload, indent=2, ensure_ascii=False) + "\n"


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Scan a Public Accounts PDF using pdftotext -layout and extract candidate financial tables.",
    )
    parser.add_argument(
        "input_path",
        help="Path to a Public Accounts PDF (or pre-extracted layout text file with --text)",
    )
    parser.add_argument(
        "--format",
        choices=("markdown", "json"),
        default="markdown",
        help="Output format (default: markdown)",
    )
    parser.add_argument(
        "-o",
        "--output",
        help="Write output to file instead of stdout",
    )
    parser.add_argument(
        "--category",
        choices=("all", "operations", "revenue", "expense", "debt"),
        default="all",
        help="Filter candidate pages by financial statement section (default: all)",
    )
    parser.add_argument(
        "--pages",
        help="Optional 1-indexed page selection, e.g. '10-25,40'",
    )
    parser.add_argument(
        "--top",
        type=int,
        default=20,
        help="Maximum candidate pages to output, 0 for all (default: 20)",
    )
    parser.add_argument(
        "--min-score",
        type=int,
        default=3,
        help="Minimum relevance score when --pages is not given (default: 3)",
    )
    parser.add_argument(
        "--include-raw",
        action="store_true",
        help="Include raw pdftotext -layout slice for each matched page",
    )
    parser.add_argument(
        "--text",
        action="store_true",
        help="Treat input_path as pre-extracted layout text instead of running pdftotext",
    )
    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = build_arg_parser()
    args = parser.parse_args(argv)

    input_path = Path(args.input_path)
    if not input_path.exists():
        print(f"Error: File not found: {input_path}", file=sys.stderr)
        return 1

    selected_pages: Optional[Set[int]] = None
    if args.pages:
        try:
            selected_pages = parse_page_spec(args.pages)
        except ValueError as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 2

    try:
        if args.text:
            full_text = input_path.read_text(encoding="utf-8", errors="replace")
        else:
            full_text = extract_layout_text(input_path)
    except RuntimeError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    total_pages, global_unit, slices = analyze_pages(
        full_text=full_text,
        selected_pages=selected_pages,
        category_filter=args.category,
        min_score=args.min_score,
        top=args.top,
        include_raw=args.include_raw,
    )

    if args.format == "json":
        rendered = format_json(str(input_path), total_pages, global_unit, slices)
    else:
        rendered = format_markdown(str(input_path), total_pages, global_unit, slices)

    if args.output:
        out_path = Path(args.output)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(rendered, encoding="utf-8")
    else:
        sys.stdout.write(rendered)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
