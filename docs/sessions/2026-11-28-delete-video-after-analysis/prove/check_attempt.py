"""Prod prove: read every surface for one canary attempt and print what it shows.

usage: check_attempt.py <state.json>
"""
import json
import subprocess
import sys

import requests

BACKEND = "https://my-python-backend-quyiiugyoq-ue.a.run.app"
BUCKET = "jtr-lift-u-4ever-cool-bucket"
COMP = "32ca7bad-a970-4a09-acec-02b768793063"
s = json.load(open(sys.argv[1]))
aid, uid, obj = s["attempt_id"], s["user_id"], s["object_name"]
out = {"flag": s["flag"], "attempt_id": aid}


def ls(path):
    r = subprocess.run(["gsutil", "ls", f"gs://{BUCKET}/{path}"], capture_output=True, text=True)
    return [l for l in r.stdout.splitlines() if l.strip()], r.stderr.strip()[-120:]


out["gcs_original"] = ls(obj)
out["gcs_prefix"] = ls(f"lifting/{aid}/")
for name, url in (("original", s["public_url"]),
                  ("annotated", f"https://storage.googleapis.com/{BUCKET}/lifting/{aid}/annotated.mp4"),
                  ("summary", f"https://storage.googleapis.com/{BUCKET}/lifting/{aid}/summary.json")):
    out[f"http_{name}"] = requests.get(url, headers={"Range": "bytes=0-0", "Cache-Control": "no-cache"}, timeout=60).status_code

res = requests.get(f"{BACKEND}/lifting/result/{aid}", timeout=60).json()
rep = res.get("report") or {}
out["result"] = {k: res.get(k) for k in ("processing_status", "video_deleted", "delete_video_after_analysis",
                                         "video_url", "annotated_video_url", "summary_url")}
out["result"]["total_in_plank_s"] = rep.get("total_in_plank_s")

lifts = requests.get(f"{BACKEND}/users/{uid}/lifts", timeout=60).json()
rows = lifts.get("lifts") if isinstance(lifts, dict) else lifts
mine = [r for r in (rows or []) if aid in json.dumps(r)]
out["user_lifts_row"] = [{k: r.get(k) for k in r if "video" in k or "url" in k or k in ("total_in_plank_s", "lift_type")} for r in mine]

lb = requests.get(f"{BACKEND}/competitions/{COMP}/leaderboard", timeout=60).json()
canary = [r for r in lb.get("rows", lb.get("leaderboard", [])) if r.get("user_id") == uid]
out["board_row"] = [{k: r.get(k) for k in ("name", "score", "attempt_id", "video_deleted", "clip_url", "attempt_count")}
                    | {"this_week": {k: (r.get("this_week") or {}).get(k) for k in ("lifts", "quota", "by_type")}}
                    | {"history": [{k: h.get(k) for k in h if "video" in k or "url" in k or k in ("attempt_id", "id", "lifts", "held_s")}
                                   for h in (r.get("history") or [])]} for r in canary]
blob = json.dumps(lb)
out["board_mentions_object"] = obj in blob
out["board_mentions_prefix"] = f"lifting/{aid}/" in blob

ra = requests.post(f"{BACKEND}/lifting/analyze/{aid}", timeout=60) if s["flag"] == "on" else None
out["reanalyse"] = [ra.status_code, ra.json()] if ra is not None else "not called on the control (it would requeue)"
print(json.dumps(out, indent=1, default=str))
json.dump(out, open(sys.argv[1].replace(".json", "-check.json"), "w"), indent=1, default=str)
