"""Prod prove: upload the plank fixture through the real client path (signed URL, finalize, analyze).

usage: prove_upload.py on|off <out.json>
"""
import json
import sys
import time

import requests

BACKEND = "https://my-python-backend-quyiiugyoq-ue.a.run.app"
COMP = "32ca7bad-a970-4a09-acec-02b768793063"
EMAIL = "toka778+deletecanary@gmail.com"
FIXTURE = "/Users/toka/code/toms_gym/backend/tests/fixtures/test_video_plank_10s.mp4"

flag, out_path = sys.argv[1], sys.argv[2]
state = {"flag": flag, "steps": []}


def save():
    with open(out_path, "w") as fh:
        json.dump(state, fh, indent=1)


def step(name, resp):
    try:
        body = resp.json()
    except Exception:
        body = resp.text[:400]
    state["steps"].append({"step": name, "http": resp.status_code, "body": body, "at": time.strftime("%H:%M:%S")})
    save()
    print(name, resp.status_code, flush=True)
    return body


signed = step("signed-url", requests.post(f"{BACKEND}/upload/signed-url", json={
    "filename": f"delete-canary-{flag}.mp4", "content_type": "video/mp4"}, timeout=60))
with open(FIXTURE, "rb") as fh:
    put = requests.put(signed["upload_url"], data=fh, headers={"Content-Type": signed["content_type"]}, timeout=300)
state["steps"].append({"step": "gcs-put", "http": put.status_code})
print("gcs-put", put.status_code, flush=True)
state["object_name"], state["public_url"] = signed["object_name"], signed["public_url"]

body = {"object_name": signed["object_name"], "public_url": signed["public_url"], "competition_id": COMP,
        "email": EMAIL, "lift_type": "Plank", "weight": "0"}
if flag == "on":
    body["delete_video_after_analysis"] = True
fin = step("finalize", requests.post(f"{BACKEND}/upload/finalize", json=body, timeout=60))
state["attempt_id"], state["user_id"] = fin["attempt_id"], fin["user_id"]
step("analyze", requests.post(f"{BACKEND}/lifting/analyze/{fin['attempt_id']}", timeout=60))

deadline = time.time() + 540
while time.time() < deadline:
    r = requests.get(f"{BACKEND}/lifting/result/{fin['attempt_id']}", timeout=60)
    try:
        j = r.json()
    except Exception:
        j = {}
    status = j.get("processing_status") or j.get("status")
    print("poll", r.status_code, status, time.strftime("%H:%M:%S"), flush=True)
    if status in ("completed", "failed"):
        state["result"] = j
        state["result_http"] = r.status_code
        break
    time.sleep(20)
else:
    state["result"] = "TIMEOUT"
save()
