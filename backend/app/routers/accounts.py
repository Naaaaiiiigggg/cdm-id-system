"""Student accounts (collection 'users'): suspend and reactivate. Admin only.

The fields and audit entries match the PWA (services/students.js and utils/suspension.js),
so the Registrar sees the same result whichever way the account was changed."""
from datetime import date, datetime, time, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, status

from ..core.firebase import SERVER_TIMESTAMP, db
from ..core.helpers import audit
from ..core.security import require_admin
from ..models.schemas import SuspendRequest

router = APIRouter(prefix="/api/v1/accounts", tags=["Student accounts"])


def _account_uid(student_no: str) -> str:
    """The uid of the student's account. Only students who have registered have one."""
    reg = db.collection("registered_students").document(student_no).get()
    if not reg.exists:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This student has no account yet")
    uid = reg.to_dict()["uid"]
    if not db.collection("users").document(uid).get().exists:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This student has no account yet")
    return uid


@router.post("/{student_no}/suspend", summary="Suspend a student's account (temporary or permanent)")
def suspend_account(student_no: str, payload: SuspendRequest, admin: dict = Depends(require_admin)):
    uid = _account_uid(student_no)
    reason, message = payload.reason.strip(), payload.message.strip()
    if not reason or not message:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Write the reason and the message the student will see.")

    until = None
    if not payload.permanent:
        until_date = date.fromisoformat(payload.until)
        if until_date < date.today() + timedelta(days=1):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Choose the date the account turns back on (tomorrow or later).")
        until = datetime.combine(until_date, time.min, tzinfo=timezone.utc)

    db.collection("users").document(uid).update({
        "status": "Suspended",
        "suspendedAt": SERVER_TIMESTAMP,
        "suspendedUntil": until,
        "suspendPermanent": payload.permanent,
        "suspendReason": reason,
        "suspendMessage": message,
    })
    detail = {"reason": reason[:100], "permanent": payload.permanent}
    if until:
        detail["until"] = until
    audit(admin, "suspend:permanent" if payload.permanent else "suspend:temporary", student_no, detail)
    return {"message": "Account suspended", "studentNo": student_no}


@router.post("/{student_no}/reactivate", summary="Switch a suspended student's account back on")
def reactivate_account(student_no: str, admin: dict = Depends(require_admin)):
    uid = _account_uid(student_no)
    db.collection("users").document(uid).update({
        "status": "Active",
        "suspendedAt": None,
        "suspendedUntil": None,
        "suspendPermanent": False,
        "suspendReason": "",
        "suspendMessage": "",
    })
    audit(admin, "reactivate", student_no)
    return {"message": "Account reactivated", "studentNo": student_no}
