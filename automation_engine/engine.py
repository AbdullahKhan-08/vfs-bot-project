import asyncio
import random
import time
from typing import Any, Dict, List, Optional

import httpx
from playwright.async_api import async_playwright, Browser, Page

from .config import EngineConfig
from .captcha import TwoCaptchaClient
from .vfs_browser import VFSBrowser


import json
import os

def send_telegram_notification(config: EngineConfig, message: str) -> None:
    """Send a basic notification via Telegram HTTP API."""
    if not config.telegram_bot_token or not config.telegram_chat_id:
        return
    url = f"https://api.telegram.org/bot{config.telegram_bot_token}/sendMessage"
    payload = {"chat_id": config.telegram_chat_id, "text": message}
    try:
        # Use sync client since we're calling it from run_sync_session or main sync flow
        with httpx.Client(timeout=10.0) as client:
            client.post(url, json=payload)
    except Exception as exc:
        print(f"[Telegram] Failed to send message: {exc!r}", flush=True)

def load_cached_token() -> Optional[str]:
    if os.path.exists("vfs_token.json"):
        try:
            with open("vfs_token.json", "r") as f:
                return json.load(f).get("token")
        except:
            pass
    return None

def save_cached_token(token: str, email: str) -> None:
    try:
        with open("vfs_token.json", "w") as f:
            json.dump({"token": token, "email": email}, f)
    except:
        pass

def clear_cached_token() -> None:
    if os.path.exists("vfs_token.json"):
        try:
            os.remove("vfs_token.json")
        except:
            pass

def fetch_applicants_sync(config: EngineConfig) -> list:
    """Fetch pending applicants synchronously from the backend."""
    try:
        with httpx.Client(base_url=config.api_base_url, timeout=15.0) as client:
            resp = client.get("/applicants", params={"limit": 50})
            resp.raise_for_status()
            data = resp.json()
            if isinstance(data, list):
                # Sort by priority (HIGH first), then return only unprocessed
                return [a for a in data if not a.get("processed")]
    except Exception as exc:
        print(f"[fetch_applicants_sync] Error fetching applicants: {exc!r}", flush=True)
    return []

def mark_applicant_booked_sync(config: EngineConfig, app_id: str) -> None:
    """Mark an applicant as processed in the backend."""
    try:
        with httpx.Client(base_url=config.api_base_url, timeout=15.0) as client:
            client.put(f"/applicants/{app_id}/status", json={"processed": True})
    except Exception as exc:
        print(f"[mark_applicant_booked_sync] Error: {exc!r}", flush=True)

def get_vfs_credentials_sync(config: EngineConfig) -> Optional[Dict[str, str]]:
    """Load VFS email/password from backend settings (sync, for use in sync browser flow)."""
    try:
        with httpx.Client(base_url=config.api_base_url, timeout=15.0) as client:
            resp = client.get("/settings")
            resp.raise_for_status()
            data = resp.json() or {}
    except Exception as exc:
        print(f"[get_vfs_credentials_sync] Failed to load settings: {exc!r}", flush=True)
        return None
    email = data.get("vfsEmail")
    password = data.get("vfsPassword")
    if not email or not password:
        print("[get_vfs_credentials_sync] vfsEmail or vfsPassword missing.", flush=True)
        return None
    print(f"[get_vfs_credentials_sync] Loaded VFS credentials for {email!r}", flush=True)
    return {"email": email, "password": password}


