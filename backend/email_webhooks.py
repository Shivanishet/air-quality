import base64
import hashlib
import hmac
import json
import os
from datetime import datetime, timezone

from flask import Blueprint, jsonify, request

from database.connection import get_database


email_webhooks_blueprint = Blueprint("email_webhooks", __name__)


def _verify_svix_signature(raw_body):
    secret = os.environ.get("RESEND_WEBHOOK_SECRET", "").strip()
    if not secret:
        return False
    message_id = request.headers.get("svix-id", "")
    timestamp = request.headers.get("svix-timestamp", "")
    signatures = request.headers.get("svix-signature", "")
    if not message_id or not timestamp or not signatures:
        return False

    encoded_secret = secret
    if encoded_secret.startswith("whsec_"):
        encoded_secret = encoded_secret[6:]
    try:
        key = base64.b64decode(encoded_secret)
    except Exception:
        key = encoded_secret.encode("utf-8")
    signed_content = f"{message_id}.{timestamp}.{raw_body.decode('utf-8')}"
    expected = hmac.new(
        key,
        signed_content.encode("utf-8"),
        hashlib.sha256,
    ).digest()
    expected_b64 = base64.b64encode(expected).decode("ascii")
    for entry in signatures.split(" "):
        candidate = entry.split(",", 1)[-1]
        if hmac.compare_digest(candidate, expected_b64):
            return True
    return False


def _provider_id(payload):
    data = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(data, dict):
        return None
    return data.get("email_id") or data.get("id")


@email_webhooks_blueprint.post("/api/webhooks/resend")
def resend_webhook():
    raw_body = request.get_data(cache=True)
    if not _verify_svix_signature(raw_body):
        return jsonify({"error": "Invalid webhook signature."}), 401
    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return jsonify({"error": "Invalid webhook payload."}), 400

    event_type = payload.get("type") if isinstance(payload, dict) else None
    provider_id = _provider_id(payload)
    if not provider_id:
        return jsonify({"received": True}), 200

    now = datetime.now(timezone.utc)
    status_map = {
        "email.delivered": "delivered",
        "email.bounced": "bounced",
        "email.complained": "complained",
        "email.delivery_delayed": "delivery_delayed",
        "email.failed": "failed",
    }
    status = status_map.get(event_type)
    if status is None:
        return jsonify({"received": True}), 200

    database = get_database()
    updates = {
        "status": status,
        "provider_id": provider_id,
        "delivery_event": event_type,
        "delivery_updated_at": now,
    }
    if status == "delivered":
        updates["delivered_at"] = now
    if status in {"bounced", "complained", "failed"}:
        updates["failure_reason"] = event_type

    for collection_name in (
        "pollution_alert_email_events",
        "aqi_report_email_events",
    ):
        collection = database[collection_name]
        collection.update_many({"provider_id": provider_id}, {"$set": updates})
    return jsonify({"received": True}), 200
