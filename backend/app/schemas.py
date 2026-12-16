import re
import uuid
from datetime import datetime
from pydantic import BaseModel, ConfigDict, EmailStr, field_validator

NAME_RE = re.compile(r"^[A-Za-z][A-Za-z .'-]{1,49}$")


def check_password(p: str) -> str:
    if not 8 <= len(p) <= 64:
        raise ValueError("Password must be 8 to 64 characters")
    if re.search(r"\s", p):
        raise ValueError("Password must not contain spaces")
    if not re.search(r"[A-Z]", p):
        raise ValueError("Password needs an uppercase letter")
    if not re.search(r"[a-z]", p):
        raise ValueError("Password needs a lowercase letter")
    if not re.search(r"\d", p):
        raise ValueError("Password needs a number")
    if not re.search(r"[^A-Za-z0-9\s]", p):
        raise ValueError("Password needs a special character")
    return p


class RegisterIn(BaseModel):
    full_name: str
    email: EmailStr
    password: str

    @field_validator("full_name")
    @classmethod
    def v_name(cls, v: str):
        v = " ".join(v.split())
        if not NAME_RE.match(v):
            raise ValueError("Name must be 2-50 characters: letters, spaces, . ' - only")
        return v

    @field_validator("email")
    @classmethod
    def v_email(cls, v: str):
        return v.lower()

    @field_validator("password")
    @classmethod
    def v_pw(cls, v: str):
        return check_password(v)


class LoginIn(BaseModel):
    email: EmailStr
    password: str

    @field_validator("email")
    @classmethod
    def v_email(cls, v: str):
        return v.lower()


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    full_name: str
    email: str


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class RecordingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    title: str
    quality: str
    width: int
    height: int
    duration_seconds: int
    size_bytes: int
    created_at: datetime


class RecordingRenameIn(BaseModel):
    title: str

    @field_validator("title")
    @classmethod
    def v_title(cls, v: str):
        v = " ".join(v.split())
        if not 1 <= len(v) <= 100:
            raise ValueError("Title must be 1 to 100 characters")
        return v
