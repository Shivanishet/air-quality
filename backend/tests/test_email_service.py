import logging
import os
import unittest
from unittest.mock import patch

import requests
from resend.exceptions import ResendError

from services.email_service import (
    EmailConfigurationError,
    EmailDeliveryError,
    is_email_delivery_configured,
    send_email,
)


class EmailServiceTests(unittest.TestCase):
    def setUp(self):
        self.environment = patch.dict(
            os.environ,
            {
                "RESEND_API_KEY": "test-resend-key",
                "MAIL_FROM": "onboarding@resend.dev",
            },
            clear=False,
        )
        self.environment.start()

    def tearDown(self):
        self.environment.stop()

    @patch("services.email_service.resend.Emails.send")
    def test_sends_using_environment_configuration(self, send):
        send.return_value = {"id": "email-id"}

        result = send_email(
            "person@example.com",
            "Test subject",
            "<p>Hello</p>",
            text="Hello",
        )

        self.assertEqual(result, {"id": "email-id"})
        send.assert_called_once_with(
            {
                "from": "onboarding@resend.dev",
                "to": ["person@example.com"],
                "subject": "Test subject",
                "html": "<p>Hello</p>",
                "text": "Hello",
            }
        )

    @patch("services.email_service.resend.Emails.send")
    def test_sends_with_provider_idempotency_key_when_supplied(self, send):
        send.return_value = {"id": "email-id"}

        send_email(
            "person@example.com",
            "Pollution alert",
            "<p>Alert</p>",
            idempotency_key="stable-alert-event-key",
        )

        send.assert_called_once_with(
            {
                "from": "onboarding@resend.dev",
                "to": ["person@example.com"],
                "subject": "Pollution alert",
                "html": "<p>Alert</p>",
            },
            options={"idempotency_key": "stable-alert-event-key"},
        )

    @patch("services.email_service.resend.Emails.send")
    def test_provider_failure_is_logged_without_error_details(self, send):
        send.side_effect = ResendError(
            code=500,
            error_type="server_error",
            message="failure containing test-resend-key",
            suggested_action="",
        )

        with self.assertLogs("services.email_service", level=logging.ERROR) as logs:
            with self.assertRaisesRegex(EmailDeliveryError, "Email delivery failed"):
                send_email("person@example.com", "Subject", "<p>Body</p>")

        self.assertIn("ResendError", logs.output[0])
        self.assertNotIn("test-resend-key", logs.output[0])

    @patch("services.email_service.resend.Emails.send")
    def test_network_failure_is_reported_as_delivery_failure(self, send):
        send.side_effect = requests.exceptions.ConnectionError("connection failed")

        with self.assertRaises(EmailDeliveryError):
            send_email(["one@example.com", "two@example.com"], "Subject", "<p>Body</p>")

    def test_missing_environment_configuration_fails_before_sending(self):
        with patch.dict(os.environ, {"RESEND_API_KEY": "", "MAIL_FROM": ""}):
            self.assertFalse(is_email_delivery_configured())
            with patch("services.email_service.resend.Emails.send") as send:
                with self.assertRaises(EmailConfigurationError):
                    send_email("person@example.com", "Subject", "<p>Body</p>")

        send.assert_not_called()

    def test_delivery_configuration_requires_a_valid_sender(self):
        self.assertTrue(is_email_delivery_configured())
        with patch.dict(os.environ, {"MAIL_FROM": "not-a-valid-sender"}):
            self.assertFalse(is_email_delivery_configured())

    def test_malformed_sender_fails_before_provider_request(self):
        with patch.dict(os.environ, {"MAIL_FROM": "onboarding@resend.dev>"}):
            with patch("services.email_service.resend.Emails.send") as send:
                with self.assertRaises(EmailConfigurationError):
                    send_email("person@example.com", "Subject", "<p>Body</p>")

        send.assert_not_called()

    @patch("services.email_service.resend.Emails.send")
    def test_timeout_is_classified_for_retryable_response(self, send):
        send.side_effect = requests.exceptions.Timeout("request timed out")

        with self.assertRaises(EmailDeliveryError) as raised:
            send_email("person@example.com", "Subject", "<p>Body</p>")

        self.assertEqual(raised.exception.failure_type, "timeout")

    def test_empty_recipient_list_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "At least one valid recipient"):
            send_email([], "Subject", "<p>Body</p>")
