"""Beach League transactional email layout. Keep the action usable without images."""

from html import escape

from backend.utils.constants import APP_NAME
from backend.utils.frontend_url import get_frontend_base_url


def verification_html(
    code: str,
    *,
    title: str,
    instruction: str,
    url: str | None = None,
    action: str | None = None,
    fallback: str = "",
    reminder: str = "",
) -> str:
    """Render a selectable code and an optional email action for narrow mail clients."""
    logo = escape(f"{get_frontend_base_url()}/brand/lockup-on-dark-640.png")
    button = ""
    if url and action:
        button = f"""
        <a href="{escape(url)}" style="display:block;background:#d4a843;color:#102c39;
          border-radius:12px;padding:14px 8px;text-decoration:none;font-weight:bold;
          font-size:17px;line-height:22px">{escape(action)}</a>
        <p style="margin:24px 0 10px;font-size:15px;line-height:21px">{escape(fallback)}</p>"""
    expiry = "The link and code expire" if button else "This code expires"
    note = f'<p style="margin:10px 0 0">{escape(reminder)}</p>' if reminder else ""
    return f"""<!doctype html>
    <html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>{escape(title)}</title></head>
    <body style="margin:0;background:#fdf8f0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#fdf8f0">
      <tr><td align="center" style="padding:16px 12px">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#ffffff"
        style="max-width:480px;font-family:Arial,Helvetica,sans-serif;color:#1a3a4a;
        border:1px solid #e9e1d5;border-radius:18px">
        <tr><td bgcolor="#1a3a4a" align="center"
          style="padding:22px 0;border-radius:17px 17px 0 0;border-bottom:4px solid #d4a843">
          <img src="{logo}" width="196" alt="{escape(APP_NAME)}"
            style="display:block;width:196px;max-width:90%;color:#ffffff;font-size:22px;font-weight:bold">
        </td></tr>
        <tr><td align="center" style="padding:26px 22px 22px">
          <h1 style="margin:0 0 10px;font-size:26px;line-height:32px;letter-spacing:-0.6px">{escape(title)}</h1>
          <p style="font-size:16px;line-height:23px;margin:0 0 20px">{escape(instruction)}</p>
          {button}
          <div style="background:#fdf8f0;border:1px solid #f4e4c1;border-radius:12px;padding:12px 0">
            <strong style="font-size:32px;line-height:40px;letter-spacing:5px;padding-left:5px">{escape(code)}</strong>
          </div>
          <div style="margin-top:16px;font-size:14px;line-height:21px;color:#455b65">
            {expiry} in 10 minutes. Only the latest email works.{note}
          </div>
        </td></tr>
        <tr><td align="center" style="border-top:1px solid #e9e1d5;padding:16px 22px;
          color:#526570;font-size:13px;line-height:19px">
          If you didn’t request this, ignore this email. Never share your {"link or " if button else ""}code.
        </td></tr>
      </table>
      </td></tr>
    </table></body></html>"""
