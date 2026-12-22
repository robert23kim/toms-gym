"""Run one SQL statement against prod through the Cloud SQL Python connector.

usage: db.py "<sql>" [--commit]   (without --commit the statement is rolled back)
"""
import json
import subprocess
import sys

from google.cloud.sql.connector import Connector
from google.oauth2.credentials import Credentials

pw = subprocess.run(
    ["gcloud", "secrets", "versions", "access", "latest", "--secret=db-password", "--project=toms-gym"],
    capture_output=True, text=True, check=True).stdout
token = subprocess.run(["gcloud", "auth", "print-access-token"], capture_output=True, text=True, check=True).stdout.strip()
connector = Connector(credentials=Credentials(token=token))
con = connector.connect("toms-gym:us-east1:my-db", "pg8000", user="postgres", password=pw, db="postgres")
sql = sys.argv[1]
commit = "--commit" in sys.argv[2:]
cur = con.cursor()
cur.execute(sql)
cols = [d[0] for d in (cur.description or [])]
rows = cur.fetchall() if cur.description else []
print(json.dumps({"rowcount": cur.rowcount, "cols": cols, "rows": rows}, default=str, indent=1))
if commit:
    con.commit()
else:
    con.rollback()
print("COMMITTED" if commit else "ROLLED BACK")
con.close()
connector.close()
