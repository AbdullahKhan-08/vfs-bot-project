from typing import Any, Dict, Optional


class TwoCaptchaClient:
    """
    Placeholder 2Captcha client.

    Wire this up with the real 2Captcha API:
      - Send the sitekey / page URL and potentially frame-related data
      - Poll for the solution
      - Return the token that can be injected into the captcha widget
    """

    def __init__(self, api_key: Optional[str]) -> None:
        self.api_key = api_key

    def is_configured(self) -> bool:
        return bool(self.api_key)

    async def solve_frame_captcha(self, site_key: str, page_url: str, extra: Optional[Dict[str, Any]] = None) -> Optional[str]:
        """
        Placeholder async method for solving frame-based captchas.

        :param site_key: The captcha sitekey extracted from the page.
        :param page_url: Current page URL.
        :param extra: Any additional data (e.g. iframe selectors, action, data-s).
        :return: The captcha solution token or None if not solved.

        Integrate 2Captcha here:
          1. Submit a task (e.g. hcaptcha, recaptcha v2/v3, enterprise, etc.)
          2. Poll for the result
          3. Return the solution token
        """
        # TODO: Implement real 2Captcha integration.
        # For now, this is a no-op placeholder.
        return None

