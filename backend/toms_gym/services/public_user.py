import datetime

PUBLIC_USER_FIELDS = ("id", "name", "avatar", "created_at")
OWNER_EMAIL = "toka778@gmail.com"


def _is_owner_email(email):
    return isinstance(email, str) and email.isascii() and email.strip().lower() == OWNER_EMAIL


def public_user(row):
    out = {}
    for key in PUBLIC_USER_FIELDS:
        value = row.get(key)
        if key == "id" and value is not None:
            value = str(value)
        elif isinstance(value, (datetime.datetime, datetime.date)):
            value = value.isoformat()
        out[key] = value
    email = row.get("email")
    out["is_owner"] = _is_owner_email(email)
    if out["is_owner"]:
        out["email"] = email
    return out
