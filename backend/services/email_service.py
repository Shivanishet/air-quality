import logging
import os
import re
from collections.abc import Sequence
from pathlib import Path
from typing import Optional, Union

import requests
import resend
from dotenv import load_dotenv
from resend.exceptions import ResendError


BACKEND_DIR = Path(__file__).resolve().parents[1]
load_dotenv(BACKEND_DIR / ".env")

logger = logging.getLogger(__name__)


class EmailServiceError(RuntimeError):
    """Base error for email-service failures."""


class EmailConfigurationError(EmailServiceError):
    """Raised when required Resend configuration is missing."""


class EmailDeliveryError(EmailServiceError):
    """Raised when Resend rejects or cannot deliver a request."""

    def __init__(
        self,
        message="Email delivery failed.",
        *,
        failure_type="provider_unavailable",
        provider_status=None,
    ):
        super().__init__(message)
        self.failure_type = failure_type
        self.provider_status = provider_status


class EmailNotificationsDisabledError(EmailServiceError):
    """Raised when notification email is requested for an unverified account."""


def is_email_delivery_configured():
    api_key = os.environ.get("RESEND_API_KEY", "").strip()
    mail_from = (
        os.environ.get("RESEND_FROM_EMAIL", "").strip()
        or os.environ.get("MAIL_FROM", "").strip()
    )
    return bool(
        api_key
        and re.fullmatch(r"[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+", mail_from)
    )


def send_email(
    to: Union[str, Sequence[str]],
    subject: str,
    html: str,
    text: Optional[str] = None,
    *,
    idempotency_key: Optional[str] = None,
):
    api_key = os.environ.get("RESEND_API_KEY", "").strip()
    mail_from = (
        os.environ.get("RESEND_FROM_EMAIL", "").strip()
        or os.environ.get("MAIL_FROM", "").strip()
    )
    if not is_email_delivery_configured():
        raise EmailConfigurationError(
            "RESEND_API_KEY and a valid MAIL_FROM must be configured."
        )

    if isinstance(to, str):
        recipients = [to]
    elif isinstance(to, Sequence):
        recipients = list(to)
    else:
        raise ValueError("At least one valid recipient is required.")
    if not recipients or any(
        not isinstance(address, str) or not address.strip()
        for address in recipients
    ):
        raise ValueError("At least one valid recipient is required.")

    params = {
        "from": mail_from,
        "to": recipients,
        "subject": subject,
        "html": html,
    }
    if text is not None:
        params["text"] = text

    resend.api_key = api_key
    try:
        if idempotency_key:
            return resend.Emails.send(
                params,
                options={"idempotency_key": idempotency_key},
            )
        return resend.Emails.send(params)
    except requests.exceptions.Timeout as error:
        logger.error("Resend email delivery failed (timeout).")
        raise EmailDeliveryError(
            failure_type="timeout",
        ) from None
    except requests.exceptions.RequestException as error:
        logger.error(
            "Resend email delivery failed (network error: %s).",
            type(error).__name__,
        )
        raise EmailDeliveryError(
            failure_type="network_error",
        ) from None
    except ResendError as error:
        try:
            provider_status = int(error.code)
        except (TypeError, ValueError):
            provider_status = None

        message = str(error).lower()
        if error.error_type == "HttpClientError" and (
            "timed out" in message or "timeout" in message
        ):
            failure_type = "timeout"
        elif provider_status == 429:
            failure_type = "provider_rate_limited"
        elif provider_status is not None and 400 <= provider_status < 500:
            failure_type = "provider_rejected"
        else:
            failure_type = "provider_unavailable"

        logger.error(
            "Resend email delivery failed (ResendError, type=%s, status=%s).",
            failure_type,
            provider_status or "unknown",
        )
        raise EmailDeliveryError(
            failure_type=failure_type,
            provider_status=provider_status,
        ) from None


def send_notification_email(
    user_id,
    subject,
    html,
    text=None,
    *,
    idempotency_key=None,
):
    from bson import ObjectId
    from bson.errors import InvalidId
    from database.connection import get_database

    try:
        account_id = user_id if isinstance(user_id, ObjectId) else ObjectId(user_id)
    except (InvalidId, TypeError):
        raise EmailNotificationsDisabledError(
            "Email notifications require a verified account."
        ) from None

    user = get_database()["users"].find_one(
        {"_id": account_id},
        {"email": 1, "email_verified": 1},
    )
    if (
        user is None
        or user.get("email_verified") is not True
        or not isinstance(user.get("email"), str)
        or not user["email"].strip()
    ):
        raise EmailNotificationsDisabledError(
            "Email notifications require a verified account."
        )

    if idempotency_key:
        return send_email(
            user["email"],
            subject,
            html,
            text,
            idempotency_key=idempotency_key,
        )
    return send_email(user["email"], subject, html, text)
