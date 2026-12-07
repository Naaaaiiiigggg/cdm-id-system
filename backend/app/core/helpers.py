from datetime import datetime

from .firebase import SERVER_TIMESTAMP, db


def clean(data: dict) -> dict:
    """Make a Firestore document JSON friendly (timestamps -> ISO text)."""
    return {k: (v.isoformat() if isinstance(v, datetime) else v) for k, v in data.items()}


def audit(user: dict, action: str, target: str, detail: dict | None = None) -> None:
    entry = {
        "action": action, "target": target, "by": user["uid"],
        "byEmail": user.get("email"), "createdAt": SERVER_TIMESTAMP,
    }
    if detail:
        entry["detail"] = detail
    db.collection("audit_logs").add(entry)
