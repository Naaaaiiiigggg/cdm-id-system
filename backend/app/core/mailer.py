"""Asks the web app's email function (mobile/api/send-notification.js on Vercel) to email the student.

The email itself is sent by Vercel, which already holds the Gmail sender (SMTP_USER / SMTP_PASS are Vercel
environment variables). So no email password is needed in this backend. We forward the Registrar's own login
token and tell the function which alert to email. A problem here is only logged; it never fails an API call."""
import json
import logging
import urllib.error
import urllib.request

from . import config

log = logging.getLogger("uvicorn.error")


def email_student(token: str | None, alert_id: str) -> None:
    """Run as a background task, after the alert has been saved."""
    if not token:
        return
    req = urllib.request.Request(
        config.NOTIFY_API_URL,
        data=json.dumps({"notificationId": alert_id}).encode(),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            resp.read()
    except urllib.error.HTTPError as e:
        log.error("Email alert not sent (HTTP %s). Is api/send-notification.js deployed on Vercel?", e.code)
    except Exception as e:  # never let a mail problem break the API
        log.error("Email alert not sent: %s", e)