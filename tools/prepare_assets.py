#!/usr/bin/env python3
"""Build the demo page's data files and media from the InstaGen research archive.

Every number the page shows comes from here, so it can be traced back to a run:

  assets/data/gallery.json   per-video metrics for the comparison videos
  assets/data/results.json   tables and curves for the charts
  assets/video/<prompt>/     the videos (copied byte for byte) and their posters

Run it from the repository root:

    python tools/prepare_assets.py --research-root /path/to/research/instagen

It needs numpy and opencv-python (to read poster frames from the videos).

The PSNR shown for each video is the one measured on the raw frames during the run. A PSNR
recomputed from the saved MP4s is lower for the most faithful videos (by up to 2.5 dB here),
because MP4 compression adds its own noise to both videos and that noise dominates when a
video is very close to the dense one.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import shutil
from pathlib import Path

import cv2
import numpy as np

# --------------------------------------------------------------------------------------
# What goes on the page
# --------------------------------------------------------------------------------------

# Prompts shown in the video comparison (the 22-prompt VBench set used in the paper).
GALLERY_PROMPTS = [13, 2, 7, 12, 1, 18, 22]

# key on the page -> (arm in the runner's ledger, label, short description)
GALLERY_METHODS = [
    ("dense", "dense", "Full attention", "Dense attention at every step: the reference video."),
    ("svg", "svg1_ours", "SVG", "Static spatial or temporal pattern per head, 25% dense steps."),
    ("svg2", "svg2_paper_direct_p095", "SVG2", "k-means clusters kept up to top-p 0.95, 30% dense steps."),
    ("ear", "svgear_ours", "SVG-EAR", "SVG2 plus a centroid estimate for skipped clusters, 20% dense steps."),
    ("svoo", "svoo_ours_q256k1024_w20", "SVOO", "Co-clustered queries and keys with a top-p rule, 20% dense steps."),
    ("rect", "rectified_ours", "Rectified SpaAttn", "Fixed 128-token blocks with a pooled correction."),
    ("instagen", "instagen_is_q300k1000_e16s16", "InstaGen", "16% exact + 16% importance-sampled keys, no dense steps."),
    ("instagen_svoo", "instagen_is_svoo_q256k1024_e16s16", "InstaGen + SVOO", "InstaGen on SVOO's clusters, 16% + 16%, no dense steps."),
]

DIMENSIONS = {
    1: "appearance style", 2: "appearance style", 3: "color", 4: "color", 5: "human action",
    6: "human action", 7: "multiple objects", 8: "multiple objects", 9: "object class",
    10: "object class", 11: "overall consistency", 12: "overall consistency", 13: "scene",
    14: "scene", 15: "spatial relationship", 16: "spatial relationship",
    17: "subject consistency", 18: "subject consistency", 19: "temporal flickering",
    20: "temporal flickering", 21: "temporal style", 22: "temporal style",
}

# Table 1 of the paper (arXiv 2611.08610): Wan2.1-T2V, 720p, 81 frames, 50 steps, 22 VBench
# prompts, one H100. PSNR/SSIM/LPIPS against the dense video from the same seed; density counts
# dense warm-up calls as full attention; speedup is end-to-end wall clock against dense.
PAPER_TABLE1 = {
    "wan-1.3b": [
        # method, sampler, budget, warmup, psnr, ssim, lpips, density %, speedup
        ("SVG", None, None, True, 23.62, 0.794, 0.214, 49.85, 1.47),
        ("SVG2", None, None, True, 26.11, 0.834, 0.122, 48.92, 1.65),
        ("SVG-EAR", None, None, True, 28.29, 0.910, 0.064, 34.87, 1.63),
        ("InstaGen", "uniform", "8+8", True, 27.12, 0.856, 0.093, 41.20, 1.76),
        ("InstaGen", "uniform", "16+16", False, 26.54, 0.876, 0.088, 32.00, 1.68),
        ("InstaGen", "uniform", "16+16", True, 28.98, 0.906, 0.057, 52.40, 1.49),
        ("InstaGen", "importance", "8+8", True, 27.69, 0.869, 0.071, 41.20, 1.72),
        ("InstaGen", "importance", "16+16", False, 27.72, 0.891, 0.061, 32.00, 1.63),
        ("InstaGen", "importance", "16+16", True, 29.39, 0.906, 0.053, 52.40, 1.46),
    ],
    "wan-14b": [
        ("SVG", None, None, True, 21.01, 0.742, 0.202, 51.11, 1.41),
        ("SVG2", None, None, True, 22.38, 0.749, 0.167, 53.34, 1.53),
        ("SVG-EAR", None, None, True, 23.55, 0.827, 0.126, 42.19, 1.48),
        ("InstaGen", "uniform", "8+8", True, 22.91, 0.771, 0.136, 42.67, 1.67),
        ("InstaGen", "uniform", "16+16", False, 19.10, 0.664, 0.237, 32.00, 1.63),
        ("InstaGen", "uniform", "16+16", True, 23.55, 0.796, 0.122, 53.59, 1.45),
        ("InstaGen", "importance", "8+8", True, 24.61, 0.871, 0.083, 42.67, 1.65),
        ("InstaGen", "importance", "16+16", False, 21.84, 0.811, 0.138, 32.00, 1.58),
        ("InstaGen", "importance", "16+16", True, 25.50, 0.887, 0.072, 53.59, 1.42),
    ],
}

# HunyuanVideo 1.0, run by the team on a Hopper GPU (rebuttal, Nov 2026).
HUNYUAN = [
    # base, base psnr/lpips/ssim/density, instagen label, instagen psnr/lpips/ssim/density
    ("SVG-EAR", 34.75, 0.030, 0.965, 40.1, "InstaGen 12+12, SVG-EAR's warm-up", 38.29, 0.013, 0.983, 41.2),
    ("SVOO", 26.82, 0.101, 0.886, 33.6, "InstaGen + SVOO 13+13, SVOO's warm-up and floor", 35.42, 0.024, 0.973, 40.8),
    ("Rectified SpaAttn", 17.91, 0.372, 0.653, 20.5, "InstaGen 10+10", 27.96, 0.086, 0.906, 20.0),
]
HUNYUAN_NO_WARMUP = [
    ("InstaGen 16+16, no warm-up", 30.85, 0.061, 0.926, 32.0),
    ("InstaGen + SVOO 16+16, no warm-up", 29.53, 0.069, 0.915, 32.0),
]

# 100 prompts (the 22 + 78 drawn at random from VBench's lists), Wan2.1-1.3B, no warm-up.
HUNDRED_PROMPTS = {
    "instagen": {"psnr": 29.05, "density": 32.0},
    "svg_ear": {"psnr": 28.41, "density": 35.4},
    "wins": {"psnr": 61, "ssim": 65, "lpips": 73, "of": 100},
    "vbench_quality": {"instagen": 80.92, "dense": 80.88},
}


# --------------------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------------------

def read_csv(path: Path) -> list[dict]:
    with open(path, newline="") as fh:
        return list(csv.DictReader(fh))


def num(x: str | None, nd: int = 4) -> float | None:
    if x in (None, "", "nan"):
        return None
    v = float(x)
    return None if math.isnan(v) else round(v, nd)


def read_frame(path: Path, idx: int = 0) -> tuple[np.ndarray, int]:
    """One decoded frame and the clip's frame count."""
    cap = cv2.VideoCapture(str(path))
    count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
    ok, fr = cap.read()
    cap.release()
    if not ok:
        raise RuntimeError(f"cannot read frame {idx} of {path}")
    return fr, count


