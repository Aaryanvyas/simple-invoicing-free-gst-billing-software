from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, StringConstraints

# Trimmed, then 1-100 characters: the column is VARCHAR(100).
SalesPersonName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


class SalesPersonCreate(BaseModel):
    name: SalesPersonName


class SalesPersonUpdate(BaseModel):
    """Rename, deactivate or reactivate. A field left out stays as it is."""

    name: SalesPersonName | None = None
    is_active: bool | None = None


class SalesPersonOut(BaseModel):
    id: int
    name: str
    is_active: bool
    created_at: datetime | None = None
    updated_at: datetime | None = None

    class Config:
        from_attributes = True
