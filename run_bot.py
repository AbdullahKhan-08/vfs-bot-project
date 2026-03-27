import asyncio
import os
from typing import Any, Dict, Optional

import httpx

from automation_engine import EngineConfig, ProxyConfig, monitor_slots

SETTINGS_API_URL = os.environ.get("SETTINGS_API_URL", "http://localhost:4000/api/settings")


def _parse_proxy_from_line(line: str) -> Optional[str]:
    """Parse one proxy line to a string SeleniumBase accepts (host:port or user:pass@host:port)."""
    line = (line or "").strip()
    if not line:
        return None
    # Already a full URL (e.g. SOAX) -> use as-is (SB accepts user:pass@host:port style)
    if line.startswith("http://") or line.startswith("https://"):
        return line
    parts = line.split(":")
    if len(parts) >= 4:
        host, port, user, *rest = parts
        password = ":".join(rest) if rest else ""
        return f"{user}:{password}@{host}:{port}"
    if len(parts) == 2:
        return line
    return None


async def load_engine_config_from_api() -> EngineConfig:
    """
    Read configuration from the backend settings API.
    Proxy is taken from the first line of proxiesText (dashboard).
    """
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.get(SETTINGS_API_URL)
        resp.raise_for_status()
        data: Dict[str, Any] = resp.json() or {}

    proxy_url: Optional[str] = None
    raw = data.get("proxy_url") or data.get("proxy") or ""
    if raw:
        proxy_url = _parse_proxy_from_line(raw)
    if not proxy_url and data.get("proxiesText"):
        lines = [l.strip() for l in (data["proxiesText"] or "").splitlines() if l.strip()]
        if lines:
            import random
            # Store the whole list for rotation engine
            config.proxy_list = [_parse_proxy_from_line(l) for l in lines if _parse_proxy_from_line(l)]
            if config.proxy_list:
                proxy_url = random.choice(config.proxy_list)

    proxy_cfg: Optional[ProxyConfig] = None
    if proxy_url and "@" in proxy_url:
        from urllib.parse import urlparse
        try:
            u = urlparse("http://" + proxy_url if "://" not in proxy_url else proxy_url)
            if u.hostname and u.port:
                proxy_cfg = ProxyConfig(
                    host=u.hostname,
                    port=u.port,
                    username=u.username or None,
                    password=u.password or None,
                )
        except Exception:
            pass
    elif proxy_url:
        try:
            host, _, port = proxy_url.rpartition(":")
            if host and port.isdigit():
                proxy_cfg = ProxyConfig(host=host, port=int(port))
        except Exception:
            pass

    config = EngineConfig()
    config.proxy_url = proxy_url
    config.proxy = proxy_cfg
    config.twocaptcha_api_key = (
        data.get("twocaptcha_api_key")
        or data.get("captchaApiKey")
        or data.get("captcha_api_key")
    )
    config.source_country = data.get("source_country", config.source_country)
    dest = data.get("destination_country")
    if dest:
        config.destination_country = str(dest).upper() if str(dest).upper() in ("BRA", "PRT") else config.destination_country
    poll = data.get("poll_interval_seconds") or data.get("refreshInterval") or data.get("refresh_interval")
    if isinstance(poll, (int, float)) and poll > 0:
        # Enforce minimum 15 seconds to avoid Cloudflare 403 Rate Limit Blocks
        config.poll_interval_seconds = max(int(poll), 15)
    else:
        config.poll_interval_seconds = 30
    config.headless = bool(data.get("headless", False))
    config.telegram_bot_token = data.get("telegramBotToken") or data.get("telegram_bot_token")
    config.telegram_chat_id = data.get("telegramChatId") or data.get("telegram_chat_id")
    config.manual_mode = bool(data.get("manual_mode", False))

    # Visa category (from BotControls visaCategory or settings)
    visa_cat = data.get("visaCategoryCode") or data.get("visaCategory") or "TA"
    config.visa_category_code = visa_cat.strip() if visa_cat else "TA"

    return config


async def main() -> None:
    """Entrypoint: load config from API, run monitoring (Cloudflare bypass + proxy)."""
    print("[BOT] Starting VFS bot...", flush=True)
    config = await load_engine_config_from_api()
    print(
        f"[BOT] Config loaded: destination={config.destination_country}, "
        f"proxy={'yes' if config.proxy_url else 'no'}, "
        f"poll_interval={config.poll_interval_seconds}s, headless={config.headless}",
        flush=True,
    )
    print("[BOT] Launching monitoring session (browser will open)...", flush=True)
    await monitor_slots(config)
    print("[BOT] Monitoring session ended.", flush=True)


if __name__ == "__main__":
    asyncio.run(main())

