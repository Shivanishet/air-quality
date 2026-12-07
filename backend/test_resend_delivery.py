"""Development-only CLI for explicitly testing Resend email delivery."""

import argparse
import os
import re
from pathlib import Path

from dotenv import load_dotenv


BACKEND_DIR = Path(__file__).resolve().parent

SUBJECT = "AIGuard AI - Resend Delivery Test"
TEST_EMAIL_HTML = (
    "<p>This is a test email from the AIGuard AI development environment.</p>"
    "<p>It verifies the Resend email configuration only. No account or database "
    "data was changed.</p>"
)
TEST_EMAIL_TEXT = (
    "This is a test email from the AIGuard AI development environment. "
    "It verifies the Resend email configuration only. "
    "No account or database data was changed."
)


def main(argv=None):
    load_dotenv(BACKEND_DIR / ".env")
    from services.email_service import (
        EmailConfigurationError,
        EmailDeliveryError,
        send_email,
    )

    parser = argparse.ArgumentParser(
        description=(
            "Send one development-only Resend test email. "
            "This is a standalone CLI, not a Flask endpoint."
        )
    )
    parser.add_argument(
        "--to",
        required=True,
        metavar="EMAIL",
        help="Recipient email address.",
    )
    parser.add_argument(
        "--confirm-development-send",
        action="store_true",
        help="Required explicit confirmation before sending an email.",
    )
    args = parser.parse_args(argv)

    if not args.confirm_development_send:
        parser.error(
            "sending requires --confirm-development-send; this script can send email"
        )
    if os.environ.get("FLASK_ENV", "").strip().lower() == "production":
        parser.error("this development-only script cannot run when FLASK_ENV=production")
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", args.to):
        parser.error("--to must be a valid email address")
    if not os.environ.get("RESEND_API_KEY", "").strip() or not os.environ.get(
        "MAIL_FROM", ""
    ).strip():
        parser.error("RESEND_API_KEY and MAIL_FROM must be set in backend/.env")

    try:
        send_email(
            args.to,
            SUBJECT,
            TEST_EMAIL_HTML,
            text=TEST_EMAIL_TEXT,
        )
    except EmailConfigurationError:
        print("Resend is not configured; no email was accepted.")
        return 1
    except EmailDeliveryError:
        print("Resend did not accept the email request.")
        return 1

    print("Resend accepted the email request.")
    print(
        "Provider acceptance does not guarantee inbox delivery. "
        "Check the recipient's inbox, spam folder, and Resend delivery logs."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