_CONTAINERS = {b"moov", b"trak", b"mdia", b"minf", b"stbl", b"dinf", b"edts", b"mvex", b"udta"}


def _boxes(buf: bytes | bytearray, start: int, end: int):
    pos = start
    while pos + 8 <= end:
        size = int.from_bytes(buf[pos:pos + 4], "big")
        typ = bytes(buf[pos + 4:pos + 8])
        head = 8
        if size == 1:
            size = int.from_bytes(buf[pos + 8:pos + 16], "big")
            head = 16
        elif size == 0:
            size = end - pos
        if size < head:
            break
        yield typ, pos, head, size
        pos += size


def _shift_chunk_offsets(moov: bytearray, start: int, end: int, delta: int) -> None:
    for typ, pos, head, size in _boxes(moov, start, end):
        body = pos + head
        if typ in _CONTAINERS:
            _shift_chunk_offsets(moov, body, pos + size, delta)
        elif typ in (b"stco", b"co64"):
            count = int.from_bytes(moov[body + 4:body + 8], "big")
            width = 4 if typ == b"stco" else 8
            at = body + 8
            for _ in range(count):
                off = int.from_bytes(moov[at:at + width], "big") + delta
                moov[at:at + width] = off.to_bytes(width, "big")
                at += width


def faststart(path: Path) -> bool:
    """Moves the 'moov' index in front of the media data so browsers can start playing
    before the whole file has arrived. A remux only: the coded frames are not touched."""
    data = path.read_bytes()
    top = list(_boxes(data, 0, len(data)))
    kinds = [t for t, *_ in top]
    if b"moov" not in kinds or b"mdat" not in kinds or kinds.index(b"moov") < kinds.index(b"mdat"):
        return False
    _, mpos, _, msize = next(b for b in top if b[0] == b"moov")
    moov = bytearray(data[mpos:mpos + msize])
    _shift_chunk_offsets(moov, 8, len(moov), msize)
    out = bytearray()
    for typ, pos, head, size in top:
        if typ == b"moov":
            continue
        if typ == b"mdat":
            out += moov
        out += data[pos:pos + size]
    path.write_bytes(bytes(out))
    return True