def run_sync_session(config: EngineConfig) -> None:
    """
    Single synchronous session: open VFS in stealth browser with proxy,
    login, then poll slot-check API from the same browser context (no extra Cloudflare).
    """
    creds = get_vfs_credentials_sync(config)
    if not creds:
        print("[run_sync_session] No VFS credentials; exiting.", flush=True)
        return

    # Check VPN IP to log if OTP might be forcefully triggered by Cloudflare/VFS
    try:
        import httpx
        cli = httpx.Client(proxies=config.proxy_url) if config.proxy_url else httpx.Client()
        current_ip = cli.get("https://api.ipify.org", timeout=5).text
        print(f"[run_sync_session] Current apparent IP: {current_ip}", flush=True)
        
        # Load last known IP from local file cache
        import os
        ip_cache_path = os.path.join(os.getenv("LOCALAPPDATA", "C:\\"), "vfs_last_ip.txt")
        last_ip = ""
        if os.path.exists(ip_cache_path):
            with open(ip_cache_path, "r") as f:
                last_ip = f.read().strip()
                
        if last_ip and last_ip != current_ip:
            print("[run_sync_session] WARNING: IP changed from last run. VFS will likely demand OTP.", flush=True)
        else:
            print("[run_sync_session] IP stable. Expecting smooth OTP bypass via persistent profile.", flush=True)
            
        with open(ip_cache_path, "w") as f:
            f.write(current_ip)
    except Exception as e:
        print(f"[run_sync_session] Could not verify IP identity: {e}", flush=True)

    cached_token = load_cached_token()

    with VFSBrowser(config) as browser:
        token = None

        print("[run_sync_session] Opening dashboard to check active visual session...", flush=True)
        # 1. Start by navigating straight to the dashboard to test persistence
        browser.open_dashboard_page()
        
        is_logged_in = False
        try:
            # Stable selectors for VFS Dashboard (Angular/Material)
            dashboard_selectors = "mat-icon.user-profile-icon, aside.sidebar, button.btn-brand-accent, button.mat-raised-button.mat-primary, h1.page-title, .dashboard-container"
            
            # Explicit Session Validation Check
            current_url = browser.sb.get_current_url().lower()
            if "login" in current_url:
                print("[run_sync_session] Explicitly redirected to Login page. Session is invalid.", flush=True)
                is_logged_in = False
            else:
                browser.sb.wait_for_element_visible(dashboard_selectors, timeout=15)
                is_logged_in = True
        except Exception as e:
            print(f"[run_sync_session] Dashboard detection failed (session likely invalid): {e}", flush=True)
            is_logged_in = False

        if is_logged_in:
            print("[run_sync_session] Visually logged in! Bypassing login & OTP.", flush=True)
            token = browser.get_auth_token()
            if token:
                save_cached_token(token, creds["email"])
            else:
                token = cached_token
                
        elif cached_token:
            print("[run_sync_session] Not visually logged in. Checking if cached token is still valid via API...", flush=True)
            result = browser.check_slots(cached_token, creds["email"])
            status = result.get("status")
            if status == 200:
                print("[run_sync_session] Cached token is valid! Bypassing login.", flush=True)
                token = cached_token
            else:
                print(f"[run_sync_session] Cached token expired (status={status}). Proceeding to normal login.", flush=True)

        if not token:
            # Only scrub the session data if we're caught in the 'page-not-found' VPN cache loop.
            # Do NOT aggressively clear cache/cookies on every start, as that forces OTPs!
            if browser.check_is_session_expired():
                print("[run_sync_session] Detected 'Session Expired' glitch. Attempting soft clear to escape cache loop...", flush=True)
                browser.clear_session()
                clear_cached_token()

            print("[run_sync_session] Not authenticated. Loading login page...", flush=True)
            browser.open_login_page()

            browser.sb.sleep(3)
            # Self-healing if VFS caches the redirect
            if browser.check_is_session_expired():
                print("[run_sync_session] CRITICAL: Session Expired page detected even after clearing. Profile is corrupted.", flush=True)
                raise Exception("CORRUPTED_PROFILE")

            if browser.check_is_ip_blocked():
                print("[run_sync_session] IP blocked. Try another proxy or wait.", flush=True)
                return

            print("[run_sync_session] Accepting cookies...", flush=True)
            browser.handle_cookies()

            # Detect if we are already seeing the OTP input (e.g., if VFS remembered the login state but wants OTP again)
            is_otp_screen = False
            try:
                otp_sel = "input[formcontrolname='otp'], button.resend-otp-btn"
                is_otp_screen = browser.sb.is_element_visible(otp_sel)
            except:
                pass

            if is_otp_screen:
                print("[run_sync_session] OTP screen detected directly! Skipping credential entry.", flush=True)
            else:
                print("[run_sync_session] Login form detected. Entering credentials and submitting...", flush=True)
                browser.enter_credentials(creds["email"], creds["password"])
                browser.submit_login()

            print("[run_sync_session] Waiting for successful login or manual OTP entry...", flush=True)
            while True:
                browser.sb.sleep(2)
                
                # Check 1: Dashboard Reached (Success)
                try:
                    dashboard_selectors = "mat-icon.user-profile-icon, aside.sidebar, button.btn-brand-accent, h1.page-title"
                    if browser.sb.is_element_visible(dashboard_selectors):
                        browser.sb.sleep(2) # ensure DOM settles completely
                        print("[run_sync_session] Login successful. VFS dashboard reached. Auto-resuming...", flush=True)
                        # Dynamically wait for token to populate
                        token = None
                        for _ in range(10):
                            token = browser.get_auth_token()
                            if token:
                                save_cached_token(token, creds["email"])
                                break
                            browser.sb.sleep(1)
                        if token:
                            break
                        else:
                            print("[run_sync_session] Warning: Reached dashboard but no auth token found yet. Using fallback page refresh...", flush=True)
                            browser.sb.refresh()
                            browser.sb.sleep(4)
                            token = browser.get_auth_token()
                            if token:
                                save_cached_token(token, creds["email"])
                                break
                except:
                    pass
                    
                # Check 2: Error states or login retry needed
                try:
                    error_selectors = ".alert-danger, .error-message, .mat-error"
                    if browser.sb.is_element_visible(error_selectors):
                        print("[run_sync_session] Warning: Login error detected. Please resolve manually or bot will wait/retry.", flush=True)
                        browser.sb.sleep(5)
                    
                    # Check if we were kicked back to main login without an OTP prompt
                    email_sel = "input[formcontrolname='username'], #email"
                    otp_sel = "input[formcontrolname='otp']"
                    if browser.sb.is_element_visible(email_sel) and not browser.sb.is_element_visible(otp_sel):
                        print("[run_sync_session] Detected login form again. Retrying credentials automatically...", flush=True)
                        browser.enter_credentials(creds["email"], creds["password"])
                        browser.submit_login()
                except:
                    pass

        print("[run_sync_session] Logged in. Executing auto-start workflow to pre-fill application data...", flush=True)
        
        # AUTO START FLOW: Look for pending applicants and immediately pre-fill
        applicants = fetch_applicants_sync(config)
        # Sort: HIGH priority first, then NORMAL
        applicants.sort(key=lambda a: 0 if (a.get("priorityLevel") or "").upper() == "HIGH" else 1)
        if applicants:
            target = applicants[0]
            print(f"[run_sync_session] Found pending applicant: {target.get('fullName')}. Skipping directly to UI add application data...", flush=True)
            success = False
            for attempt in range(3):
                print(f"[run_sync_session] UI Pre-fill attempt {attempt + 1}/3", flush=True)
                success = browser.book_appointment_ui(target, config.manual_mode)
                if success:
                    break
                browser.sb.sleep(5)
                
            if success:
                print(f"[run_sync_session] Successfully pre-filled or booked {target.get('fullName')}.", flush=True)
                if not config.manual_mode and target.get("_id"):
                    mark_applicant_booked_sync(config, target["_id"])
            else:
                print("[run_sync_session] Pre-fill UI flow did not finish (may be waiting at calendar or slot-less).", flush=True)
        else:
            print("[run_sync_session] No pending applicants available for pre-fill.", flush=True)

        print("[run_sync_session] Starting continuous slot checking...", flush=True)
        retries = 0
        poll_count = 0
        while True:
            try:
                poll_count += 1
                print(f"[run_sync_session] Slot check #{poll_count}...", flush=True)
                result = browser.check_slots(token, creds["email"])
                status = result.get("status")
                body = result.get("body")
                err_msg = result.get("error")
                if err_msg:
                    print(f"[run_sync_session] Slot check error from browser: {err_msg}", flush=True)
                else:
                    print(f"[run_sync_session] Slot check response: status={status}", flush=True)
                if status == 200:
                    retries = 0
                    if isinstance(body, dict) and body.get("earliestSlotLists"):
                        print("[run_sync_session] Slots available.", flush=True)
                        send_telegram_notification(config, f"🚨 Slots available for {config.destination_country}!")
                        
                        # Trigger booking flow
                        applicants = fetch_applicants_sync(config)
                        # Sort: HIGH priority first
                        applicants.sort(key=lambda a: 0 if (a.get("priorityLevel") or "").upper() == "HIGH" else 1)
                        if applicants:
                            target = applicants[0]
                            print(f"[run_sync_session] Found pending applicant: {target.get('fullName')}", flush=True)
                            send_telegram_notification(config, f"🔄 Attempting to book slot for {target.get('fullName')}...")
                            success = False
                            for attempt in range(3):
                                print(f"[run_sync_session] Booking attempt {attempt + 1}/3", flush=True)
                                success = browser.book_appointment_ui(target, config.manual_mode)
                                if success:
                                    break
                                browser.sb.sleep(5)
                            
                            if success:
                                msg = f"✅ Successfully booked/submitted for {target.get('fullName')}!"
                                print(f"[run_sync_session] {msg}", flush=True)
                                send_telegram_notification(config, msg)
                                if target.get("_id"):
                                    mark_applicant_booked_sync(config, target["_id"])
                            else:
                                msg = f"❌ Booking failed after 3 attempts for {target.get('fullName')}."
                                print(f"[run_sync_session] {msg}", flush=True)
                                send_telegram_notification(config, msg)
                        else:
                            print("[run_sync_session] No pending applicants available for booking.", flush=True)
                            send_telegram_notification(config, "⚠️ Slots open, but no pending applicants in the database!")
                            
                    elif isinstance(body, dict) and body.get("error"):
                        desc = (body.get("error") or {}).get("description") or ""
                        if "waitlist" in desc.lower():
                            print("[run_sync_session] Waitlist open.", flush=True)
                else:
                    if status in (401, 403):
                        print(f"[run_sync_session] Session expired (status={status}).", flush=True)
                        break
                    retries += 1
                    print(f"[run_sync_session] Non-200 response; retry count={retries}", flush=True)
                if retries > config.max_retries:
                    print("[run_sync_session] Max retries reached.", flush=True)
                    break
            except Exception as exc:
                print(f"[run_sync_session] Slot check error: {exc!r}", flush=True)
                retries += 1
                if retries > config.max_retries:
                    break
            print(f"[run_sync_session] Sleeping {config.poll_interval_seconds}s until next check...", flush=True)
            time.sleep(config.poll_interval_seconds)


