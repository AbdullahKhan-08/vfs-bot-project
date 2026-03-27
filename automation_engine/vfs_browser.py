"""
VFS browser layer using SeleniumBase (undetected Chrome + CDP mode).
Resolves Cloudflare and proxy/session issues by:
- UC mode + CDP for login page (bypasses Cloudflare detection)
- Proxy applied at launch (sticky session when provider supports it)
- IP block detection and cookie handling
- All VFS API calls from the same browser context (no extra Cloudflare hits)
"""

import json
from typing import Any, Dict, Optional

from selenium.common.exceptions import TimeoutException

from .config import EngineConfig


def _destination_slug(destination_country: str) -> str:
    """Map config destination (BRA/PRT) to URL path segment (lowercase)."""
    d = (destination_country or "BRA").upper()
    return "prt" if d == "PRT" else "bra"


def _cleanup_stale_processes():
    """Kill any stale chrome or chromedriver processes to avoid profile locks."""
    import os
    import subprocess
    if os.name == 'nt':
        try:
            # Kill chrome and chromedriver
            subprocess.run(['taskkill', '/F', '/IM', 'chrome.exe', '/T'], capture_output=True)
            subprocess.run(['taskkill', '/F', '/IM', 'chromedriver.exe', '/T'], capture_output=True)
        except:
            pass


