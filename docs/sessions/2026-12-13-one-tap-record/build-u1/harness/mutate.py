import json, subprocess, sys, os

FE = "/Users/toka/code/toms_gym/frontend"
OUT = "/private/tmp/claude-502/s/033500178142/scratchpad/mut.json"
specs = json.load(open(sys.argv[1]))
results = []
for m in specs:
    path = os.path.join(FE, m["file"])
    original = open(path).read()
    if original.count(m["old"]) != 1:
        results.append({"guard": m["guard"], "error": f"anchor count {original.count(m['old'])}"})
        continue
    mutated = original.replace(m["old"], m["new"])
    try:
        open(path, "w").write(mutated)
        assert open(path).read() != original, "mutation not applied"
        if os.path.exists(OUT):
            os.remove(OUT)
        cmd = ["node", "node_modules/jest/bin/jest.js", "--runInBand", "--coverage=false", "--json", f"--outputFile={OUT}", m["test"], "-t", m["name"]]
        subprocess.run(cmd, cwd=FE, capture_output=True, env={**os.environ, "ALLOW_HEAVY": "1"})
        d = json.load(open(OUT))
        ran = d["numPassedTests"] + d["numFailedTests"]
        failed = [a["fullName"] for r in d["testResults"] for a in r["assertionResults"] if a["status"] == "failed"]
        results.append({"guard": m["guard"], "ran": ran, "failed": len(failed), "failed_names": failed[:3]})
    finally:
        open(path, "w").write(original)
        assert open(path).read() == original, "restore failed"
for r in results:
    print(json.dumps(r))