async def _create_browser(config: EngineConfig) -> Browser:
    """
    Create a Playwright browser instance using the *local Chrome profile*
    instead of a fresh, isolated context. All proxy settings are disabled here,
    so the bot will use whatever VPN / network configuration is active on Windows.

    This relies on Chrome's user data directory at:
      C:/Users/DELL/AppData/Local/Google/Chrome/User Data/Default
    and the 'chrome' channel, so existing logged-in sessions can be reused.
    """
    playwright = await async_playwright().start()

    user_data_dir = "C:/Users/DELL/AppData/Local/Google/Chrome/User Data/Default"

    context = await playwright.chromium.launch_persistent_context(
        user_data_dir=user_data_dir,
        channel="chrome",
        headless=False,
        args=[
            "--disable-blink-features=AutomationControlled",
        ],
        # IMPORTANT: No proxy configuration here; VPN / OS-level routing
        # will dictate the outgoing IP instead.
    )

    # We return the persistent context, which is used like a Browser in the rest
    # of the code (it exposes new_page() and close()).
    return context


async def prepare_page(browser: Browser) -> Page:
    """
    Create a new page and apply basic stealth measures.

    If you install `playwright-stealth`, import and call it here.
    """
    page = await browser.new_page()

    # Increase navigation timeout to better tolerate slow proxies
    try:
        page.set_default_navigation_timeout(60000)
    except Exception:
        pass

    # Basic stealth tweaks via init scripts to reduce fingerprinting.
    # 1) Hide webdriver flag
    await page.add_init_script(
        """
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
        """
    )

    # 2) Stub chrome.runtime for sites that check its presence
    await page.add_init_script(
        """
        window.chrome = window.chrome || {};
        window.chrome.runtime = window.chrome.runtime || {};
        """
    )

    # Optional: if playwright_stealth is installed and supports stealth_async,
    # apply it but never crash the bot if the import or call fails.
    try:
        from playwright_stealth import stealth_async  # type: ignore

        await stealth_async(page)
    except Exception:
        # If the library is missing or incompatible, just continue with manual tweaks.
        pass

    return page


