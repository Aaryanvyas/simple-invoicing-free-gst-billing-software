"""Sales persons on sales bills (#1456): which one a bill may carry.

A sales person is a name in the company's list. A bill points at it, so a rename
shows on every bill. Every lookup here is scoped to the bill's company: an id
from another company reads as unknown, the same as an id that does not exist.

The company setting ``enable_sales_persons`` is not checked here on purpose. It
only tells the screens to show the feature; turning it off must not make an old
bill that has a sales person fail to save.
"""

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from src.models.invoice import Invoice
from src.models.sales_person import SalesPerson
from src.schemas.invoice import InvoiceCreate

NOT_SALES = "A sales person can only be put on a sales bill, not on a purchase bill."
NOT_FOUND = "That sales person isn't in this company's list. Pick one from the list."


def sales_person_query(db: Session, company_id: int):
    return db.query(SalesPerson).filter(SalesPerson.company_id == company_id)


def find_sales_person(db: Session, company_id: int, person_id: int) -> SalesPerson | None:
    return sales_person_query(db, company_id).filter(SalesPerson.id == person_id).first()


def find_by_name(db: Session, company_id: int, name: str) -> SalesPerson | None:
    """The person with this name in the company, ignoring case."""
    return (
        sales_person_query(db, company_id)
        .filter(func.lower(SalesPerson.name) == name.lower())
        .first()
    )


def inactive_message(person: SalesPerson) -> str:
    return (
        f"{person.name} is no longer an active sales person. Pick someone else, "
        "or make them active again in Settings."
    )


def _require_usable(db: Session, company_id: int, voucher_type: str, person_id: int) -> int:
    if voucher_type != "sales":
        raise HTTPException(status_code=400, detail=NOT_SALES)
    person = find_sales_person(db, company_id, person_id)
    if person is None:
        raise HTTPException(status_code=400, detail=NOT_FOUND)
    if not person.is_active:
        raise HTTPException(status_code=400, detail=inactive_message(person))
    return person.id


def sales_person_for_new_bill(db: Session, company_id: int, payload: InvoiceCreate) -> int | None:
    """The sales person a new bill gets, or a 400 when it can't have that one."""
    if payload.sales_person_id is None:
        return None
    return _require_usable(db, company_id, payload.voucher_type, payload.sales_person_id)


def sales_person_after_edit(db: Session, invoice: Invoice, payload: InvoiceCreate) -> int | None:
    """The sales person an edited bill ends up with.

    Left out keeps what is stored and null clears it. Sending the stored one again
    keeps it even if that person has since been deactivated, so an old bill stays
    editable; any other person must be active and in this company's list.
    """
    if "sales_person_id" not in payload.model_fields_set:
        return invoice.sales_person_id
    requested = payload.sales_person_id
    if requested is None or requested == invoice.sales_person_id:
        return requested
    return _require_usable(db, invoice.company_id, payload.voucher_type, requested)


def copied_sales_person_id(db: Session, original: Invoice) -> int | None:
    """What a server-side copy of ``original`` carries: its person, if still active."""
    if original.sales_person_id is None or original.voucher_type != "sales":
        return None
    person = find_sales_person(db, original.company_id, original.sales_person_id)
    return person.id if person is not None and person.is_active else None
