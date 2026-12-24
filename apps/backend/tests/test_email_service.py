"""
Tests for email_service — is_enabled() checks and send_feedback_email().

Mocks Resend's HTTP submission helper and settings_service.get_bool_setting.
"""

import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from datetime import datetime

from backend.services import email_service


# ============================================================================
# get_bool_env helper
# ============================================================================


class TestGetBoolEnv:
    """Tests for email_service.get_bool_env()."""

    def test_true_variants(self, monkeypatch):
        """'true', '1', 'yes' (case-insensitive) all return True."""
        for val in ("true", "True", "TRUE", "1", "yes", "YES", "Yes"):
            monkeypatch.setenv("TEST_BOOL_KEY", val)
            assert email_service.get_bool_env("TEST_BOOL_KEY") is True

    def test_false_variants(self, monkeypatch):
        """'false', '0', 'no' and other strings return False."""
        for val in ("false", "False", "FALSE", "0", "no", "NO", "off", ""):
            monkeypatch.setenv("TEST_BOOL_KEY", val)
            assert email_service.get_bool_env("TEST_BOOL_KEY") is False

    def test_missing_key_returns_default_true(self, monkeypatch):
        """Missing env var returns the default (True)."""
        monkeypatch.delenv("TEST_BOOL_KEY", raising=False)
        assert email_service.get_bool_env("TEST_BOOL_KEY", default=True) is True

    def test_missing_key_returns_default_false(self, monkeypatch):
        """Missing env var returns the provided default (False)."""
        monkeypatch.delenv("TEST_BOOL_KEY", raising=False)
        assert email_service.get_bool_env("TEST_BOOL_KEY", default=False) is False


# ============================================================================
# is_enabled
# ============================================================================


@pytest.mark.asyncio
async def test_is_enabled_delegates_to_settings_service():
    """is_enabled() calls settings_service.get_bool_setting and returns its result."""
    with patch.object(
        email_service.settings_service,
        "get_bool_setting",
        new_callable=AsyncMock,
        return_value=True,
    ) as mock_get:
        result = await email_service.is_enabled(session=None)

    assert result is True
    mock_get.assert_awaited_once_with(
        None, "enable_email", env_var="ENABLE_EMAIL", default=True, fallback_to_cache=True
    )


@pytest.mark.asyncio
async def test_is_enabled_returns_false_when_db_override_false():
    """is_enabled() returns False when settings_service returns False."""
    with patch.object(
        email_service.settings_service,
        "get_bool_setting",
        new_callable=AsyncMock,
        return_value=False,
    ):
        result = await email_service.is_enabled(session=None)

    assert result is False


@pytest.mark.asyncio
async def test_is_enabled_falls_back_to_env_var_on_exception(monkeypatch):
    """is_enabled() falls back to the module-level ENABLE_EMAIL flag when settings_service raises."""
    monkeypatch.setattr(email_service, "ENABLE_EMAIL", False)

    with patch.object(
        email_service.settings_service,
        "get_bool_setting",
        new_callable=AsyncMock,
        side_effect=RuntimeError("db down"),
    ):
        result = await email_service.is_enabled(session=None)

    assert result is False


@pytest.mark.asyncio
async def test_is_enabled_falls_back_true_on_exception(monkeypatch):
    """is_enabled() falls back to ENABLE_EMAIL=True when settings raises."""
    monkeypatch.setattr(email_service, "ENABLE_EMAIL", True)

    with patch.object(
        email_service.settings_service,
        "get_bool_setting",
        new_callable=AsyncMock,
        side_effect=Exception("redis timeout"),
    ):
        result = await email_service.is_enabled(session=None)

    assert result is True


# ============================================================================
# send_feedback_email
# ============================================================================


@pytest.mark.asyncio
async def test_send_feedback_email_disabled_skips_resend():
    """When email is disabled, Resend is never called and True is returned."""
    with (
        patch.object(
            email_service.settings_service,
            "get_bool_setting",
            new_callable=AsyncMock,
            return_value=False,
        ),
        patch.object(email_service, "send_email_request", new_callable=AsyncMock) as send,
    ):
        result = await email_service.send_feedback_email(
            feedback_text="Awesome app!",
            session=None,
        )

    assert result is True
    send.assert_not_awaited()