async def fetch_applicants(config: EngineConfig, limit: int = 10) -> List[Dict[str, Any]]:
    """
    Fetch applicant data from the backend API that powers the React frontend.
    Assumes an endpoint like GET /api/applicants with optional query params.
    """
    headers: Dict[str, str] = {}
    if config.api_auth_token:
        headers["Authorization"] = f"Bearer {config.api_auth_token}"

    async with httpx.AsyncClient(base_url=config.api_base_url, headers=headers, timeout=30.0) as client:
        # Adjust query parameters as needed (status, limit, etc.)
        resp = await client.get("/applicants", params={"limit": limit})
        resp.raise_for_status()
        data = resp.json()
        if isinstance(data, list):
            return data
        # If your backend wraps the list, adjust accordingly, e.g. data["items"]
        return data.get("items", [])


async def get_vfs_credentials(config: EngineConfig) -> Optional[Dict[str, str]]:
    """
    Read VFS email and password from the dashboard settings API.
    Expects backend /api/settings to return { vfsEmail, vfsPassword, ... }.
    """
    try:
        async with httpx.AsyncClient(base_url=config.api_base_url, timeout=15.0) as client:
            resp = await client.get("/settings")
            resp.raise_for_status()
            data = resp.json() or {}
    except Exception as exc:
        print(f"[get_vfs_credentials] Failed to load settings: {exc!r}", flush=True)
        return None

    email = data.get("vfsEmail")
    password = data.get("vfsPassword")
    if not email or not password:
        print("[get_vfs_credentials] vfsEmail or vfsPassword missing in settings.", flush=True)
        return None
    return {"email": email, "password": password}


