import smtplib
from email.message import EmailMessage
from email.utils import formataddr
from ..config import settings


class EmailDeliveryError(Exception):
    pass


def email_delivery_configured() -> bool:
    has_server = bool(settings.SMTP_HOST.strip() and settings.SMTP_FROM_EMAIL.strip())
    has_credentials = not settings.SMTP_USERNAME.strip() or bool(settings.SMTP_PASSWORD)
    return has_server and has_credentials


def send_administrator_invitation(email: str, full_name: str, activation_url: str) -> None:
    if not email_delivery_configured():
        raise EmailDeliveryError("SMTP is not configured.")

    message = EmailMessage()
    message["Subject"] = "Your VertexRecord administrator invitation"
    message["From"] = formataddr(("VertexRecord", settings.SMTP_FROM_EMAIL))
    message["To"] = email
    message.set_content(
        f"Hello {full_name},\n\n"
        "You have been invited to join the VertexRecord administrator console.\n"
        f"Open this activation link to set up your account: {activation_url}\n\n"
        "This link expires in 48 hours and can only be used once. "
        "If you were not expecting this invitation, you can ignore this message.\n"
    )

    try:
        with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15) as smtp:
            smtp.ehlo()
            if settings.SMTP_USE_TLS:
                smtp.starttls()
                smtp.ehlo()
            if settings.SMTP_USERNAME.strip():
                smtp.login(settings.SMTP_USERNAME, settings.SMTP_PASSWORD)
            refused_recipients = smtp.send_message(message)
            if refused_recipients:
                raise smtplib.SMTPRecipientsRefused(refused_recipients)
    except (smtplib.SMTPException, OSError) as exc:
        raise EmailDeliveryError("SMTP delivery failed. Check the server configuration and connectivity.") from exc
