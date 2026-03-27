from dataclasses import dataclass
from typing import Optional


@dataclass
class ProxyConfig:
    host: str
    port: int
    username: Optional[str] = None
    password: Optional[str] = None

    def to_playwright_proxy(self) -> dict:
        """
        Convert to Playwright proxy configuration dict.
        """
        server = f"http://{self.host}:{self.port}"
        credentials = {}
        if self.username:
            credentials["username"] = self.username
        if self.password:
            credentials["password"] = self.password
        return {"server": server, **credentials}


@dataclass
class EngineConfig:
    """
    Central configuration for the automation engine.
    Adjust these values (or load from env/.env) in your runtime script.
    """

    base_url: str = "https://visa.vfsglobal.com"
    source_country: str = "AGO"  # Angola
    destination_country: str = "PRT"  # BRAZIL or PRT for Portugal
    api_base_url: str = "http://localhost:4000/api"
    api_auth_token: Optional[str] = None  # e.g. backend bearer token if needed
    proxy: Optional[ProxyConfig] = None
    # Single proxy string for SeleniumBase (e.g. "host:port" or "user:pass@host:port" or SOAX-style URL).
    proxy_url: Optional[str] = None
    proxy_list: list = None

    # 2Captcha placeholder configuration
    twocaptcha_api_key: Optional[str] = None

    # Monitor loop settings
    poll_interval_seconds: int = 30
    max_retries: int = 3
    headless: bool = False
    visa_category_code: str = "TA"  # e.g. "TA" = Tourist, configurable from dashboard

    # Telegram & manual settings
    telegram_bot_token: Optional[str] = None
    telegram_chat_id: Optional[str] = None
    manual_mode: bool = False

