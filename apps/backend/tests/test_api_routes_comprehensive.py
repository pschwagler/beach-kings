"""
Comprehensive unit tests for all API endpoints.
Tests ensure all routes work correctly with proper mocking of dependencies.
"""

from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient
from datetime import datetime, timedelta
from backend.utils.datetime_utils import utcnow
from backend.api.main import app
from backend.api import auth_dependencies
from backend.api.routes import matches as matches_routes
from backend.database.db import get_db_session
from backend.services import (
    auth_service,
    user_service,
    data_service,
    interaction_policy,
    moderation_service,
    photo_match_service,
    role_service,
    youth_safety_service,
)


# ============================================================================
# Test Fixtures and Helpers
# ============================================================================


@pytest.fixture(autouse=True)
def _mock_db_session():
    """Override get_db_session for all tests in this module.

    All tests here mock service calls and never need a real DB connection.
    Without this, the real AsyncSession dependency can race with event loop
    shutdown in TestClient, causing flaky 'Event loop is closed' errors in CI.
    """
    app.dependency_overrides[get_db_session] = lambda: AsyncMock()
    yield
    app.dependency_overrides.pop(get_db_session, None)


async def _async(value):
    """Wrap a plain value in an awaitable for use in monkeypatched async functions."""
    return value


def _eligibility_token() -> str:
    facts = youth_safety_service.evaluate_gate(
        country_code="US",
        region_code="NY",
        declared_band="adult",
        assurance_source="self_declared",
        declaration_source="self_declared",
        guardian_consent=False,
    )
    return youth_safety_service.create_eligibility_token(facts)


def make_client_with_auth(monkeypatch, phone="+10000000000", user_id=1):
    """Helper to create authenticated test client."""

    def fake_verify_token(token):
        return {"user_id": user_id, "phone_number": phone}

    async def fake_get_user_by_id(session, uid):
        return {
            "id": user_id,
            "phone_number": phone,
            "name": "Test User",
            "email": "test@example.com",
            "is_verified": True,
            "created_at": "2020-01-01T00:00:00Z",
        }

    monkeypatch.setattr(auth_service, "verify_token", fake_verify_token, raising=True)
    monkeypatch.setattr(user_service, "get_user_by_id", fake_get_user_by_id, raising=True)

    async def fake_get_setting(session, key: str):
        if key == "system_admin_phone_numbers":
            return phone
        return None

    monkeypatch.setattr(data_service, "get_setting", fake_get_setting, raising=True)

    async def fake_is_system_admin(session, uid):
        return True

    monkeypatch.setattr(role_service, "is_system_admin", fake_is_system_admin, raising=True)

    async def fake_enforce_user_ugc_creation(session, uid):
        return None

    monkeypatch.setattr(
        interaction_policy,
        "enforce_user_ugc_creation",
        fake_enforce_user_ugc_creation,
        raising=True,
    )

    return TestClient(app), {"Authorization": "Bearer dummy"}


# ============================================================================
# Auth Endpoints Tests
# ============================================================================