class VFSBrowser:
    """
    Synchronous browser client for VFS Global using SeleniumBase.
    Use as context manager: `with VFSBrowser(config) as browser: ...`
    """

    def __init__(self, config: EngineConfig) -> None:
        self.config = config
        self.sb = None
        self._sb_ctx = None
        self._route = f"ago/en/{_destination_slug(config.destination_country)}"
        self._country_code = "ago"
        self._mission_code = _destination_slug(config.destination_country)

    def _login_url(self) -> str:
        dest = _destination_slug(self.config.destination_country)
        return f"{self.config.base_url}/ago/en/{dest}/login"

    def _dashboard_url(self) -> str:
        dest = _destination_slug(self.config.destination_country)
        return f"{self.config.base_url}/ago/en/{dest}/dashboard"

    def __enter__(self) -> "VFSBrowser":
        from seleniumbase import SB
        import os

        # We will use a dedicated persistent profile inside the project folder.
        # This keeps your session saved (no repeated OTPs) without conflicting
        # with your main Chrome browser window.
        project_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        real_user_data_dir = os.path.join(project_dir, "vfs_profile")
        
        if not os.path.exists(real_user_data_dir):
            try:
                os.makedirs(real_user_data_dir, exist_ok=True)
            except:
                pass
        else:
            # Clean up lock files if they exist
            locks = ["lockfile", "SingletonLock", "SingletonSocket", "SingletonCookie"]
            for lock in locks:
                lock_path = os.path.join(real_user_data_dir, lock)
                if os.path.exists(lock_path):
                    try:
                        os.remove(lock_path)
                    except:
                        pass
        
        # Proactively kill stale processes that might be holding the profile
        _cleanup_stale_processes()

        headless = getattr(self.config, "headless", False)
        proxy = self.config.proxy_url or None

        print(
            f"[VFSBrowser] Starting browser using PERSISTENT profile (headless={headless}, proxy={'yes' if proxy else 'no'})...",
            flush=True,
        )
        print(f"[VFSBrowser] Profile path: {real_user_data_dir}", flush=True)
        
        browser_params = {
            "uc": True,
            "headless2": headless,
            "user_data_dir": real_user_data_dir,
            "proxy": proxy,
            "chromium_arg": "--disable-gpu,--disable-software-rasterizer,--disable-dev-shm-usage",
        }
        self._sb_ctx = SB(**browser_params)
        self.sb = self._sb_ctx.__enter__()
        print("[VFSBrowser] Browser successfully started and profile locked.", flush=True)
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        print("[VFSBrowser] Detaching from browser session...", flush=True)
        if self._sb_ctx is not None:
            # By NOT calling self._sb_ctx.__exit__, we leave the browser process ALIVE.
            # This allows the user to keep using the browser window even after the bot stops.
            self._sb_ctx = None
        self.sb = None
        print("[VFSBrowser] Bot detached. Browser window should remain open.", flush=True)

    def open_login_page(self) -> None:
        """Open VFS login and ensure it loads."""
        url = self._login_url()
        print(f"[VFSBrowser] Navigating to login page: {url}", flush=True)
        try:
            self.sb.open(url)
            self.sb.wait_for_ready_state_complete(timeout=20)
            self.sb.sleep(2)
        except Exception as e:
            print(f"[VFSBrowser] Navigation warning: {e}. Attempting CDP fallthrough...", flush=True)
            try:
                self.sb.activate_cdp_mode(url)
            except:
                pass
        print(f"[VFSBrowser] Current URL: {self.sb.get_current_url()}", flush=True)

    def clear_session(self) -> None:
        """Clear cookies and local/session storage to fix 'Session Expired' issues."""
        print("[VFSBrowser] Clearing session data (cookies & storage)...", flush=True)
        try:
            self.sb.delete_all_cookies()
            self.sb.execute_script("window.localStorage.clear(); window.sessionStorage.clear();")
        except Exception as e:
            print(f"[VFSBrowser] Failed to clear session data: {e}", flush=True)

    def open_dashboard_page(self) -> None:
        """Open dashboard directly."""
        url = self._dashboard_url()
        print(f"[VFSBrowser] Navigating to dashboard: {url}", flush=True)
        try:
            self.sb.open(url)
            self.sb.wait_for_ready_state_complete(timeout=20)
            self.sb.sleep(2)
        except Exception as e:
            print(f"[VFSBrowser] Navigation warning: {e} during dashboard load.", flush=True)
            try:
                self.sb.activate_cdp_mode(url)
            except:
                pass
        print(f"[VFSBrowser] Current URL: {self.sb.get_current_url()}", flush=True)

    def check_is_session_expired(self) -> bool:
        """Check if we are stuck on the 'Session Expired or Invalid' page."""
        try:
            return "page-not-found" in self.sb.get_current_url() or self.sb.is_text_visible("Session Expired or Invalid")
        except:
            return False

    def check_is_ip_blocked(self) -> bool:
        """Return True if page shows IP block / access denied."""
        try:
            alert_selector = 'div[role="alert"].alert-info'
            self.sb.wait_for_element(alert_selector, timeout=10)
            print("[VFSBrowser] IP block alert detected.", flush=True)
            return True
        except Exception:
            pass
        try:
            self.sb.assert_text("Sorry, we've been unable to progress", "h1", timeout=4)
            print("[VFSBrowser] IP block detected via heading.", flush=True)
            return True
        except Exception:
            return False

    def handle_cookies(self) -> None:
        """Accept OneTrust cookie banner if present."""
        try:
            # Change from timeout=100 (which freezes the bot!) to 2 seconds
            self.sb.wait_for_element("#onetrust-accept-btn-handler", timeout=2)
            self.sb.driver.uc_click("#onetrust-accept-btn-handler")
            print("[VFSBrowser] Cookie banner accepted.", flush=True)
        except Exception:
            print("[VFSBrowser] No cookie banner found, proceeding.", flush=True)

    def solve_captcha(self) -> None:
        """Trigger SeleniumBase GUI captcha solver, then Submit if present."""
        try:
            print("[VFSBrowser] Attempting to solve GUI Captcha...", flush=True)
            self.sb.uc_gui_click_captcha()
            # Stable submit button outside the text label
            submit_sel = 'button[type="submit"], button.mat-primary, .btn-block'
            self.sb.uc_click(submit_sel)
            print("[VFSBrowser] Captcha solved and submitted.", flush=True)
        except Exception as e:
            print(f"[VFSBrowser] Captcha solving attempt failed or no captcha present: {e}", flush=True)
            try:
                self.sb.save_screenshot("C:/bot_py/captcha_failure.png")
            except Exception:
                pass

    def enter_credentials(self, email: str, password: str) -> None:
        """Type email and password into login form aggressively without delay."""
        print(f"[VFSBrowser] Instantly entering credentials...", flush=True)
        email_sel = "input[formcontrolname='username'], input[placeholder*='Email'], #mat-input-0, #email"
        pwd_sel = "input[formcontrolname='password'], input[placeholder*='Password'], #mat-input-1, #password"
        
        import time
        # Aggressive loop to fill credentials the millisecond they appear in DOM
        for _ in range(60): # 30 seconds max 
            try:
                if self.sb.is_element_visible(email_sel):
                    try:
                        # Attempt standard type
                        self.sb.type(email_sel, email, timeout=0)
                        self.sb.type(pwd_sel, password, timeout=0)
                    except Exception:
                        # Fallback
                        self.sb.cdp.press_keys(email_sel, email)
                        self.sb.cdp.press_keys(pwd_sel, password)
                    break
            except Exception:
                pass
            time.sleep(0.5)
                
        # Wait for the Sign In button to be clickable
        try:
            # Prefer type="submit" or specific mat classes over text
            login_btn_sel = "button[type='submit'], button.mat-btn-lg, button.mat-raised-button.mat-primary"
            self.sb.wait_for_element(login_btn_sel, timeout=5)
        except:
            pass
            
        self.solve_captcha()
        print("[VFSBrowser] Credentials entered.", flush=True)

    def submit_login(self) -> None:
        """Click the main login button."""
        print("[VFSBrowser] Clicking login button...", flush=True)
        try:
            # Multiple stable selectors for the login button
            login_selectors = "button[type='submit'], button.mat-raised-button.mat-primary, button.mat-btn-lg"
            self.sb.click(login_selectors)
        except Exception as exc:
            print(f"[VFSBrowser] Failed to click login button via normal click: {exc}", flush=True)
            try:
                self.sb.driver.uc_click("button.mat-btn-lg")
            except Exception:
                pass
        print("[VFSBrowser] Login button clicked; waiting for redirect.", flush=True)
        self.sb.wait_for_ready_state_complete()
        # Dynamic wait for next element (OTP form or Dashboard) rather than fixed sleep
        try:
            next_state_sel = "input[formcontrolname='otp'], button.btn-brand-accent, button.mat-raised-button.mat-primary, .error-message"
            self.sb.wait_for_element_visible(next_state_sel, timeout=15)
        except Exception:
            self.sb.sleep(2)  # Fallback sleep if element didn't pop up immediately

    def get_auth_token(self) -> Optional[str]:
        """Read JWT from sessionStorage after successful login."""
        
        try:
            token = self.sb.execute_script("""
var t = sessionStorage.getItem('accessToken') 
     || sessionStorage.getItem('jwtToken') 
     || localStorage.getItem('accessToken') 
     || localStorage.getItem('jwtToken');
return t;
""")
            
            if isinstance(token, str) and token.strip():
                print(f"[VFSBrowser] JWT retrieved (length={len(token)}).", flush=True)
                return token
            print("[VFSBrowser] JWT not found in sessionStorage.", flush=True)
            return None
        except Exception as e:
            print(f"[VFSBrowser] Failed to read JWT: {e!r}", flush=True)
            return None

    def check_slots(self, jwt_token: str, login_user: str) -> Dict[str, Any]:
        """
        Call VFS slot-check API from the browser (same session, no Cloudflare).
        Returns dict with status, body, and optional error.
        """
        route = self._route
        body = {
            "countryCode": self._country_code,
            "missionCode": self._mission_code,
            "vacCode": "default",
            "visaCategoryCode": getattr(self.config, "visa_category_code", "TA"),
            "roleName": "Individual",
            "loginUser": login_user,
            "payCode": "",
        }
        js_code = f"""
        const done = arguments[0];
        const url = 'https://lift-api.vfsglobal.com/appointment/CheckIsSlotAvailable';
        const headers = {{
            'accept': 'application/json, text/plain, */*',
            'content-type': 'application/json;charset=UTF-8',
            'authorize': {json.dumps(jwt_token)},
            'route': {json.dumps(route)}
        }};
        const body = {json.dumps(body)};
        fetch(url, {{
            method: 'POST',
            headers,
            credentials: 'include',
            body: JSON.stringify(body)
        }})
        .then(async r => {{
            const text = await r.text();
            done(JSON.stringify({{
                status: r.status,
                statusText: r.statusText,
                body: text
            }}));
        }})
        .catch(e => done(JSON.stringify({{ error: (e && e.message) ? e.message : String(e) }})));
        """
        raw = self.sb.execute_async_script(js_code)
        result = json.loads(raw) if isinstance(raw, str) else raw
        if isinstance(result.get("body"), str):
            try:
                result["body"] = json.loads(result["body"])
            except (ValueError, TypeError):
                pass
        return result

    def robust_click(self, selector: str, timeout: int = 15, retries: int = 3) -> bool:
        print(f"[VFSBrowser] Attempting to click {selector}", flush=True)
        for attempt in range(retries):
            try:
                self.sb.wait_for_element_visible(selector, timeout=timeout)
                self.sb.wait_for_element_clickable(selector, timeout=timeout)
                el = self.sb.find_element(selector)
                self.sb.execute_script("arguments[0].scrollIntoView({block: 'center', inline: 'nearest'});", el)
                self.sb.sleep(0.5)
                try:
                    self.sb.click(selector)
                except Exception:
                    self.sb.execute_script("arguments[0].click();", el)
                print(f"[VFSBrowser] Successfully clicked {selector}", flush=True)
                return True
            except Exception as e:
                print(f"[VFSBrowser] Click attempt {attempt + 1} failed for {selector}: {e}", flush=True)
                self.sb.sleep(1)
        return False

    def robust_fill(self, selector: str, value: str, timeout: int = 15, retries: int = 3) -> bool:
        print(f"[VFSBrowser] Attempting to fill {selector} with value", flush=True)
        for attempt in range(retries):
            try:
                self.sb.wait_for_element_visible(selector, timeout=timeout)
                self.sb.wait_for_element_clickable(selector, timeout=timeout)
                # scroll into view
                el = self.sb.find_element(selector)
                self.sb.execute_script("arguments[0].scrollIntoView({block: 'center', inline: 'nearest'});", el)
                self.sb.sleep(0.5)
                self.sb.click(selector)
                self.sb.clear(selector)
                self.sb.type(selector, value)
                self.sb.sleep(0.5)
                
                # Trigger React/JS events explicitly
                js_events = "arguments[0].dispatchEvent(new Event('input', { bubbles: true })); arguments[0].dispatchEvent(new Event('change', { bubbles: true })); arguments[0].dispatchEvent(new Event('blur', { bubbles: true }));"
                self.sb.execute_script(js_events, el)
                self.sb.sleep(0.5)
                
                # verify
                actual_value = self.sb.get_value(selector)
                if actual_value == value:
                    print(f"[VFSBrowser] Successfully filled and verified {selector}", flush=True)
                    return True
                else:
                    print(f"[VFSBrowser] Verification failed for {selector}. Expected {value}, got {actual_value!r}", flush=True)
            except Exception as e:
                print(f"[VFSBrowser] Fill attempt {attempt + 1} failed for {selector}: {e}", flush=True)
            self.sb.sleep(1)
        return False

    def robust_select(self, selector: str, visible_text: str, timeout: int = 15, retries: int = 3) -> bool:
        print(f"[VFSBrowser] Attempting to select {visible_text} in {selector}", flush=True)
        for attempt in range(retries):
            try:
                self.sb.wait_for_element_visible(selector, timeout=timeout)
                self.sb.wait_for_element_clickable(selector, timeout=timeout)
                el = self.sb.find_element(selector)
                self.sb.execute_script("arguments[0].scrollIntoView({block: 'center', inline: 'nearest'});", el)
                self.sb.sleep(0.5)
                self.sb.select_option_by_text(selector, visible_text)
                self.sb.sleep(0.5)
                
                js_events = "arguments[0].dispatchEvent(new Event('change', { bubbles: true })); arguments[0].dispatchEvent(new Event('blur', { bubbles: true }));"
                self.sb.execute_script(js_events, el)
                self.sb.sleep(0.5)
                
                print(f"[VFSBrowser] Successfully selected {visible_text} in {selector}", flush=True)
                return True
            except Exception as e:
                print(f"[VFSBrowser] Select attempt {attempt + 1} failed for {selector}: {e}", flush=True)
                self.sb.sleep(1)
        return False

    def book_appointment_ui(self, applicant: dict, manual_mode: bool) -> bool:
        """
        Navigate the UI to book the appointment for the given applicant.
        """
        print(f"[VFSBrowser] Starting UI booking flow for {applicant.get('fullName')}...", flush=True)
        try:
            # 1. Start application
            self.sb.open(self._dashboard_url())
            # Stable Dashboard/Start selectors
            try:
                start_btn_sel = 'button.btn-brand-accent, button.mat-raised-button.mat-primary, .btn-block.btn-brand-accent'
                self.robust_click(start_btn_sel, timeout=15)
                # Wait for form or add buttons to load
                form_ready_sel = "input[formcontrolname='firstName'], button.mat-stroked-button.mat-primary, .add-applicant-btn"
                self.sb.wait_for_element_visible(form_ready_sel, timeout=15)
            except Exception:
                print("[VFSBrowser] Could not click start booking button, possibly already on form.", flush=True)
                
            # Check for "Add Application" button
            add_app_sel = "button.mat-stroked-button.mat-primary, button.mat-button-base.mat-primary, .btn-brand-accent"
            try:
                if self.sb.is_element_visible(add_app_sel):
                    print("[VFSBrowser] Found 'Add applicant' button. Clicking it...", flush=True)
                    self.robust_click(add_app_sel)
                    self.sb.wait_for_element_visible("input[formcontrolname='firstName']", timeout=15)
            except Exception:
                pass

            # 2. Fill Applicant Details (Form) or Bulk Upload
            if applicant.get("is_bulk") and applicant.get("file_path"):
                print(f"[VFSBrowser] Executing Bulk Upload from {applicant.get('file_path')}...", flush=True)
                import os
                if os.path.exists(applicant.get("file_path")):
                    try:
                        self.sb.choose_file("input[type='file']", applicant.get("file_path"))
                        self.sb.sleep(2)
                        # Wait for upload success table / toast
                        self.sb.wait_for_element_visible("text:contains('Success'), text:contains('uploaded successfully'), table.mat-table", timeout=20)
                        print("[VFSBrowser] Bulk uploaded successfully.", flush=True)
                    except Exception as e:
                        print(f"[VFSBrowser] Bulk upload failed: {e}", flush=True)
                        self.sb.save_screenshot("C:/bot_py/bulk_upload_error.png")
                        try:
                            console_logs = self.sb.get_browser_logs()
                            print(f"[VFSBrowser] Console logs: {console_logs}", flush=True)
                        except Exception:
                            pass
                else:
                    print(f"[VFSBrowser] Bulk file not found: {applicant.get('file_path')}", flush=True)
            else:
                print("[VFSBrowser] Filling applicant details...", flush=True)
                if applicant.get("fullName"):
                    self.robust_fill("input[formcontrolname='firstName'], #firstName, input[placeholder*='name']", applicant["fullName"])
                if applicant.get("passportNumber"):
                    self.robust_fill("input[formcontrolname='passport'], #passport, input[placeholder*='passport']", applicant["passportNumber"])
                if applicant.get("dob"):
                    self.robust_fill("input[formcontrolname='dob'], #dob, input[placeholder*='birth']", applicant["dob"])
                if applicant.get("nationality"):
                    # Use select if it's a dropdown, otherwise default to fill
                    try:
                        self.robust_select("select[formcontrolname='nationality'], select#nationality", applicant["nationality"], timeout=3)
                    except Exception:
                        self.robust_fill("input[formcontrolname='nationality'], #nationality, input[placeholder*='nationality']", applicant["nationality"])
                if applicant.get("email"):
                    self.robust_fill("input[formcontrolname='email'], #email, input[placeholder*='email']", applicant["email"])
    
                # Verify if there is an "Add" or "Submit" specific to the application modal
                add_modal_sel = "button[type='submit'].mat-primary, button.mat-raised-button.mat-primary, .mat-dialog-actions button.mat-primary"
                try:
                    if self.sb.is_element_visible(add_modal_sel):
                        print("[VFSBrowser] Submitting applicant sub-form...", flush=True)
                        self.robust_click(add_modal_sel)
                        # Verify Success Confirmation
                        try:
                            self.sb.wait_for_element_visible("table.mat-table, .alert-success, snack-bar-container", timeout=15)
                            print("[VFSBrowser] Verified sub-form submitted successfully.", flush=True)
                        except Exception as e:
                            print(f"[VFSBrowser] Sub-form success verification failed (no success indicator seen): {e}", flush=True)
                            self.sb.save_screenshot("C:/bot_py/add_applicant_error.png")
                            try:
                                console_logs = self.sb.get_browser_logs()
                                print(f"[VFSBrowser] Console errors during submission failure: {console_logs}", flush=True)
                            except Exception:
                                pass
                            return False # Mark submission as failed
                except Exception as e:
                    print(f"[VFSBrowser] Submitting applicant sub-form crashed: {e}", flush=True)
                    return False

            # 3. Click Continue / Save
            try:
                next_btn_sel = "button.next-btn, button.mat-raised-button.mat-primary, .btn-brand-accent[type='submit']"
                self.robust_click(next_btn_sel, timeout=10)
                # Dynamic wait for calendar or next page
                self.sb.wait_for_element_visible("td.available, div.date-avail, .fc-day-future, .calendar-container", timeout=15)
            except Exception:
                pass

            # 4. Slot Selection (UI Calendar)
            print("[VFSBrowser] Attempting to select earliest slot from UI...", flush=True)
            try:
                # This depends heavily on VFS frontend (FullCalendar or custom)
                # It usually involves clicking an available date cell (e.g. green box)
                date_cell = "td.available, div.date-avail, .fc-day-future:not(.fc-day-disabled)"
                if self.sb.is_element_visible(date_cell):
                    self.sb.click(date_cell)
                    self.sb.sleep(1)  # Brief wait for UI to handle click
                    
                    # Time selection if drop down
                    time_sel = "input[type='radio'], select.time-dropdown"
                    if self.sb.is_element_visible(time_sel):
                        self.sb.click(time_sel)
                        self.sb.sleep(1)
            except Exception as e:
                print(f"[VFSBrowser] Auto slot selection failed/skipped: {e}", flush=True)

            # 5. Review & Submit
            if manual_mode:
                print("=============================================================", flush=True)
                print("[VFSBrowser] MANUAL MODE IS ON. BOT WILL PAUSE INDEFINITELY.", flush=True)
                print("[VFSBrowser] Review the booking in the browser and submit it manually.", flush=True)
                print("=============================================================", flush=True)
                import time
                while True:
                    time.sleep(10)
            else:
                print("[VFSBrowser] Auto-submitting the booking...", flush=True)
                try:
                    confirm_btn_sel = "button.mat-raised-button.mat-accent, button.mat-primary, .btn-brand-accent"
                    self.sb.wait_for_element_clickable(confirm_btn_sel, timeout=15)
                    self.sb.click(confirm_btn_sel)
                    self.sb.wait_for_ready_state_complete()
                    return True
                except Exception as e:
                    print(f"[VFSBrowser] Submit failed: {e}", flush=True)
                    return False
        except Exception as e:
            print(f"[VFSBrowser] Error during UI auto-booking: {e}", flush=True)
            try:
                self.sb.save_screenshot("C:/bot_py/booking_error.png")
            except:
                pass
            return False