async def vfs_login(page: Page, config: EngineConfig, login_url: str, captcha_client: TwoCaptchaClient) -> None:
    """
    Handle the VFS login flow:
      - Navigate to login page
      - If already logged in, return
      - Otherwise, fill email & password from dashboard settings
      - Solve captcha (if configured)
      - Click Sign In and wait for the main dashboard (e.g. 'Start New Application')
      - Pause for 10 seconds to allow full UI load
    """
    creds = await get_vfs_credentials(config)
    if not creds:
        print("[vfs_login] No VFS credentials configured; skipping login step.", flush=True)
        return

    # Go to login page first
    await page.goto(login_url, wait_until="networkidle")

    # Smart waiting: if Start New Application is already visible, assume logged in
    try:
        if await page.is_visible("text='Start New Application'"):
            print("[vfs_login] Detected 'Start New Application' – already logged in.", flush=True)
            await asyncio.sleep(10)
            return
    except Exception:
        pass

    print("[vfs_login] Filling login form with dashboard credentials...", flush=True)

    email = creds["email"]
    password = creds["password"]

    # Flexible, human-like selectors
    email_locator = page.get_by_label("Email")
    if await email_locator.count() == 0:
        email_locator = page.get_by_role("textbox", name="Email")

    pwd_locator = page.get_by_label("Password")
    if await pwd_locator.count() == 0:
        pwd_locator = page.get_by_role("textbox", name="Password")

    # Wait for fields and fill
    await page.wait_for_load_state("networkidle")

    try:
        if await email_locator.count() > 0:
            await email_locator.first.fill(email)
        else:
            print("[vfs_login] Email field not found by label/role.", flush=True)

        if await pwd_locator.count() > 0:
            await pwd_locator.first.fill(password)
        else:
            print("[vfs_login] Password field not found by label/role.", flush=True)

        # Solve captcha if present
        await solve_captcha_if_present(page, captcha_client)

        # Click Sign In / Login button
        try:
            sign_in_btn = page.get_by_role("button", name="Sign In")
            if await sign_in_btn.count() == 0:
                sign_in_btn = page.get_by_role("button", name="Login")
            if await sign_in_btn.count() > 0:
                await sign_in_btn.first.click()
            else:
                # Fallback: any button containing 'Sign In' text
                await page.click("button:has-text('Sign In')")
        except Exception as exc:
            print(f"[vfs_login] Failed to click Sign In button: {exc!r}", flush=True)

        # Smart wait: look for Start New Application as indicator of successful login
        try:
            await page.wait_for_selector("text='Start New Application'", timeout=30000)
            print("[vfs_login] Login appears successful; 'Start New Application' visible.", flush=True)
        except Exception as exc:
            print(f"[vfs_login] Did not see 'Start New Application' after login: {exc!r}", flush=True)

        # Manual intervention pause to allow dashboard to fully load
        print("[vfs_login] Pausing 10 seconds to allow dashboard to load...", flush=True)
        await asyncio.sleep(10)
    except Exception as exc:
        # Capture state if login fails
        try:
            await page.screenshot(path="C:/bot_py/error_login.png", full_page=True)
        except Exception:
            pass
        print(f"[vfs_login] Error during login: {exc!r}", flush=True)
        raise