@pytest.mark.usefixtures("phone_auth_enabled")
class TestAuthEndpoints:
    """Tests for authentication endpoints."""

    def test_signup_success(self, monkeypatch):
        """Test successful signup."""
        client = TestClient(app)

        async def fake_check_phone_exists(session, phone):
            return False

        async def fake_create_verification_code(session, **kwargs):
            return True

        monkeypatch.setattr(
            user_service, "check_phone_exists", fake_check_phone_exists, raising=True
        )
        monkeypatch.setattr(
            user_service, "create_verification_code", fake_create_verification_code, raising=True
        )

        # Mock normalize_phone_number to return valid phone
        def fake_normalize_phone_number(phone):
            return "+15551234567"

        monkeypatch.setattr(
            auth_service, "normalize_phone_number", fake_normalize_phone_number, raising=True
        )

        # Password policy is length-only; digits are not required.
        payload = {
            "phone_number": "+15551234567",
            "password": "abcdefgh",
            "full_name": "Test User",
            "email": "test@example.com",
            "eligibility_token": _eligibility_token(),
        }
        response = client.post("/api/auth/signup", json=payload)
        if response.status_code != 200:
            print(f"Error: {response.status_code}, {response.text}")
        assert response.status_code == 200, f"Response: {response.status_code} - {response.text}"
        assert response.json()["status"] == "success"

    def test_signup_rejects_password_shorter_than_eight_characters(self):
        client = TestClient(app)
        response = client.post(
            "/api/auth/signup",
            json={
                "phone_number": "+15551234567",
                "password": "abcdefg",
                "full_name": "Test User",
                "eligibility_token": _eligibility_token(),
            },
        )
        assert response.status_code == 400
        assert "at least 8" in response.json()["detail"]

    def test_signup_duplicate_phone_returns_uniform_success(self, monkeypatch):
        """Signup does not disclose whether the phone number is registered."""
        client = TestClient(app)

        def fake_normalize_phone_number(phone):
            return "+15551234567"

        async def fake_check_phone_exists(session, phone):
            return True

        monkeypatch.setattr(
            auth_service, "normalize_phone_number", fake_normalize_phone_number, raising=True
        )
        monkeypatch.setattr(
            user_service, "check_phone_exists", fake_check_phone_exists, raising=True
        )

        payload = {
            "phone_number": "+15551234567",
            "password": "testpass123",
            "full_name": "Test User",
            "eligibility_token": _eligibility_token(),
        }
        response = client.post("/api/auth/signup", json=payload)
        assert response.status_code == 200
        assert "If this email or phone number can be used" in response.json()["message"]

    def test_signup_missing_full_name(self, monkeypatch):
        """Test signup without required full_name."""
        client = TestClient(app)

        def fake_normalize_phone_number(phone):
            return "+15551234567"

        async def fake_check_phone_exists(session, phone):
            return False

        monkeypatch.setattr(
            auth_service, "normalize_phone_number", fake_normalize_phone_number, raising=True
        )
        monkeypatch.setattr(
            user_service, "check_phone_exists", fake_check_phone_exists, raising=True
        )

        payload = {
            "phone_number": "+15551234567",
            "password": "testpass123",
            # full_name is missing
        }
        response = client.post("/api/auth/signup", json=payload)
        # Pydantic validation returns 422, route validation returns 400
        assert response.status_code in (400, 422)
        detail = response.json()["detail"]
        if isinstance(detail, list):
            detail = str(detail)
        assert "full" in str(detail).lower() or "name" in str(detail).lower()

    def test_login_success(self, monkeypatch):
        """Test successful login."""
        client = TestClient(app)

        def fake_normalize_phone_number(phone):
            return "+15551234567"

        async def fake_get_user_by_phone(session, phone):
            return {
                "id": 1,
                "phone_number": phone,
                "password_hash": auth_service.hash_password("testpass123"),
                "is_verified": True,
            }

        async def fake_create_refresh_token(
            session, user_id, token, expires_at, *, session_version=0
        ):
            return True

        monkeypatch.setattr(
            auth_service, "normalize_phone_number", fake_normalize_phone_number, raising=True
        )
        monkeypatch.setattr(
            user_service, "get_user_by_phone", fake_get_user_by_phone, raising=True
        )
        monkeypatch.setattr(
            user_service, "create_refresh_token", fake_create_refresh_token, raising=True
        )

        payload = {"phone_number": "+15551234567", "password": "testpass123"}
        response = client.post("/api/auth/login", json=payload)
        assert response.status_code == 200
        assert "access_token" in response.json()

    def test_login_invalid_credentials(self, monkeypatch):
        """Test login with invalid credentials."""
        client = TestClient(app)

        def fake_normalize_phone_number(phone):
            return "+15551234567"

        async def fake_get_user_by_phone(session, phone):
            return {
                "id": 1,
                "phone_number": phone,
                "password_hash": auth_service.hash_password("wrongpass"),
                "is_verified": True,
            }

        monkeypatch.setattr(
            auth_service, "normalize_phone_number", fake_normalize_phone_number, raising=True
        )
        monkeypatch.setattr(
            user_service, "get_user_by_phone", fake_get_user_by_phone, raising=True
        )

        payload = {"phone_number": "+15551234567", "password": "testpass123"}
        response = client.post("/api/auth/login", json=payload)
        assert response.status_code == 401
        wrong_password_detail = response.json()["detail"]

        async def fake_missing_user(session, phone):
            return None

        monkeypatch.setattr(user_service, "get_user_by_phone", fake_missing_user, raising=True)
        missing_response = client.post("/api/auth/login", json=payload)
        assert missing_response.status_code == 401
        assert missing_response.json()["detail"] == wrong_password_detail

    def test_send_verification(self, monkeypatch):
        """Test sending verification code."""
        client = TestClient(app)

        def fake_normalize_phone_number(phone):
            return "+15551234567"

        async def fake_get_user_by_phone(session, phone):
            return {"id": 1, "phone_number": phone, "is_verified": True}

        async def fake_create_verification_code(session, **kwargs):
            return True

        monkeypatch.setattr(
            auth_service, "normalize_phone_number", fake_normalize_phone_number, raising=True
        )
        monkeypatch.setattr(
            user_service, "get_user_by_phone", fake_get_user_by_phone, raising=True
        )
        monkeypatch.setattr(
            user_service, "create_verification_code", fake_create_verification_code, raising=True
        )

        payload = {"phone_number": "+15551234567"}
        response = client.post("/api/auth/send-verification", json=payload)
        assert response.status_code == 200
        assert response.json()["status"] == "success"

    def test_verify_phone_success(self, monkeypatch):
        """Test successful phone verification."""
        client = TestClient(app)

        def fake_normalize_phone_number(phone):
            return "+15551234567"

        async def fake_get_user_by_phone(session, phone):
            return {"id": 1, "phone_number": phone, "failed_verification_attempts": 0}

        async def fake_verify_and_mark_code_used(session, phone, code):
            return {"password_hash": "hash", "name": "Test User"}

        async def fake_check_phone_exists(session, phone):
            return False

        async def fake_create_user(session, **kwargs):
            return 1

        async def fake_get_user_by_id(session, user_id):
            return {"id": user_id, "phone_number": "+15551234567", "is_verified": True}

        async def fake_upsert_user_player(session, user_id, **kwargs):
            return {"id": 1, "user_id": user_id, "full_name": "Test User"}

        async def fake_reset_failed_attempts(session, user_id):
            pass

        async def fake_create_refresh_token(
            session, user_id, token, expires_at, *, session_version=0
        ):
            return True

        monkeypatch.setattr(
            auth_service, "normalize_phone_number", fake_normalize_phone_number, raising=True
        )
        monkeypatch.setattr(
            user_service, "get_user_by_phone", fake_get_user_by_phone, raising=True
        )
        monkeypatch.setattr(
            user_service, "verify_and_mark_code_used", fake_verify_and_mark_code_used, raising=True
        )
        monkeypatch.setattr(
            user_service, "check_phone_exists", fake_check_phone_exists, raising=True
        )
        monkeypatch.setattr(user_service, "create_user", fake_create_user, raising=True)
        monkeypatch.setattr(user_service, "get_user_by_id", fake_get_user_by_id, raising=True)
        monkeypatch.setattr(
            data_service, "upsert_user_player", fake_upsert_user_player, raising=True
        )
        monkeypatch.setattr(
            user_service, "reset_failed_attempts", fake_reset_failed_attempts, raising=True
        )
        monkeypatch.setattr(
            user_service, "create_refresh_token", fake_create_refresh_token, raising=True
        )

        async def fake_get_player_by_user_id(session, user_id):
            return {"id": 1, "user_id": user_id, "gender": "M", "level": "intermediate"}

        monkeypatch.setattr(
            data_service, "get_player_by_user_id", fake_get_player_by_user_id, raising=True
        )

        payload = {"phone_number": "+15551234567", "code": "123456"}
        response = client.post("/api/auth/verify-phone", json=payload)
        assert response.status_code == 200
        assert "access_token" in response.json()

    def test_verify_phone_invalid_code(self, monkeypatch):
        """Test phone verification with invalid code."""
        client = TestClient(app)

        def fake_normalize_phone_number(phone):
            return "+15551234567"

        async def fake_get_user_by_phone(session, phone):
            return {"id": 1, "phone_number": phone, "failed_verification_attempts": 0}

        async def fake_verify_and_mark_code_used(session, phone, code):
            return None

        async def fake_increment_failed_attempts(session, phone):
            pass

        monkeypatch.setattr(
            auth_service, "normalize_phone_number", fake_normalize_phone_number, raising=True
        )
        monkeypatch.setattr(
            user_service, "get_user_by_phone", fake_get_user_by_phone, raising=True
        )
        monkeypatch.setattr(
            user_service, "verify_and_mark_code_used", fake_verify_and_mark_code_used, raising=True
        )
        monkeypatch.setattr(
            user_service, "increment_failed_attempts", fake_increment_failed_attempts, raising=True
        )

        payload = {"phone_number": "+15551234567", "code": "000000"}
        response = client.post("/api/auth/verify-phone", json=payload)
        assert response.status_code == 401

    def test_refresh_token_success(self, monkeypatch):
        """Test successful token refresh with rotation."""
        client = TestClient(app)

        async def fake_get_refresh_token(session, token):
            expires_at = (utcnow() + timedelta(days=7)).isoformat()
            return {"user_id": 1, "token": token, "expires_at": expires_at}

        async def fake_get_user_by_id(session, user_id):
            return {"id": user_id, "phone_number": "+15551234567", "is_verified": True}

        async def fake_delete_refresh_token(session, token):
            return True

        async def fake_create_refresh_token(
            session, user_id, token, expires_at, *, session_version=0
        ):
            return True

        monkeypatch.setattr(
            user_service, "get_refresh_token", fake_get_refresh_token, raising=True
        )
        monkeypatch.setattr(user_service, "get_user_by_id", fake_get_user_by_id, raising=True)
        monkeypatch.setattr(
            user_service, "delete_refresh_token", fake_delete_refresh_token, raising=True
        )
        monkeypatch.setattr(
            user_service, "create_refresh_token", fake_create_refresh_token, raising=True
        )

        payload = {"refresh_token": "valid_token"}
        response = client.post("/api/auth/refresh", json=payload)
        assert response.status_code == 200
        data = response.json()
        assert "access_token" in data
        assert "refresh_token" in data

    def test_refresh_token_expired(self, monkeypatch):
        """Test refresh with expired token."""
        client = TestClient(app)

        async def fake_get_refresh_token(session, token):
            expires_at = (utcnow() - timedelta(days=1)).isoformat()
            return {"user_id": 1, "token": token, "expires_at": expires_at}

        async def fake_delete_refresh_token(session, token):
            return True

        monkeypatch.setattr(
            user_service, "get_refresh_token", fake_get_refresh_token, raising=True
        )
        monkeypatch.setattr(
            user_service, "delete_refresh_token", fake_delete_refresh_token, raising=True
        )

        payload = {"refresh_token": "expired_token"}
        response = client.post("/api/auth/refresh", json=payload)
        assert response.status_code == 401

    def test_check_phone_is_retired(self, monkeypatch):
        """Account discovery endpoint no longer reveals registration state."""
        client = TestClient(app)

        def fake_normalize_phone_number(phone):
            return "+15551234567"

        async def fake_get_user_by_phone(session, phone):
            return {"id": 1, "phone_number": phone, "is_verified": True}

        monkeypatch.setattr(
            auth_service, "normalize_phone_number", fake_normalize_phone_number, raising=True
        )
        monkeypatch.setattr(
            user_service, "get_user_by_phone", fake_get_user_by_phone, raising=True
        )

        response = client.get("/api/auth/check-phone?phone_number=+15551234567")
        assert response.status_code == 410
        assert response.json()["detail"] == "This endpoint is no longer available."

    def test_get_me(self, monkeypatch):
        """Test get current user endpoint."""
        client, headers = make_client_with_auth(monkeypatch)

        async def fake_get_user_by_id(session, user_id):
            return {
                "id": user_id,
                "phone_number": "+10000000000",
                "name": "Test User",
                "email": "test@example.com",
                "is_verified": True,
                "created_at": "2020-01-01T00:00:00Z",
            }

        monkeypatch.setattr(user_service, "get_user_by_id", fake_get_user_by_id, raising=True)

        async def fake_account_status(session, user_id):
            return {"account_status": "active"}

        monkeypatch.setattr(
            moderation_service, "account_status", fake_account_status, raising=True
        )

        response = client.get("/api/auth/me", headers=headers)
        assert response.status_code == 200
        assert response.json()["phone_number"] == "+10000000000"


