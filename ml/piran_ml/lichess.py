"""Streaming importer & quality filter for Lichess Evaluations JSONL records."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Iterator


@dataclass(frozen=True)
class LichessEvalRecord:
    fen: str
    white_cp: int
    mate: int | None
    depth: int
    knodes: int
    pv: list[str]


def _select_best_eval(raw_evals: list[dict]) -> dict | None:
    if not raw_evals:
        return None
    return max(
        raw_evals,
        key=lambda e: (int(e.get("depth", 0)), int(e.get("knodes", 0))),
    )


def iter_lichess_evals(
    path: str | Path,
    min_depth: int = 18,
    min_knodes: int = 500,
    max_records: int | None = None,
) -> Iterator[LichessEvalRecord]:
    """Streams Lichess evaluation JSONL rows filtered by depth, node count, and unique FEN."""
    seen_fens: set[str] = set()
    emitted = 0

    with Path(path).open("r", encoding="utf-8") as f:
        for raw in f:
            stripped = raw.strip()
            if not stripped:
                continue
            try:
                obj = json.loads(stripped)
            except Exception:
                continue

            fen = str(obj.get("fen", "")).strip()
            if not fen or fen in seen_fens:
                continue

            best_eval = _select_best_eval(obj.get("evals") or [])
            if not best_eval:
                continue

            depth = int(best_eval.get("depth", 0))
            knodes = int(best_eval.get("knodes", 0))
            if depth < min_depth or knodes < min_knodes:
                continue

            pvs = best_eval.get("pvs") or []
            if not pvs:
                continue
            top_pv = pvs[0]

            mate_val = top_pv.get("mate")
            cp_val = top_pv.get("cp")
            if mate_val is not None:
                mate = int(mate_val)
                white_cp = 10000 if mate > 0 else -10000
            elif cp_val is not None:
                mate = None
                white_cp = max(-10000, min(10000, int(cp_val)))
            else:
                continue

            line_moves = str(top_pv.get("line", "")).split()
            seen_fens.add(fen)
            emitted += 1
            yield LichessEvalRecord(
                fen=fen,
                white_cp=white_cp,
                mate=mate,
                depth=depth,
                knodes=knodes,
                pv=line_moves,
            )
            if max_records is not None and emitted >= max_records:
                return


def export_filtered_evals_jsonl(
    src_path: str | Path,
    dst_path: str | Path,
    min_depth: int = 18,
    min_knodes: int = 500,
    max_records: int | None = None,
) -> int:
    out_path = Path(dst_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    count = 0
    with out_path.open("w", encoding="utf-8") as out_f:
        for rec in iter_lichess_evals(
            src_path, min_depth=min_depth, min_knodes=min_knodes, max_records=max_records
        ):
            out_f.write(
                json.dumps(
                    {
                        "fen": rec.fen,
                        "white_cp": rec.white_cp,
                        "mate": rec.mate,
                        "depth": rec.depth,
                        "knodes": rec.knodes,
                        "pv": rec.pv,
                    }
                )
                + "\n"
            )
            count += 1
    return count