async def autofill_application_form(page: Page, applicant: Dict[str, Any]) -> None:
    """
    Auto-fill the VFS application form using applicant data from the backend API.

    This function assumes you have already navigated to the correct application form page.
    It uses accessible labels / placeholders rather than fragile CSS selectors.
    """
    # These keys correspond to what the React frontend sends:
    #   fullName, passportNumber, dob, nationality, email, priorityLevel, destination
    full_name = applicant.get("fullName") or applicant.get("name")
    passport_number = applicant.get("passportNumber") or applicant.get("passport")
    dob = applicant.get("dob")  # ideally YYYY-MM-DD
    nationality = applicant.get("nationality")
    email = applicant.get("email")

    # Core selectors – more robust than hard-coded names
    first_name_selector = "input[formcontrolname='firstName'], #firstName, input[placeholder*='name']"
    passport_selector = "input[formcontrolname='passport'], #passport, input[placeholder*='passport']"
    dob_selector = "input[formcontrolname='dob'], #dob, input[placeholder*='birth'], input[placeholder*='YYYY']"
    nationality_selector = "input[formcontrolname='nationality'], #nationality, input[placeholder*='nationality']"
    email_selector = "input[formcontrolname='email'], #email, input[placeholder*='email']"

    try:
        # Ensure the page is fully settled before interacting
        await page.wait_for_load_state("networkidle")

        # First Name
        if full_name:
            await page.wait_for_selector(first_name_selector, timeout=20000)
            await asyncio.sleep(random.uniform(2, 4))  # human-like delay
            await page.locator(first_name_selector).first.fill(full_name)

        # Passport
        if passport_number:
            await page.wait_for_selector(passport_selector, timeout=20000)
            await asyncio.sleep(random.uniform(2, 4))
            await page.locator(passport_selector).first.fill(passport_number)

        # DOB
        if dob:
            await page.wait_for_selector(dob_selector, timeout=20000)
            await asyncio.sleep(random.uniform(2, 4))
            await page.locator(dob_selector).first.fill(dob)

        # Nationality
        if nationality:
            await page.wait_for_selector(nationality_selector, timeout=20000)
            await asyncio.sleep(random.uniform(2, 4))
            await page.locator(nationality_selector).first.fill(nationality)

        # Email
        if email:
            await page.wait_for_selector(email_selector, timeout=20000)
            await asyncio.sleep(random.uniform(2, 4))
            await page.locator(email_selector).first.fill(email)

    except Exception as exc:
        # Visual debugging: capture current page state if autofill fails
        try:
            await page.screenshot(path="vfs_debug_error.png", full_page=True)
        except Exception:
            pass
        # Print error to console and flush so logs show it immediately
        print(f"[autofill_application_form] Error: {exc!r}", flush=True)
        raise