class TestGoogleAuthEndpoint:
    """Tests for POST /api/auth/google endpoint."""

    def _setup_google_mocks(
        self,
        monkeypatch,
        *,
        google_info,
        user_by_google_id=None,
        user_by_email=None,
        created_user_id=10,
    ):
        """Set up common mocks for Google auth tests."""
        client = TestClient(app)

        monkeypatch.setattr(
            auth_service,
            "verify_google_id_token",
            lambda token: google_info,
            raising=True,
        )
        monkeypatch.setattr(
            user_service,
            "get_user_by_google_id",
            lambda session, gid: _async(user_by_google_id),
            raising=True,
        )
        monkeypatch.setattr(
            user_service,
            "get_user_by_email",
            lambda session, email: _async(user_by_email),
            raising=True,
        )
        monkeypatch.setattr(
            user_service,
            "create_google_user",
            lambda session, **kw: _async(created_user_id),
            raising=True,
        )
        monkeypatch.setattr(
            data_service,
            "upsert_user_player",
            lambda session, **kw: _async({"id": 100, "user_id": kw.get("user_id")}),
            raising=True,
        )

        async def fake_get_user_by_id(session, uid):
            return {
                "id": uid,
                "phone_number": None,
                "email": google_info["email"],
                "is_verified": True,
                "auth_provider": "google",
                "created_at": "2020-01-01T00:00:00Z",
            }

        monkeypatch.setattr(user_service, "get_user_by_id", fake_get_user_by_id, raising=True)
        monkeypatch.setattr(
            user_service,
            "create_refresh_token",
            lambda session, uid, tok, exp, **kwargs: _async(True),
            raising=True,
        )
        monkeypatch.setattr(
            data_service,
            "get_player_by_user_id",
            lambda session, uid: _async({"id": 100, "gender": "male", "level": "AA"}),
            raising=True,
        )

        return client

    def test_google_auth_new_user(self, monkeypatch):
        """Test Google auth creates new user + player when no existing account."""
        google_info = {
            "sub": "g123",
            "email": "new@example.com",
            "name": "New User",
            "email_verified": True,
            "picture": None,
        }
        client = self._setup_google_mocks(monkeypatch, google_info=google_info)

        response = client.post(
            "/api/auth/google",
            json={"id_token": "valid_token", "eligibility_token": _eligibility_token()},
        )
        assert response.status_code == 200
        data = response.json()
        assert "access_token" in data
        assert "refresh_token" in data
        assert data["auth_provider"] == "google"
        assert data["is_verified"] is True

    def test_google_auth_existing_google_id(self, monkeypatch):
        """Test Google auth logs in existing user found by google_id."""
        existing_user = {
            "id": 5,
            "phone_number": None,
            "email": "exists@example.com",
            "is_verified": True,
            "auth_provider": "google",
            "created_at": "2020-01-01T00:00:00Z",
        }
        google_info = {
            "sub": "g_existing",
            "email": "exists@example.com",
            "name": "Exists",
            "email_verified": True,
            "picture": None,
        }
        client = self._setup_google_mocks(
            monkeypatch, google_info=google_info, user_by_google_id=existing_user
        )

        # Override get_user_by_id to not be called for creation path
        monkeypatch.setattr(
            user_service,
            "get_user_by_id",
            lambda session, uid: _async(existing_user),
            raising=True,
        )

        response = client.post("/api/auth/google", json={"id_token": "valid_token"})
        assert response.status_code == 200
        assert response.json()["user_id"] == 5

    def test_google_auth_email_conflict_409(self, monkeypatch):
        """Test Google auth returns 409 when email belongs to another account."""
        existing_phone_user = {
            "id": 3,
            "phone_number": "+15551234567",
            "email": "taken@example.com",
            "is_verified": True,
            "auth_provider": "phone",
        }
        google_info = {
            "sub": "g_new",
            "email": "taken@example.com",
            "name": "Conflict",
            "email_verified": True,
            "picture": None,
        }
        client = self._setup_google_mocks(
            monkeypatch, google_info=google_info, user_by_email=existing_phone_user
        )

        response = client.post("/api/auth/google", json={"id_token": "valid_token"})
        assert response.status_code == 409
        assert "already exists" in response.json()["detail"]

    def test_google_auth_invalid_token_401(self, monkeypatch):
        """Test Google auth returns 401 for invalid/expired token."""
        client = TestClient(app)

        def fake_verify_raises(token):
            raise ValueError("Invalid Google ID token")

        monkeypatch.setattr(
            auth_service, "verify_google_id_token", fake_verify_raises, raising=True
        )

        response = client.post("/api/auth/google", json={"id_token": "bad_token"})
        assert response.status_code == 401
        assert "Invalid Google ID token" in response.json()["detail"]

    def test_google_auth_unexpected_error_generic_500(self, monkeypatch):
        """Test Google auth returns generic 500 message (no internal details leaked)."""
        client = TestClient(app)

        def fake_verify_raises(token):
            raise RuntimeError("SECRET_INTERNAL_ERROR_DETAIL")

        monkeypatch.setattr(
            auth_service, "verify_google_id_token", fake_verify_raises, raising=True
        )

        response = client.post("/api/auth/google", json={"id_token": "valid_token"})
        assert response.status_code == 500
        assert "SECRET_INTERNAL_ERROR_DETAIL" not in response.text
        assert response.json()["detail"]["code"] == "internal_error"
        assert response.json()["detail"]["request_id"]