def write_poster(frame: np.ndarray, out: Path, width: int, quality: int = 82) -> None:
    h, w = frame.shape[:2]
    frame = cv2.resize(frame, (width, round(h * width / w)), interpolation=cv2.INTER_AREA)
    cv2.imwrite(str(out), frame, [cv2.IMWRITE_JPEG_QUALITY, quality])


# --------------------------------------------------------------------------------------
# Builders
# --------------------------------------------------------------------------------------

def build_gallery(root: Path, out: Path, copy_media: bool) -> dict:
    runs = root / "07_Archives/infolab_2026-11-12/results/dog_all_d22p/wan-1.3b"
    prompts = []
    for pid in GALLERY_PROMPTS:
        folder = runs / f"set{pid}" / "vsvg-dog+sm80"
        ledger = {r["arm"]: r for r in read_csv(folder / "ledger.csv")}
        dense = ledger["dense"]
        key = f"d22-{pid:02d}"
        vdir = out / "assets/video" / key
        vdir.mkdir(parents=True, exist_ok=True)
        thumb, n_frames = read_frame(folder / dense["video"], 40)
        entry = {
            "id": key,
            "prompt": dense["prompt_id"],
            "dimension": DIMENSIONS[pid],
            "frames": n_frames,
            "fps": 16,
            "thumb": f"assets/video/{key}/thumb.jpg",
            "methods": [],
        }
        if copy_media:
            write_poster(thumb, vdir / "thumb.jpg", 320, 80)
        for mkey, arm, label, desc in GALLERY_METHODS:
            row = ledger[arm]
            src = folder / row["video"]
            dst = vdir / f"{mkey}.mp4"
            if copy_media:
                shutil.copy2(src, dst)
                faststart(dst)
                write_poster(read_frame(src, 0)[0], vdir / f"{mkey}.jpg", 640, 78)
            item = {
                "key": mkey,
                "label": label,
                "description": desc,
                "video": f"assets/video/{key}/{mkey}.mp4",
                "poster": f"assets/video/{key}/{mkey}.jpg",
                "density": num(row["density"], 4),
                "gen_seconds": num(row["gen_seconds"], 1),
                "gpu": row["gpu"],
            }
            if mkey != "dense":
                warm = int(row["warmup_calls"] or 0)
                sparse = int(row["sparse_calls"] or 0)
                item.update({
                    "psnr": num(row["psnr"], 2),
                    "ssim": num(row["ssim"], 3),
                    "lpips": num(row["lpips"], 3),
                    "dense_call_share": round(warm / max(warm + sparse, 1), 3),
                })
            entry["methods"].append(item)
        prompts.append(entry)
        print(f"  {key}: {len(entry['methods'])} videos")
    return {
        "setting": "Wan2.1-T2V-1.3B, 720p, 81 frames, 50 steps, seed 0; all methods in one runner on "
                   "one NVIDIA RTX A6000, every video compared with the dense video in its row.",
        "prompts": prompts,
    }


def build_error_density(root: Path) -> dict:
    path = root / "07_Archives/infolab_nas_2026-10-01/analysis/results/error_density/wan-1.3b_d22-01_S25_B15_P0/summary.csv"
    keep = {"svg": "SVG", "svg2": "SVG2", "svg-ear": "SVG-EAR",
            "instagen-uniform": "InstaGen (uniform)", "instagen-importance": "InstaGen (importance)"}
    series = {}
    for r in read_csv(path):
        m = r["method"]
        if m not in keep:
            continue
        series.setdefault(m, {"key": m, "label": keep[m], "points": []})
        series[m]["points"].append({
            "density": num(r["density_pct"], 2),
            "error": float(r["err_fro_mean"]),
            "setting": r["value"],
        })
    for s in series.values():
        s["points"].sort(key=lambda p: p["density"])
    return {
        "setting": "One self-attention call of Wan2.1-T2V-1.3B (prompt d22-01, step 25, layer 15, all 12 "
                   "heads) replayed through each method; relative L2 error of the output against exact "
                   "attention, mean of 3 seeds.",
        "series": [series[k] for k in keep if k in series],
    }