async def solve_captcha_if_present(
    page: Page,
    captcha_client: TwoCaptchaClient,
    site_key_selector: str = "iframe[src*='recaptcha']",
) -> None:
    """
    Detect and (optionally) solve a frame-based captcha using 2Captcha.

    Currently this is a placeholder that:
      - Finds a captcha iframe (if any)
      - Extracts the sitekey (if accessible)
      - Calls the placeholder 2Captcha client
      - Has a hook to inject the solution token back into the page
    """
    if not captcha_client.is_configured():
        return

    frames = page.frames
    target_frame = None
    for frame in frames:
        if "recaptcha" in (frame.url or ""):
            target_frame = frame
            break

    if not target_frame:
        return

    # Attempt to read the sitekey from a common attribute (adjust as needed).
    # This is highly site-specific, so expect to tweak this.
    try:
        site_key = await target_frame.eval_on_selector(
            "[data-sitekey]",
            "el => el.getAttribute('data-sitekey')",
        )
    except Exception:
        site_key = None

    if not site_key:
        return

    token = await captcha_client.solve_frame_captcha(
        site_key=site_key,
        page_url=page.url,
        extra={"frame_url": target_frame.url},
    )

    if not token:
        return

    # TODO: Inject the solution token into the appropriate field or callback.
    # Example (for certain captcha types):
    #   await page.evaluate(
    #       "token => window.___grecaptcha_cfg.clients[0].callback(token)",
    #       token,
    #   )


async def _capture_critical_error(page: Page, exc: Exception) -> None:
    """
    Capture a full-page screenshot and log a critical error message.
    The screenshot is saved alongside logs in C:/bot_py/.
    """
    screenshot_path = "C:/bot_py/error_screenshot.png"
    try:
        await page.screenshot(path=screenshot_path, full_page=True)
    except Exception:
        # Ignore screenshot failures; original error is still logged.
        pass
    print(
        "CRITICAL: Bot encountered an error. Screenshot saved as error_screenshot.png",
        f"Details: {exc!r}",
        flush=True,
    )


async def monitor_slots(config: EngineConfig) -> None:
    """
    Main entry: run VFS session in a thread using SeleniumBase (Cloudflare bypass + proxy).
    Login and all slot checks happen in the same browser context; no repeated page loads.
    Includes Proxy Rotation upon IP Block.
    """
    while True:
        try:
            print(f"[monitor_slots] Starting session with proxy: {config.proxy_url or 'None'}", flush=True)
            await asyncio.to_thread(run_sync_session, config)
        except Exception as e:
            print(f"[monitor_slots] Session crashed: {e}", flush=True)
            if "CORRUPTED_PROFILE" in str(e):
                print("[monitor_slots] Nuking VFS_Session_Bot cache to heal session...", flush=True)
                import shutil, os
                if os.path.exists("VFS_Session_Bot"):
                    try:
                        shutil.rmtree("VFS_Session_Bot")
                    except Exception as rm_e:
                        print(f"[monitor_slots] Failed to delete VFS_Session_Bot: {rm_e}")
            
        print("[monitor_slots] Session ended. Rotating proxy if available...", flush=True)
        if getattr(config, 'proxy_list', None) and len(config.proxy_list) > 1:
            available = [p for p in config.proxy_list if p != config.proxy_url]
            if available:
                config.proxy_url = random.choice(available)
            else:
                config.proxy_url = random.choice(config.proxy_list)
            print(f"[monitor_slots] Rotated to new proxy: {config.proxy_url}", flush=True)
        
        await asyncio.sleep(10)


async def run_once_for_debug(config: EngineConfig) -> None:
    """
    Helper to run a single monitoring iteration for debugging instead of an infinite loop.
    """
    browser = await _create_browser(config)
    page = await prepare_page(browser)
    try:
        await page.goto(config.base_url, wait_until="networkidle")
    finally:
        await browser.close()