class TestAppleAuthEndpoint:
    """Tests for POST /api/auth/apple endpoint."""

    def _setup_apple_mocks(
        self,
        monkeypatch,
        *,
        apple_info,
        user_by_apple_id=None,
        user_by_email=None,
        created_user_id=10,
    ):
        """Set up common mocks for Apple auth tests."""
        client = TestClient(app)

        monkeypatch.setattr(
            auth_service,
            "verify_apple_id_token",
            lambda token: apple_info,
            raising=True,
        )
        monkeypatch.setattr(
            user_service,
            "get_user_by_apple_id",
            lambda session, aid: _async(user_by_apple_id),
            raising=True,
        )
        monkeypatch.setattr(
            user_service,
            "get_user_by_email",
            lambda session, email: _async(user_by_email),
            raising=True,
        )
        monkeypatch.setattr(
            user_service,
            "create_apple_user",
            lambda session, **kw: _async(created_user_id),
            raising=True,
        )
        monkeypatch.setattr(
            data_service,
            "upsert_user_player",
            lambda session, **kw: _async({"id": 100, "user_id": kw.get("user_id")}),
            raising=True,
        )

        async def fake_get_user_by_id(session, uid):
            return {
                "id": uid,
                "phone_number": None,
                "email": apple_info["email"],
                "is_verified": True,
                "auth_provider": "apple",
                "created_at": "2020-01-01T00:00:00Z",
            }

        monkeypatch.setattr(user_service, "get_user_by_id", fake_get_user_by_id, raising=True)
        monkeypatch.setattr(
            user_service,
            "create_refresh_token",
            lambda session, uid, tok, exp, **kwargs: _async(True),
            raising=True,
        )
        monkeypatch.setattr(
            data_service,
            "get_player_by_user_id",
            lambda session, uid: _async({"id": 100, "gender": "male", "level": "AA"}),
            raising=True,
        )

        return client

    def test_apple_auth_new_user(self, monkeypatch):
        """Test Apple auth creates new user + player when no existing account."""
        apple_info = {
            "sub": "a123.apple.user",
            "email": "new@example.com",
            "email_verified": True,
        }
        client = self._setup_apple_mocks(monkeypatch, apple_info=apple_info)

        response = client.post(
            "/api/auth/apple",
            json={"id_token": "valid_token", "eligibility_token": _eligibility_token()},
        )
        assert response.status_code == 200
        data = response.json()
        assert "access_token" in data
        assert "refresh_token" in data
        assert data["auth_provider"] == "apple"
        assert data["is_verified"] is True

    def test_apple_auth_existing_apple_id(self, monkeypatch):
        """Test Apple auth logs in existing user found by apple_id."""
        existing_user = {
            "id": 5,
            "phone_number": None,
            "email": "exists@example.com",
            "is_verified": True,
            "auth_provider": "apple",
            "created_at": "2020-01-01T00:00:00Z",
        }
        apple_info = {
            "sub": "a_existing.apple.user",
            "email": "exists@example.com",
            "email_verified": True,
        }
        client = self._setup_apple_mocks(
            monkeypatch, apple_info=apple_info, user_by_apple_id=existing_user
        )

        # Override get_user_by_id to not be called for creation path
        monkeypatch.setattr(
            user_service,
            "get_user_by_id",
            lambda session, uid: _async(existing_user),
            raising=True,
        )

        response = client.post("/api/auth/apple", json={"id_token": "valid_token"})
        assert response.status_code == 200
        assert response.json()["user_id"] == 5

    def test_apple_auth_email_conflict_409(self, monkeypatch):
        """Test Apple auth returns 409 when email belongs to another account."""
        existing_phone_user = {
            "id": 3,
            "phone_number": "+15551234567",
            "email": "taken@example.com",
            "is_verified": True,
            "auth_provider": "phone",
        }
        apple_info = {
            "sub": "a_new.apple.user",
            "email": "taken@example.com",
            "email_verified": True,
        }
        client = self._setup_apple_mocks(
            monkeypatch, apple_info=apple_info, user_by_email=existing_phone_user
        )

        response = client.post("/api/auth/apple", json={"id_token": "valid_token"})
        assert response.status_code == 409
        assert response.json()["detail"]["code"] == "APPLE_AUTH_CONFLICT"

    def test_apple_auth_invalid_token_401(self, monkeypatch):
        """Test Apple auth returns 401 for invalid/expired token."""
        client = TestClient(app)

        def fake_verify_raises(token):
            raise ValueError("Invalid Apple ID token")

        monkeypatch.setattr(
            auth_service, "verify_apple_id_token", fake_verify_raises, raising=True
        )

        response = client.post("/api/auth/apple", json={"id_token": "bad_token"})
        assert response.status_code == 401
        assert response.json()["detail"]["code"] == "APPLE_AUTH_RETRY"

    def test_apple_auth_unexpected_error_generic_500(self, monkeypatch):
        """Test Apple auth returns generic 500 message (no internal details leaked)."""
        client = TestClient(app)

        def fake_verify_raises(token):
            raise RuntimeError("SECRET_INTERNAL_ERROR_DETAIL")

        monkeypatch.setattr(
            auth_service, "verify_apple_id_token", fake_verify_raises, raising=True
        )

        response = client.post("/api/auth/apple", json={"id_token": "valid_token"})
        assert response.status_code == 500
        assert "SECRET_INTERNAL_ERROR_DETAIL" not in response.text
        assert response.json()["detail"]["code"] == "internal_error"
        assert response.json()["detail"]["request_id"]


