"""Phone signup and text verification honor the release switch."""

from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.api.auth_dependencies import get_current_user
from backend.api.routes.auth import router
from backend.database.db import get_db_session
from backend.database.models.feature_flags import FeatureFlag


@pytest.mark.parametrize(
    ("path", "fields"),
    [
        (
            "signup",
            {"full_name": "Test Player", "email": "test@example.com", "password": "Test1234"},
        ),
        ("login", {"password": "Test1234"}),
        ("send-verification", {}),
        ("verify-phone", {"code": "123456"}),
        ("sms-login", {"code": "123456"}),
        ("reset-password", {}),
        ("reset-password-verify", {"code": "123456"}),
        ("phone/add/request", {}),
        ("phone/add/verify", {"code": "123456"}),
    ],
)
def test_disabled_phone_routes(path, fields):
    app = FastAPI()
    app.include_router(router)
    session = AsyncMock()
    session.get.return_value = FeatureFlag(enabled=False)
    app.dependency_overrides[get_db_session] = lambda: session
    app.dependency_overrides[get_current_user] = lambda: {"id": 1}
    result = TestClient(app).post(
        f"/api/auth/{path}", json={"phone_number": "+12025550101", **fields}
    )
    assert result.status_code == 403
    assert "Use email" in result.json()["detail"]
    session.get.assert_awaited_once_with(FeatureFlag, "phone_auth")
    session.commit.assert_not_awaited()