def table_rows(path: Path, arms: dict) -> dict:
    rows = {r["arm"]: r for r in read_csv(path)}
    out = {}
    for arm, key in arms.items():
        r = rows[arm]
        out[key] = {"psnr": num(r["psnr"], 2), "ssim": num(r["ssim"], 3), "lpips": num(r["lpips"], 3),
                    "density": num(r["density_%"], 2)}
    return out


def build_plugin(root: Path) -> dict:
    dog = root / "07_Archives/infolab_2026-11-12/results/dog_all_d22p/wan-1.3b/table_22.csv"
    rect = root / "07_Archives/infolab_2026-11-12/results/rect_d22p/wan-1.3b/table_22.csv"
    a14 = root / "07_Archives/arjuna_2026-11-12/results/svoo_instagen_d22p/wan-14b/table_22.csv"
    d = table_rows(dog, {
        "svoo_ours_q256k1024_w20": "svoo",
        "instagen_is_svoo_q256k1024_w20_e8s8": "svoo_ig_warm",
        "instagen_is_svoo_q256k1024_e16s16": "svoo_ig_nowarm",
        "rectified_ours": "rect",
    })
    r = table_rows(rect, {
        "instagen_is_rect_q591k591_w10_e8s8": "rect_ig_warm",
        "instagen_is_rect_q591k591_e16s16": "rect_ig_nowarm",
    })
    k = table_rows(a14, {
        "svoo_ours_q256k1024_w20": "svoo",
        "instagen_is_svoo_q256k1024_w20_e8s8": "svoo_ig_warm",
        "instagen_is_svoo_q256k1024_w20_e16s16": "svoo_ig_warm16",
        "instagen_is_svoo_q256k1024_e16s16": "svoo_ig_nowarm",
    })
    svg2 = PAPER_TABLE1["wan-1.3b"][1]
    ig8 = PAPER_TABLE1["wan-1.3b"][6]
    ig16 = PAPER_TABLE1["wan-1.3b"][7]

    def m(psnr, ssim, lpips, dens):
        return {"psnr": psnr, "ssim": ssim, "lpips": lpips, "density": dens}

    pairs = [
        {"model": "Wan2.1-1.3B", "base": "SVG2", "source": "paper Table 1 (H100)",
         "base_row": m(svg2[4], svg2[5], svg2[6], svg2[7]),
         "with_warmup": m(ig8[4], ig8[5], ig8[6], ig8[7]), "with_warmup_label": "importance 8+8, SVG2's warm-up",
         "no_warmup": m(ig16[4], ig16[5], ig16[6], ig16[7]), "no_warmup_label": "importance 16+16, no warm-up"},
        {"model": "Wan2.1-1.3B", "base": "SVOO", "source": "our runner, RTX A6000",
         "base_row": d["svoo"],
         "with_warmup": d["svoo_ig_warm"], "with_warmup_label": "importance 8+8, SVOO's warm-up and floor",
         "no_warmup": d["svoo_ig_nowarm"], "no_warmup_label": "importance 16+16, no warm-up"},
        {"model": "Wan2.1-1.3B", "base": "Rectified SpaAttn", "source": "our runner, RTX A6000",
         "base_row": d["rect"],
         "with_warmup": r["rect_ig_warm"], "with_warmup_label": "importance 8+8, Rectified's warm-up",
         "no_warmup": r["rect_ig_nowarm"], "no_warmup_label": "importance 16+16, no warm-up"},
        {"model": "Wan2.1-14B", "base": "SVOO", "source": "our runner, A100",
         "base_row": k["svoo"],
         "with_warmup": k["svoo_ig_warm"], "with_warmup_label": "importance 8+8, SVOO's warm-up and floor",
         "no_warmup": k["svoo_ig_nowarm"], "no_warmup_label": "importance 16+16, no warm-up"},
    ]
    for base, bp, bl, bs, bd, lab, ip, il, iss, idn in HUNYUAN:
        pairs.append({"model": "HunyuanVideo", "base": base, "source": "team run, Hopper GPU",
                      "base_row": m(bp, bs, bl, bd),
                      "with_warmup": m(ip, iss, il, idn), "with_warmup_label": lab,
                      "no_warmup": None, "no_warmup_label": None})
    return {
        "setting": "Each pair runs the base method and InstaGen on the base method's own grouping, in the "
                   "same runner with the same dense video, 22 VBench prompts. PSNR against that dense video.",
        "pairs": pairs,
        "hunyuan_no_warmup": [{"label": l, "psnr": p, "lpips": lp, "ssim": s, "density": d_}
                               for l, p, lp, s, d_ in HUNYUAN_NO_WARMUP],
    }