# ============================================================================
# League Endpoints Tests
# ============================================================================


class TestLeagueEndpoints:
    """Tests for league endpoints."""

    def test_create_league(self, monkeypatch):
        """Test creating a league."""
        client, headers = make_client_with_auth(monkeypatch, phone="+10000000001", user_id=2)
        captured = {}

        async def fake_get_setting(session, key):
            return "+10000000000"  # Not admin

        async def fake_get_player_by_user_id(session, user_id):
            return {"id": 1, "user_id": user_id}

        async def fake_create_league(session, **kwargs):
            captured.update(kwargs)
            return {
                "id": 1,
                "name": "Test League",
                "description": "Test",
                "created_at": datetime.now().isoformat(),
                "updated_at": datetime.now().isoformat(),
            }

        monkeypatch.setattr(data_service, "get_setting", fake_get_setting, raising=True)
        monkeypatch.setattr(
            data_service, "get_player_by_user_id", fake_get_player_by_user_id, raising=True
        )
        monkeypatch.setattr(data_service, "create_league", fake_create_league, raising=True)

        payload = {
            "name": "Test League",
            "description": "Test",
            "is_open": True,
            "is_public": False,
        }
        response = client.post("/api/leagues", json=payload, headers=headers)
        assert response.status_code == 200
        assert response.json()["name"] == "Test League"
        assert captured["is_public"] is False

    def test_list_leagues(self, monkeypatch):
        """Test listing leagues."""
        client = TestClient(app)

        async def fake_list_leagues(session):
            return [{"id": 1, "name": "League 1"}, {"id": 2, "name": "League 2"}]

        monkeypatch.setattr(data_service, "list_leagues", fake_list_leagues, raising=True)

        response = client.get("/api/leagues")
        assert response.status_code == 200
        assert len(response.json()) == 2

    def test_get_league(self, monkeypatch):
        """Test getting a specific league."""
        client, headers = make_client_with_auth(monkeypatch)

        async def fake_get_league_detail(session, league_id, user_id):
            return {
                "id": league_id,
                "name": "Test League",
                "description": None,
                "location_id": None,
                "location_name": None,
                "is_open": True,
                "is_public": True,
                "whatsapp_group_id": "members-only-group-id",
                "gender": None,
                "level": None,
                "created_at": None,
                "updated_at": None,
                "home_courts": [],
                "member_count": 0,
                "season_count": 0,
                "current_season_id": None,
                "current_season_name": None,
                "is_active": False,
                "user_role": None,
                "user_rank": None,
                "user_wins": None,
                "user_losses": None,
                "user_rating": None,
            }

        monkeypatch.setattr(
            data_service, "get_league_detail", fake_get_league_detail, raising=True
        )

        response = client.get("/api/leagues/1", headers=headers)
        assert response.status_code == 200
        assert response.json()["id"] == 1
        assert response.json()["whatsapp_group_id"] is None

    def test_update_league(self, monkeypatch):
        """An authorized partial update forwards only explicitly supplied fields."""
        client, headers = make_client_with_auth(monkeypatch)
        captured = {}

        async def fake_get_league(session, league_id):
            return {"id": league_id, "name": "Old Name"}

        async def fake_update_league(session, **kwargs):
            captured.update(kwargs)
            return {
                "id": 1,
                "name": "Updated Name",
                "created_at": datetime.now().isoformat(),
                "updated_at": datetime.now().isoformat(),
            }

        async def fake_has_league_role(session, user_id, league_id, role):
            return True

        # Mock the league admin check
        monkeypatch.setattr(
            auth_dependencies, "_has_league_role", fake_has_league_role, raising=True
        )
        monkeypatch.setattr(data_service, "get_league", fake_get_league, raising=True)
        monkeypatch.setattr(data_service, "update_league", fake_update_league, raising=True)

        payload = {"name": "Updated Name"}
        response = client.put("/api/leagues/1", json=payload, headers=headers)
        assert response.status_code == 200
        assert response.json()["name"] == "Updated Name"
        assert captured == {"league_id": 1, "name": "Updated Name"}

    def test_update_league_visibility_requires_admin(self, monkeypatch):
        """A non-admin cannot change a league's discovery visibility."""
        client, headers = make_client_with_auth(monkeypatch)

        async def fake_is_system_admin(session, user_id):
            return False

        async def fake_has_league_role(session, user_id, league_id, required_role):
            return False

        monkeypatch.setattr(
            auth_dependencies, "_is_system_admin", fake_is_system_admin, raising=True
        )
        monkeypatch.setattr(
            auth_dependencies, "_has_league_role", fake_has_league_role, raising=True
        )

        response = client.put(
            "/api/leagues/1",
            json={"is_public": False},
            headers=headers,
        )
        assert response.status_code == 403

    def test_delete_league(self, monkeypatch):
        """Test deleting a league."""
        client, headers = make_client_with_auth(monkeypatch)

        async def fake_delete_league(session, league_id):
            return True

        async def fake_has_league_role(session, user_id, league_id, role):
            return True

        monkeypatch.setattr(
            auth_dependencies, "_has_league_role", fake_has_league_role, raising=True
        )
        monkeypatch.setattr(data_service, "delete_league", fake_delete_league, raising=True)

        response = client.delete("/api/leagues/1", headers=headers)
        assert response.status_code == 200


