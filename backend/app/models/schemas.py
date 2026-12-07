from datetime import date
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

from ..core import config

Program = Literal[tuple(config.PROGRAMS)]
YearLevel = Literal[tuple(config.YEAR_LEVELS)]
Status = Literal[tuple(config.STATUSES)]
RequestType = Literal[tuple(config.REQUEST_TYPES)]

STUDENT_NO = r"^\d{2}-\d{5}$"
BIRTHDATE = r"^\d{4}-\d{2}-\d{2}$"
PHONE = r"^09\d{9}$"  # Philippine mobile number, e.g. 09XXXXXXXXX


def _real_date(v: Optional[str]) -> Optional[str]:
    """The text must be a real calendar date (so 1961-09-59 is rejected) and not in the future."""
    if v is None:
        return v
    try:
        d = date.fromisoformat(v)
    except ValueError:
        raise ValueError("birthdate must be a real date in YYYY-MM-DD format")
    if d > date.today():
        raise ValueError("birthdate cannot be in the future")
    return v


EMAIL = r"^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$"


class StudentCreate(BaseModel):
    studentNo: str = Field(..., pattern=STUDENT_NO, examples=["00-00000"])
    name: str = Field(..., min_length=2, examples=["Jose Reyes"])
    program: Program = Field(..., examples=["BSCPE"])
    yearLevel: YearLevel = Field(..., examples=["3rd Year"])
    birthdate: str = Field(..., pattern=BIRTHDATE, examples=["2004-07-02"])
    contact: str = Field(..., pattern=PHONE, examples=["09123456789"])
    email: str = Field(..., pattern=EMAIL, max_length=120, examples=["juan.reyes@example.com"],
                       description="Personal email. The student's account is created with this address only.")
    address: str = Field(..., min_length=5, max_length=150, examples=["Block 1 Lot 2, Sample Street, Sample Town, Rizal"])
    guardian: str = Field(..., min_length=2, max_length=80, examples=["Maria Reyes"])
    guardianContact: str = Field(..., pattern=PHONE, examples=["09987654321"])

    _check_birthdate = field_validator("birthdate")(_real_date)
    _lower_email = field_validator("email", mode="before")(lambda v: v.strip().lower() if isinstance(v, str) else v)


class StudentUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2)
    program: Optional[Program] = None
    yearLevel: Optional[YearLevel] = None
    birthdate: Optional[str] = Field(None, pattern=BIRTHDATE)
    contact: Optional[str] = Field(None, pattern=PHONE)
    email: Optional[str] = Field(None, pattern=EMAIL, max_length=120)
    address: Optional[str] = Field(None, min_length=5, max_length=150)
    guardian: Optional[str] = Field(None, min_length=2, max_length=80)
    guardianContact: Optional[str] = Field(None, pattern=PHONE)

    _check_birthdate = field_validator("birthdate")(_real_date)
    _lower_email = field_validator("email", mode="before")(lambda v: v.strip().lower() if isinstance(v, str) else v)


class RequestCreate(BaseModel):
    type: RequestType = Field(..., examples=["New ID"])
    reason: Optional[str] = Field(None, max_length=60, examples=["Lost"])
    studentNo: Optional[str] = Field(None, pattern=STUDENT_NO, description="Admins only: the student this request is for")


class RequestStatusUpdate(BaseModel):
    status: Status = Field(..., examples=["Under Review"])
    note: Optional[str] = Field(None, max_length=200, description="Optional note the student will see. Send an empty text to clear it.", examples=["Please bring a valid ID when you claim."])
    pickupDate: Optional[str] = Field(None, pattern=BIRTHDATE, description="Required when moving to Ready for Pickup (unless already saved). Format YYYY-MM-DD.", examples=["2026-12-01"])
    pickupFrom: Optional[str] = Field(None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$", examples=["09:00"])
    pickupTo: Optional[str] = Field(None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$", examples=["16:00"])
    pickupBring: Optional[str] = Field(None, max_length=100, examples=["Valid ID"])


class SuspendRequest(BaseModel):
    reason: str = Field(..., min_length=1, max_length=100, examples=["Unpaid fees"])
    message: str = Field(..., min_length=1, max_length=300, examples=["Please visit the Registrar's office."])
    permanent: bool = False
    until: Optional[str] = Field(None, pattern=BIRTHDATE, examples=["2026-12-20"],
                                 description="Date the account turns back on (YYYY-MM-DD). Required unless permanent is true.")

    @model_validator(mode="after")
    def _until_required(self):
        if not self.permanent and not self.until:
            raise ValueError("until is required unless permanent is true")
        return self