def build_frames(root: Path) -> dict:
    ex = root / "03_Experiments/Exports"
    rows = read_csv(ex / "vsvg_frames_scaling.csv")
    # Two dense runs exist at each length (one beside each SVG2 geometry). As in the paper,
    # SVG2 is compared with the dense run beside it, and InstaGen (C_q=300, C_k=1000) with the
    # dense run beside the q300/k1000 rows.
    dense, dense_svg2, svg2 = {}, {}, {}
    for r in rows:
        f = int(r["frames"])
        if r["method"] == "svg2" and r["pq_geom"] == "q100/k500":
            dense_svg2[f] = float(r["dense_seconds"])
            svg2[f] = float(r["gen_seconds"])
        if r["method"] == "svg2" and r["pq_geom"] == "q300/k1000":
            dense[f] = float(r["dense_seconds"])
    warm, nowarm = {}, {}
    for r in read_csv(ex / "arxiv_pod_2026-10-21/frames_is/wan-1.3b_s50_seed0.csv"):
        f = int(r["frames"])
        if r["target"] == "0.04" and r["floors"].startswith("w0.3"):
            warm[f] = float(r["gen_seconds"])
        elif r["target"] == "0.14" and r["floors"].startswith("w0/"):
            nowarm[f] = float(r["gen_seconds"])
    frames = sorted(dense)

    def series(key, label, d, ref=None):
        ref = ref or dense
        return {"key": key, "label": label,
                "points": [{"frames": f, "seconds": d[f], "dense_seconds": ref[f],
                            "speedup": round(ref[f] / d[f], 3)} for f in frames if f in d]}

    return {
        "setting": "Wan2.1-T2V-1.3B, 720p, 50 steps, prompt svg2_ex1, one H100 SXM; denoising time without "
                   "VAE decoding. Budgets chosen so InstaGen beats SVG2 (p=0.9) on PSNR, SSIM and LPIPS at 81 frames.",
        "quality_81": {
            "svg2": {"psnr": 29.63, "ssim": 0.919, "lpips": 0.115, "density": 44.8},
            "instagen_warm": {"psnr": 31.48, "ssim": 0.944, "lpips": 0.062, "density": 35.6},
            "instagen_nowarm": {"psnr": 33.52, "ssim": 0.972, "lpips": 0.022, "density": 28.0},
        },
        "series": [
            series("dense", "Full attention", dense),
            series("svg2", "SVG2 (p = 0.9, 30% dense steps)", svg2, dense_svg2),
            series("instagen_warm", "InstaGen 4+4, 30% dense steps", warm),
            series("instagen_nowarm", "InstaGen 14+14, no dense steps", nowarm),
        ],
    }


def build_results(root: Path) -> dict:
    t1 = {}
    for model, rows in PAPER_TABLE1.items():
        t1[model] = [
            {"method": m, "sampler": s, "budget": b, "warmup": w, "psnr": p, "ssim": ss,
             "lpips": lp, "density": d, "speedup": sp}
            for (m, s, b, w, p, ss, lp, d, sp) in rows
        ]
    return {
        "table1": {
            "setting": "Paper Table 1: Wan2.1-T2V, 720p, 81 frames, 50 steps, 22 VBench prompts, one H100. "
                       "Density counts dense warm-up calls as full attention; speedup is end to end.",
            "models": t1,
        },
        "error_density": build_error_density(root),
        "plugin": build_plugin(root),
        "frames": build_frames(root),
        "hundred_prompts": HUNDRED_PROMPTS,
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--research-root", type=Path, required=True)
    ap.add_argument("--out", type=Path, default=Path("."))
    ap.add_argument("--skip-media", action="store_true", help="only rebuild the JSON files")
    args = ap.parse_args()
    data = args.out / "assets/data"
    data.mkdir(parents=True, exist_ok=True)
    print("gallery")
    gallery = build_gallery(args.research_root, args.out, not args.skip_media)
    (data / "gallery.json").write_text(json.dumps(gallery, indent=1))
    print("results")
    results = build_results(args.research_root)
    (data / "results.json").write_text(json.dumps(results, indent=1))
    print("done")


if __name__ == "__main__":
    main()