# ============================================================================
# Player Endpoints Tests
# ============================================================================


class TestPlayerEndpoints:
    """Tests for player endpoints."""

    # Removed test_list_players - simple database query doesn't need testing
    # The create/update player tests are more valuable

    def test_create_player(self, monkeypatch):
        """Test creating a player."""
        client, headers = make_client_with_auth(monkeypatch)

        async def fake_get_or_create_player(session, name):
            return 1

        monkeypatch.setattr(
            data_service, "get_or_create_player", fake_get_or_create_player, raising=True
        )

        payload = {"name": "New Player"}
        response = client.post("/api/players", json=payload, headers=headers)
        assert response.status_code == 200
        assert response.json()["status"] == "success"

    def test_get_player_stats(self, monkeypatch):
        """Test getting player statistics by player ID."""
        client = TestClient(app)
        app.dependency_overrides[auth_dependencies.require_verified_player] = lambda: {
            "id": 1,
            "player_id": 123,
        }

        async def fake_get_player_stats_by_id(session, player_id):
            return {
                "player_id": player_id,
                "total_games": 10,
                "wins": 7,
                "losses": 3,
                "win_rate": 70.0,
                "current_elo": 1250,
            }

        monkeypatch.setattr(
            data_service, "get_player_stats_by_id", fake_get_player_stats_by_id, raising=True
        )

        try:
            response = client.get("/api/players/123/stats")
        finally:
            app.dependency_overrides.pop(auth_dependencies.require_verified_player, None)
        assert response.status_code == 200
        assert response.json()["player_id"] == 123

    def test_get_user_player(self, monkeypatch):
        """Test getting current user's player profile."""
        client, headers = make_client_with_auth(monkeypatch)

        async def fake_get_player_by_user_id_with_stats(session, user_id):
            return {
                "id": 1,
                "user_id": user_id,
                "full_name": "Test User",
                "level": "Open",
                "gender": "male",
                "nickname": None,
                "date_of_birth": None,
                "height": None,
                "preferred_side": None,
                "location_id": None,
                "stats": {
                    "current_rating": 1200.0,
                    "total_games": 0,
                    "total_wins": 0,
                },
            }

        monkeypatch.setattr(
            data_service,
            "get_player_by_user_id_with_stats",
            fake_get_player_by_user_id_with_stats,
            raising=True,
        )

        response = client.get("/api/users/me/player", headers=headers)
        assert response.status_code == 200
        assert response.json() is not None
        assert response.json()["full_name"] == "Test User"

    def test_update_user_player(self, monkeypatch):
        """Test updating user's player profile."""
        client, headers = make_client_with_auth(monkeypatch)

        async def fake_get_current_player(session, user_id):
            return None

        async def fake_upsert_user_player(session, user_id, **kwargs):
            return {
                "id": 1,
                "user_id": user_id,
                "full_name": kwargs.get("full_name", "Test User"),
                "level": kwargs.get("level", "Open"),
                "created_at": datetime.now().isoformat(),
                "updated_at": datetime.now().isoformat(),
            }

        monkeypatch.setattr(
            data_service,
            "get_player_by_user_id_with_stats",
            fake_get_current_player,
            raising=True,
        )
        monkeypatch.setattr(
            data_service, "upsert_user_player", fake_upsert_user_player, raising=True
        )

        payload = {"full_name": "Updated Name", "level": "AA"}
        response = client.put("/api/users/me/player", json=payload, headers=headers)
        assert response.status_code == 200
        assert response.json()["full_name"] == "Updated Name"