@pytest.mark.asyncio
async def test_send_feedback_email_missing_api_key_returns_true(monkeypatch):
    """No RESEND_API_KEY configured returns True without raising."""
    monkeypatch.setattr(email_service, "RESEND_API_KEY", None)

    with (
        patch.object(
            email_service.settings_service,
            "get_bool_setting",
            new_callable=AsyncMock,
            return_value=True,
        ),
        patch.object(email_service, "send_email_request", new_callable=AsyncMock) as send,
    ):
        result = await email_service.send_feedback_email(
            feedback_text="Great!",
            session=None,
        )

    assert result is True
    send.assert_not_awaited()


@pytest.mark.asyncio
async def test_send_feedback_email_calls_resend_with_correct_fields(monkeypatch):
    """When enabled and API key present, Resend is called; 2xx returns True."""
    monkeypatch.setattr(email_service, "RESEND_API_KEY", "re_fake_key")
    monkeypatch.setattr(email_service, "ADMIN_EMAIL", "admin@example.com")

    mock_response = MagicMock()
    mock_response.status_code = 202

    send = AsyncMock(return_value=mock_response)

    with (
        patch.object(
            email_service.settings_service,
            "get_bool_setting",
            new_callable=AsyncMock,
            return_value=True,
        ),
        patch.object(email_service, "send_email_request", send),
    ):
        result = await email_service.send_feedback_email(
            feedback_text="This is feedback",
            contact_email="user@example.com",
            user_name="Alice",
            session=None,
        )

    assert result is True
    send.assert_awaited_once()
    assert send.await_args.args[0] == "admin@example.com"
    assert send.await_args.args[1] == "New Feedback Received - Beach League"
    assert "This is feedback" in send.await_args.args[2]


@pytest.mark.asyncio
async def test_send_feedback_email_includes_user_details(monkeypatch):
    """Email body includes user name, phone, contact email, and timestamp when provided."""
    monkeypatch.setattr(email_service, "RESEND_API_KEY", "re_fake_key")

    mock_response = MagicMock()
    mock_response.status_code = 202
    send = AsyncMock(return_value=mock_response)

    ts = datetime(2025, 3, 22, 12, 0, 0)

    with (
        patch.object(
            email_service.settings_service,
            "get_bool_setting",
            new_callable=AsyncMock,
            return_value=True,
        ),
        patch.object(email_service, "send_email_request", send),
    ):
        result = await email_service.send_feedback_email(
            feedback_text="Loved the tournament bracket!",
            contact_email="player@beach.com",
            user_name="Bob",
            user_phone="+15550001111",
            timestamp=ts,
            session=None,
        )

    assert result is True
    body = send.await_args.args[2]
    assert "User: Bob" in body
    assert "Phone: +15550001111" in body
    assert "Contact Email: player@beach.com" in body
    assert "Submitted: 2025-03-22 12:00:00 UTC" in body


@pytest.mark.asyncio
async def test_send_feedback_email_resend_error_status_returns_false(monkeypatch):
    """Resend 4xx/5xx response returns False without raising."""
    monkeypatch.setattr(email_service, "RESEND_API_KEY", "re_fake_key")

    mock_response = MagicMock()
    mock_response.status_code = 500
    send = AsyncMock(return_value=mock_response)

    with (
        patch.object(
            email_service.settings_service,
            "get_bool_setting",
            new_callable=AsyncMock,
            return_value=True,
        ),
        patch.object(email_service, "send_email_request", send),
    ):
        result = await email_service.send_feedback_email(
            feedback_text="Testing error handling",
            session=None,
        )

    assert result is False


