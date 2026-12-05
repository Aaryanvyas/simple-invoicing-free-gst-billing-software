"""Tool arguments are checked against the tool's own schema before any call is made.

* A path argument is type-checked and percent-encoded, and the finished URL must
  reach the route the tool was generated from.
* A connection approved for one company stays on that company, in the MCP layer
  and again in the API itself.
* User, SMTP and company-creation tools are not offered over MCP.
"""

from __future__ import annotations

import pytest

from app_main import app
from src.api.deps import get_current_user
from src.core.config import settings
from src.mcp_server import dispatch as dispatch_module
from src.mcp_server.config import SCOPE_ADMIN, SCOPE_READ, SCOPE_SEND_EMAIL, SCOPE_WRITE
from src.mcp_server.dispatch import internal_headers
from src.models.company import CompanyProfile
from src.models.smtp_config import SMTPConfig
from tests.mcp.conftest import make_principal, result_text, tool_result

EVERY_SCOPE = {SCOPE_READ, SCOPE_WRITE, SCOPE_ADMIN, SCOPE_SEND_EMAIL}


@pytest.fixture
def writes_on(monkeypatch):
    monkeypatch.setattr(settings, "MCP_WRITE_ENABLED", True)


@pytest.fixture
def all_profile(monkeypatch):
    monkeypatch.setattr(settings, "MCP_DEFAULT_PROFILE", "all")


@pytest.fixture
def real_auth(monkeypatch, db_user):
    """Let the internal token decide who the API sees, instead of the conftest stub."""
    monkeypatch.delitem(app.dependency_overrides, get_current_user)
    return db_user


@pytest.fixture
def other_company(db_session):
    profile = CompanyProfile(
        name="Second Co", address="", gst="", phone_number="", currency_code="INR",
        email="", website="", bank_name="", branch_name="", account_name="",
        account_number="", ifsc_code="",
    )
    db_session.add(profile)
    db_session.commit()
    db_session.refresh(profile)
    return profile


def _ledger(client, company_id: int, name: str) -> int:
    response = client.post(
        "/api/ledgers/",
        json={"name": name, "address": "", "gst": "", "phone_number": "", "email": ""},
        headers={"X-Company-Id": str(company_id)},
    )
    assert response.status_code in (200, 201), response.text
    return response.json()["id"]


def _ledger_exists(client, company_id: int, ledger_id: int) -> bool:
    return client.get(f"/api/ledgers/{ledger_id}", headers={"X-Company-Id": str(company_id)}).status_code == 200


# --- path arguments ---------------------------------------------------------


@pytest.mark.parametrize(
    "value",
    ["../api-keys/", "../company/", "1/../../api-keys/", "1?page=2", "7", True, 1.5, None],
    ids=["parent-dir", "parent-dir-company", "nested", "query", "digit-string", "bool", "float", "null"],
)
def test_an_integer_path_argument_must_be_an_integer(mcp_call, company, value):
    reader = make_principal(company_id=company.id, scopes={SCOPE_READ})
    body = mcp_call.call_tool("invoices_get", {"invoice_id": value}, principal=reader)

    assert tool_result(body)["isError"] is True
    assert "`invoice_id` must be an integer" in result_text(body)


def test_a_valid_integer_path_argument_still_works(mcp_call, client, company):
    ledger_id = _ledger(client, company.id, "Still Reachable")
    body = mcp_call.call_tool("ledgers_get", {"ledger_id": ledger_id})
    assert tool_result(body)["isError"] is False
    assert tool_result(body)["structuredContent"]["name"] == "Still Reachable"


@pytest.mark.parametrize(
    "template",
    ["..", ".", "", "../../ledgers/{id}", "go_invoices/../../ledgers/{id}", "..\\..\\ledgers\\{id}"],
    ids=["dotdot", "dot", "empty", "parent-dirs", "nested", "backslashes"],
)
def test_a_string_path_argument_must_be_one_segment(mcp_call, client, company, writes_on, template):
    ledger_id = _ledger(client, company.id, "Keep Me")
    writer = make_principal(company_id=company.id, scopes={SCOPE_READ, SCOPE_WRITE})

    body = mcp_call.call_tool(
        "shortcuts_delete", {"action_key": template.format(id=ledger_id)}, principal=writer,
    )

    assert tool_result(body)["isError"] is True
    assert "`action_key` must be a single path segment" in result_text(body)
    assert _ledger_exists(client, company.id, ledger_id)


def test_a_string_path_argument_is_percent_encoded(mcp_call, client, company, writes_on):
    ledger_id = _ledger(client, company.id, "Keep Me Too")
    value = f"a%2F..%2F..%2Fledgers%2F{ledger_id}"
    writer = make_principal(company_id=company.id, scopes={SCOPE_READ, SCOPE_WRITE})

    body = mcp_call.call_tool(
        "shortcuts_update", {"action_key": value, "shortcut_key": "Ctrl+K"}, principal=writer,
    )

    # The route itself answered, and saw the value exactly as it was given.
    assert tool_result(body)["isError"] is True
    assert f"Unknown action key: {value}" in result_text(body)
    assert _ledger_exists(client, company.id, ledger_id)


