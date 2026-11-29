"""Browser URLs, models, and reasoning defaults."""

from cores.platform.browser_profile import APP_BROWSER_PROFILE_PATH
from cores.config.runtime import option


SELENIUM_PROFILE_PATH = str(APP_BROWSER_PROFILE_PATH)
LINK_GEMINI = str(
    option("link_gemini", "https://gemini.google.com/app")
)
LINK_CHATGPT = str(option("link_chatgpt", "https://chatgpt.com/"))
LINK_AI_STUDIO = str(option("link_ai_studio", ""))

WEB_MODEL_FREE = "free"
WEB_MODEL_PRO = "pro"
WEB_MODEL_THINKING = "thinking"
SELECT_MODEL = str(option("gemini_web_model", "4 Hydrogen"))
WEB_THINKING_LEVEL = str(option("gemini_thinking", "medium"))

CHATGPT_SELECT_MODE = str(option("chatgpt_mode", "chat"))
CHATGPT_SELECT_THINKING = str(option("chatgpt_thinking", "cao"))
CHATGPT_SELECT_MODEL = str(option("chatgpt_model", "gpt-5.6 sol"))
