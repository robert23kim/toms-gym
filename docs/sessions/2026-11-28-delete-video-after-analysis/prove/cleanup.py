"""Prod prove cleanup: remove the canary user and its two attempts in one transaction. Aborts on any surprise."""
import json
import subprocess

from google.cloud.sql.connector import Connector
from google.oauth2.credentials import Credentials

USER = "af0470a9-e5b2-49a2-8701-af54d2f6a17f"
EMAIL = "toka778+deletecanary@gmail.com"
EXPECTED = {"2b616be1-881d-48f0-98d7-a9421b88fd13", "3f6266df-ff54-4f7c-a1a4-ac2322a939ca"}

pw = subprocess.run(["gcloud", "secrets", "versions", "access", "latest", "--secret=db-password", "--project=toms-gym"],
                    capture_output=True, text=True, check=True).stdout
token = subprocess.run(["gcloud", "auth", "print-access-token"], capture_output=True, text=True, check=True).stdout.strip()
connector = Connector(credentials=Credentials(token=token))
con = connector.connect("toms-gym:us-east1:my-db", "pg8000", user="postgres", password=pw, db="postgres")
cur = con.cursor()
log = {}
try:
    cur.execute('SELECT email FROM "User" WHERE id::text = %s', (USER,))
    assert [list(r) for r in cur.fetchall()] == [[EMAIL]], "unexpected user row"
    cur.execute('SELECT a.id::text FROM "Attempt" a JOIN "UserCompetition" uc ON uc.id = a.user_competition_id WHERE uc.user_id::text = %s', (USER,))
    found = {r[0] for r in cur.fetchall()}
    assert found == EXPECTED, f"attempt set differs: {found}"
    ids = sorted(found)
    cur.execute("SELECT column_name FROM information_schema.columns WHERE table_name = 'ShortLink'")
    log["shortlink_columns"] = [r[0] for r in cur.fetchall()]
    cur.execute("""SELECT tc.table_name, kcu.column_name, ccu.table_name FROM information_schema.table_constraints tc
                   JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = tc.constraint_name
                   JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name
                   WHERE tc.constraint_type = 'FOREIGN KEY' AND ccu.table_name IN ('User','Attempt','UserCompetition','LiftingResult')""")
    log["foreign_keys"] = sorted({f"{r[0]}.{r[1]} -> {r[2]}" for r in cur.fetchall()})
    text_cols = [c for c in log["shortlink_columns"] if c in ("target", "target_url", "url", "path", "long_url", "destination")]
    log["shortlink_deleted"] = 0
    for col in text_cols:
        for a in ids:
            cur.execute(f'DELETE FROM "ShortLink" WHERE "{col}" LIKE %s', (f"%{a}%",))
            log["shortlink_deleted"] += cur.rowcount
    for label, sql, args in (
        ("AnalysisNotification", 'DELETE FROM "AnalysisNotification" WHERE attempt_id::text = ANY(%s)', (ids,)),
        ("LiftingResult", 'DELETE FROM "LiftingResult" WHERE attempt_id::text = ANY(%s)', (ids,)),
        ("Attempt", 'DELETE FROM "Attempt" WHERE id::text = ANY(%s)', (ids,)),
        ("UserCompetition", 'DELETE FROM "UserCompetition" WHERE user_id::text = %s', (USER,)),
        ("User", 'DELETE FROM "User" WHERE id::text = %s AND email = %s', (USER, EMAIL)),
    ):
        cur.execute(sql, args)
        log[label] = cur.rowcount
    assert (log["AnalysisNotification"], log["LiftingResult"], log["Attempt"], log["UserCompetition"], log["User"]) == (3, 2, 2, 1, 1), log
    con.commit()
    log["outcome"] = "COMMITTED"
except Exception as exc:
    con.rollback()
    log["outcome"] = f"ROLLED BACK: {exc!r}"[:600]
finally:
    print(json.dumps(log, indent=1))
    con.close()
    connector.close()