def test_a_write_tool_cannot_be_pointed_at_another_route(mcp_call, db_session, company, writes_on):
    smtp = SMTPConfig(
        name="Office mail", host="smtp.invalid", port=587, username="mailer",
        password="fixture-smtp-secret", from_email="billing@example.com", from_name="Billing",
    )
    db_session.add(smtp)
    db_session.commit()
    writer = make_principal(company_id=company.id, scopes={SCOPE_READ, SCOPE_WRITE})

    body = mcp_call.call_tool("ledgers_delete", {"ledger_id": f"../smtp-configs/{smtp.id}"}, principal=writer)

    assert tool_result(body)["isError"] is True
    db_session.expire_all()
    assert db_session.query(SMTPConfig).filter(SMTPConfig.id == smtp.id).count() == 1


@pytest.mark.parametrize(
    "value, reason",
    [("../api-keys/", "not offered"), ("../ledgers/", "do not reach")],
    ids=["excluded-route", "other-route"],
)
def test_the_built_url_is_checked_again_before_the_call(mcp_call, company, monkeypatch, value, reason):
    """Even if a path value slipped past its type check, the request must still land
    on the tool's own route, and never on one MCP does not offer."""
    monkeypatch.setattr(dispatch_module, "_path_value", lambda name, raw, schema: str(raw))
    reader = make_principal(company_id=company.id, scopes={SCOPE_READ})

    body = mcp_call.call_tool("invoices_get", {"invoice_id": value}, principal=reader)

    assert tool_result(body)["isError"] is True
    assert reason in result_text(body)


@pytest.mark.parametrize("identifier", ["invoice:../company/", "ledger:1/../../company/", "payment:1.0", "credit_note:-1"])
def test_fetch_ids_must_be_numbers(mcp_call, company, identifier):
    body = mcp_call.call_tool("fetch", {"id": identifier})
    assert tool_result(body)["isError"] is True
    assert "Ids look like" in result_text(body)


# --- one company per connection ---------------------------------------------


@pytest.mark.parametrize("tool", ["company_get_profile", "ledgers_list"])
def test_a_connection_for_one_company_cannot_name_another(mcp_call, company, other_company, tool):
    body = mcp_call.call_tool(tool, {"company_id": other_company.id})

    assert tool_result(body)["isError"] is True
    assert f"approved for company {company.id} only" in result_text(body)


def test_naming_the_connections_own_company_still_works(mcp_call, company):
    body = mcp_call.call_tool("company_get_profile", {"company_id": company.id})
    assert tool_result(body)["isError"] is False
    assert tool_result(body)["structuredContent"]["id"] == company.id


@pytest.mark.parametrize("value", ["abc", True, 1.5])
def test_company_id_must_be_an_integer(mcp_call, company, value):
    body = mcp_call.call_tool("company_get_profile", {"company_id": value})
    assert tool_result(body)["isError"] is True
    assert "`company_id` must be an integer" in result_text(body)


def test_the_api_keeps_an_mcp_call_on_its_connections_company(client, company, other_company, real_auth):
    """The internal token carries the connection's company, so even a request that
    names another company in its header is refused by the API itself."""
    principal = make_principal(user_id=real_auth.id, company_id=company.id)
    headers = internal_headers("company_get_profile", principal)

    own = client.get("/api/company/", headers=headers)
    assert own.status_code == 200, own.text
    assert own.json()["id"] == company.id

    other = client.get("/api/company/", headers={**headers, "X-Company-Id": str(other_company.id)})
    assert other.status_code == 403, other.text


def test_companies_list_shows_only_the_connections_company(mcp_call, company, other_company, real_auth):
    principal = make_principal(user_id=real_auth.id, company_id=company.id)
    body = mcp_call.call_tool("companies_list", {}, principal=principal)

    assert tool_result(body)["isError"] is False
    listed = tool_result(body)["structuredContent"]["items"]
    assert [(row["id"], row["is_active"]) for row in listed] == [(company.id, True)]


def test_a_connection_without_a_company_may_still_choose_one(mcp_call, company, other_company):
    unbound = make_principal(company_id=None)
    body = mcp_call.call_tool("company_get_profile", {"company_id": other_company.id}, principal=unbound)
    assert tool_result(body)["isError"] is False
    assert tool_result(body)["structuredContent"]["id"] == other_company.id


# --- tools not offered over MCP ---------------------------------------------

NOT_OFFERED = [
    "users_create",
    "companies_create",
    "smtp_get_config",
    "smtp_create_config",
    "smtp_update_config",
    "smtp_delete_config",
    "smtp_activate_config",
    "smtp_test_connection",
    "smtp_test_template",
]


def test_user_smtp_and_company_creation_tools_are_not_listed(mcp_call, company, writes_on, all_profile):
    admin = make_principal(company_id=company.id, scopes=EVERY_SCOPE)
    listed = {tool["name"] for tool in mcp_call.list_tools(principal=admin)}
    assert not listed & set(NOT_OFFERED)
    assert "invoices_create" in listed


@pytest.mark.parametrize("tool", NOT_OFFERED)
def test_user_smtp_and_company_creation_tools_cannot_be_called(mcp_call, company, writes_on, tool):
    admin = make_principal(company_id=company.id, scopes=EVERY_SCOPE)
    body = mcp_call.call_tool(tool, {}, principal=admin)
    assert body["error"]["code"] == -32602
    assert f"Unknown tool: {tool}" in body["error"]["message"]