@pytest.mark.asyncio
async def test_send_feedback_email_resend_raises_returns_false(monkeypatch):
    """Resend client exceptions return False without propagating."""
    monkeypatch.setattr(email_service, "RESEND_API_KEY", "re_fake_key")

    with (
        patch.object(
            email_service.settings_service,
            "get_bool_setting",
            new_callable=AsyncMock,
            return_value=True,
        ),
        patch.object(
            email_service,
            "send_email_request",
            new=AsyncMock(side_effect=Exception("network error")),
        ),
    ):
        result = await email_service.send_feedback_email(
            feedback_text="Exception test",
            session=None,
        )

    assert result is False


@pytest.mark.asyncio
async def test_send_feedback_email_anonymous_user(monkeypatch):
    """Anonymous feedback (no user_name) is handled without error."""
    monkeypatch.setattr(email_service, "RESEND_API_KEY", "re_fake_key")

    mock_response = MagicMock()
    mock_response.status_code = 200
    send = AsyncMock(return_value=mock_response)

    with (
        patch.object(
            email_service.settings_service,
            "get_bool_setting",
            new_callable=AsyncMock,
            return_value=True,
        ),
        patch.object(email_service, "send_email_request", send),
    ):
        result = await email_service.send_feedback_email(
            feedback_text="Anonymous feedback",
            session=None,
        )

    assert result is True
    send.assert_awaited_once()


@pytest.mark.asyncio
async def test_send_email_request_uses_resend_payload_and_idempotency(monkeypatch):
    monkeypatch.setenv("RESEND_API_KEY", "re_test")
    monkeypatch.setenv("RESEND_FROM_EMAIL", "Beach League <alerts@example.com>")
    response = MagicMock(status_code=200)
    post = AsyncMock(return_value=response)
    client = AsyncMock()
    client.__aenter__.return_value.post = post

    with patch.object(email_service.httpx, "AsyncClient", return_value=client):
        result = await email_service.send_email_request(
            "owner@example.com",
            "Subject",
            "Safe body",
            idempotency_key="moderation/42",
        )

    assert result is response
    post.assert_awaited_once_with(
        email_service.RESEND_API_URL,
        headers={
            "Authorization": "Bearer re_test",
            "Content-Type": "application/json",
            "Idempotency-Key": "moderation/42",
        },
        json={
            "from": "Beach League <alerts@example.com>",
            "to": ["owner@example.com"],
            "subject": "Subject",
            "text": "Safe body",
        },
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("enabled,key", [(False, "configured"), (True, None)])
async def test_production_verification_requires_active_provider(monkeypatch, enabled, key):
    monkeypatch.setenv("ENV", "production")
    monkeypatch.setattr(email_service, "is_enabled", AsyncMock(return_value=enabled))
    monkeypatch.setattr(email_service, "RESEND_API_KEY", key)
    send = AsyncMock()
    monkeypatch.setattr(email_service, "send_email_request", send)
    assert not await email_service.send_verification_code_email("player@example.com", "123456")
    send.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize("kind", ["app", "web", "signin", "code"])
async def test_verification_email_has_branded_html_and_plain_text(monkeypatch, kind):
    monkeypatch.setenv("FRONTEND_URL", "https://example.com")
    send = AsyncMock(return_value=True)
    monkeypatch.setattr(email_service, "_send_code_email", send)
    address, proof, code = "player@example.com", "a" * 43, "012345"
    if kind == "code":
        await email_service.send_verification_code_email(address, code)
    elif kind == "signin":
        await email_service.send_signin_link_email(
            address, proof, code, session=None, idempotency_key="test"
        )
    else:
        await email_service.send_signup_link_email(
            address, kind, proof, code, session=None, idempotency_key="test"
        )

    text = send.await_args.args[2]
    html = send.await_args.kwargs["html"]
    assert 'src="https://example.com/brand/lockup-on-dark-640.png"' in html
    assert 'alt="Beach League"' in html
    assert code in text and html.count(code) == 1
    if kind == "code":
        assert "href=" not in html and "/email-confirm" not in text
    else:
        prefix = "" if kind == "signin" else f"{kind}."
        link = f"https://example.com/email-confirm#{prefix}{proof}"
        assert link in text and f'href="{link}"' in html
        assert html.index("</a>") < html.index(code)
