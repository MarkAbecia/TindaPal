from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field

PIN_PATTERN = r"^[0-9]{4,6}$"


class DeviceIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)


class DeviceOut(BaseModel):
    id: UUID
    token: str  # shown once; the server keeps only its hash


class DeviceInfo(BaseModel):
    id: UUID
    name: str
    created_at: datetime
    revoked_at: datetime | None


class EncoderOut(BaseModel):
    id: UUID
    full_name: str


class EncoderIn(BaseModel):
    full_name: str = Field(min_length=1, max_length=80)
    pin: str = Field(pattern=PIN_PATTERN)


class PinIn(BaseModel):
    pin: str = Field(pattern=PIN_PATTERN)


class PinLoginIn(BaseModel):
    profile_id: UUID
    pin: str = Field(pattern=PIN_PATTERN)


class SessionOut(BaseModel):
    access_token: str
    refresh_token: str
    expires_in: int


class ActiveIn(BaseModel):
    is_active: bool