# ============================================================================
# Match Endpoints Tests
# ============================================================================


class TestMatchEndpoints:
    """Tests for match endpoints."""

    # Removed test_list_matches - redundant with test_query_matches

    def test_create_match_no_session_no_league_creates_non_league_session(self, monkeypatch):
        """Test POST /api/matches with no session_id or league_id creates non-league session and match."""
        client, headers = make_client_with_auth(monkeypatch, user_id=1)

        created_sessions = []

        async def fake_create_session(session, date, name=None, court_id=None, created_by=None):
            created_sessions.append({"date": date, "created_by": created_by})
            return {
                "id": 999,
                "date": date,
                "name": "Test Session",
                "status": "ACTIVE",
                "code": "ABC123",
                "season_id": None,
                "court_id": court_id,
                "created_by": created_by,
            }

        async def fake_get_player_by_user_id(session, user_id):
            return {"id": 1, "user_id": user_id, "full_name": "Test Player"}

        async def fake_create_match_async(session, match_request, session_id):
            return 1001

        async def fake_require_active_players(session, player_ids):
            return None

        monkeypatch.setattr(data_service, "create_session", fake_create_session, raising=True)
        monkeypatch.setattr(
            data_service, "get_player_by_user_id", fake_get_player_by_user_id, raising=True
        )
        monkeypatch.setattr(
            data_service, "create_match_async", fake_create_match_async, raising=True
        )
        monkeypatch.setattr(
            matches_routes,
            "require_active_players",
            fake_require_active_players,
            raising=True,
        )

        payload = {
            "team1_player1_id": 1,
            "team1_player2_id": 2,
            "team2_player1_id": 3,
            "team2_player2_id": 4,
            "team1_score": 21,
            "team2_score": 19,
        }
        response = client.post("/api/matches", json=payload, headers=headers)
        assert response.status_code == 200
        data = response.json()
        assert data.get("status") == "success"
        assert data.get("match_id") == 1001
        assert data.get("session_id") == 999
        assert len(created_sessions) == 1
        assert created_sessions[0]["created_by"] == 1

    def test_query_matches(self, monkeypatch):
        """Test querying matches."""
        client, headers = make_client_with_auth(monkeypatch)

        async def fake_query_matches(session, body, user=None):
            return [{"id": 1, "team1_score": 21, "team2_score": 19}]

        monkeypatch.setattr(data_service, "query_matches", fake_query_matches, raising=True)

        payload = {"limit": 10, "league_id": 1}
        response = client.post("/api/matches/search", json=payload, headers=headers)
        assert response.status_code == 200
        assert isinstance(response.json(), list)

    def test_get_elo_timeline(self, monkeypatch):
        """Test getting ELO timeline."""
        client, headers = make_client_with_auth(monkeypatch)

        async def fake_get_elo_timeline(session):
            return [
                {"player": "Player 1", "date": "2024-01-01", "elo": 1200},
                {"player": "Player 1", "date": "2024-01-02", "elo": 1220},
            ]

        monkeypatch.setattr(data_service, "get_elo_timeline", fake_get_elo_timeline, raising=True)

        response = client.get("/api/elo-timeline", headers=headers)
        assert response.status_code == 200
        assert len(response.json()) == 2


# ============================================================================
# Rankings and Stats Endpoints Tests
# ============================================================================


class TestStatsEndpoints:
    """Tests for statistics and rankings endpoints."""

    def test_get_rankings(self, monkeypatch):
        """Test getting player rankings."""
        client, headers = make_client_with_auth(monkeypatch)

        async def fake_get_rankings(session, body=None):
            return [
                {"Name": "Player 1", "Points": 30, "ELO": 1300},
                {"Name": "Player 2", "Points": 25, "ELO": 1250},
            ]

        monkeypatch.setattr(data_service, "get_rankings", fake_get_rankings, raising=True)

        # Rankings endpoint is POST, not GET
        response = client.post("/api/rankings", json={"league_id": 1}, headers=headers)
        assert response.status_code == 200
        assert len(response.json()) == 2

    def test_recalculate_stats(self, monkeypatch):
        """Test recalculating statistics."""
        from backend.api.routes import calc as routes_calc

        client, headers = make_client_with_auth(monkeypatch)

        # Mock the stats queue
        class FakeQueue:
            async def enqueue_calculation(self, session, calc_type, league_id=None):
                return 123

        fake_queue = FakeQueue()
        # Patch in the calc sub-router module namespace since get_stats_queue is imported at the top
        monkeypatch.setattr(routes_calc, "get_stats_queue", lambda: fake_queue, raising=True)

        response = client.post("/api/calculate", headers=headers)
        assert response.status_code == 200
        assert response.json()["status"] == "queued"
        assert "job_id" in response.json()
        assert response.json()["job_id"] == 123


