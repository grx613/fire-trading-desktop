// Our own test runs of the app (FIRE_DESKTOP_CHECK=1 — the smoke test on the
// build server) must not count as visitors: requests to our site carry
// X-Bothub-Check: 1 and requests to the analytics counters are cancelled. The
// same pattern the site uses for its own browser checks (the site's tests
// compare the two). Real users never get this.
export const CHECK_HEADER = 'X-Bothub-Check';
export const ANALYTICS_RE = /^https?:\/\/([^/]+\.)?(googletagmanager\.com|google-analytics\.com|analytics\.google\.com|doubleclick\.net|mc\.yandex\.(ru|com)|cloudflareinsights\.com)([/:?#]|$)|^https?:\/\/([^/]+\.)?yandex\.(ru|com)\/metrika|\/cdn-cgi\/rum\b/i;