# ============================================================================
# Session Endpoints Tests
# ============================================================================


class TestSessionEndpoints:
    """Tests for session endpoints.

    Note: Session API endpoints are tested more thoroughly in test_data_service_crud.py
    which tests the underlying data_service functions. These route tests verify
    basic endpoint availability and auth requirements.
    """

    def test_get_open_sessions_requires_auth(self):
        """Test that open sessions endpoint requires authentication."""
        client = TestClient(app)
        response = client.get("/api/sessions/open")
        assert response.status_code == 401

    def test_get_session_by_code_requires_auth(self):
        """Test that session by code endpoint requires authentication."""
        client = TestClient(app)
        response = client.get("/api/sessions/by-code/ABC12345")
        assert response.status_code == 401

    def test_create_session_requires_auth(self):
        """Test that create session endpoint requires authentication."""
        client = TestClient(app)
        response = client.post("/api/sessions", json={"name": "Test"})
        assert response.status_code == 401

    def test_join_session_requires_auth(self):
        """Test that join session endpoint requires authentication."""
        client = TestClient(app)
        response = client.post("/api/sessions/join", json={"code": "ABC12345"})
        assert response.status_code == 401

    def test_get_session_participants_requires_auth(self):
        """Test that session participants endpoint requires authentication."""
        client = TestClient(app)
        response = client.get("/api/sessions/1/participants")
        assert response.status_code == 401


# ============================================================================
# Settings Endpoints Tests
# ============================================================================


class TestSettingsEndpoints:
    """Tests for settings endpoints."""

    def test_get_setting(self, monkeypatch):
        """Test getting a setting."""
        client, headers = make_client_with_auth(monkeypatch)

        async def fake_get_setting(session, key):
            if key == "test_key":
                return "test_value"
            if key == "system_admin_phone_numbers":
                return "+10000000000"
            return None

        monkeypatch.setattr(data_service, "get_setting", fake_get_setting, raising=True)

        response = client.get("/api/settings/test_key", headers=headers)
        assert response.status_code == 200
        assert response.json()["value"] == "test_value"

    def test_set_setting(self, monkeypatch):
        """Test setting a setting."""
        client, headers = make_client_with_auth(monkeypatch)

        _store = {}

        async def fake_get_setting(session, key):
            if key == "system_admin_phone_numbers":
                return "+10000000000"
            return _store.get(key)

        async def fake_set_setting(session, key, value):
            _store[key] = value

        monkeypatch.setattr(data_service, "get_setting", fake_get_setting, raising=True)
        monkeypatch.setattr(data_service, "set_setting", fake_set_setting, raising=True)

        payload = {"value": "new_value"}
        response = client.put("/api/settings/test_key", json=payload, headers=headers)
        assert response.status_code == 200
        assert response.json()["success"] is True


# ============================================================================
# Photo Job Stream (SSE) Endpoint Tests
# ============================================================================


class TestPhotoJobStreamEndpoint:
    """Tests for GET .../photo-jobs/{job_id}/stream SSE endpoint."""

    @pytest.fixture(autouse=True)
    def _enable_scoresheets(self, monkeypatch):
        monkeypatch.setattr(
            "backend.api.routes.feature_flags.resolve", AsyncMock(return_value=True)
        )

    def test_stream_requires_auth(self):
        """Stream endpoint returns 401 without auth (HTTPBearer auto_error)."""
        client = TestClient(app)
        response = client.get("/api/leagues/1/matches/photo-jobs/1/stream")
        assert response.status_code == 401

    def test_stream_404_unknown_job(self, monkeypatch):
        """Stream endpoint returns 404 when job not found."""
        client, headers = make_client_with_auth(monkeypatch)

        async def fake_get_photo_match_job(session, job_id):
            return None

        async def fake_has_league_role(session, user_id, league_id, role):
            return True

        monkeypatch.setattr(
            photo_match_service, "get_photo_match_job", fake_get_photo_match_job, raising=True
        )
        monkeypatch.setattr(
            auth_dependencies, "_has_league_role", fake_has_league_role, raising=True
        )

        response = client.get("/api/leagues/1/matches/photo-jobs/999/stream", headers=headers)
        assert response.status_code == 404

    def test_stream_200_partial_then_done(self, monkeypatch):
        """Stream endpoint returns 200 and SSE events (partial, then done)."""
        client, headers = make_client_with_auth(monkeypatch)
        mock_job = type("Job", (), {"id": 1, "league_id": 1, "session_id": "s1"})()

        async def fake_get_photo_match_job(session, job_id):
            return mock_job

        async def fake_stream_events(job_id, league_id, session_id, **kwargs):
            yield ("partial", {"partial_matches": [{"t1": [], "t2": [], "s": "21-19"}]})
            yield ("done", {"status": "COMPLETED", "result": {"matches": []}})

        async def fake_has_league_role(session, user_id, league_id, role):
            return True

        monkeypatch.setattr(
            photo_match_service, "get_photo_match_job", fake_get_photo_match_job, raising=True
        )
        monkeypatch.setattr(
            photo_match_service, "stream_photo_job_events", fake_stream_events, raising=True
        )
        monkeypatch.setattr(
            auth_dependencies, "_has_league_role", fake_has_league_role, raising=True
        )

        response = client.get("/api/leagues/1/matches/photo-jobs/1/stream", headers=headers)
        assert response.status_code == 200
        assert response.headers.get("content-type", "").startswith("text/event-stream")
        body = response.text
        assert "event: partial" in body
        assert "event: done" in body
        assert "partial_matches" in body


# ============================================================================
# Health Endpoint Tests
# ============================================================================


class TestHealthEndpoint:
    """Tests for health check endpoint."""

    def test_health_check(self):
        """Test health check endpoint."""
        client = TestClient(app)
        response = client.get("/api/health")
        assert response.status_code == 200
        assert response.json()["status"] == "healthy"
