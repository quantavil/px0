import { html, raw } from "hono/html";
import { moonIcon, sunIcon } from "../icons";
import { colorScheme, THEME_COLORS, type Theme, toggleLabel } from "../theme";

/** Server-rendered from the cookie, so there is no flash and no inline script. */
export function themeHead(theme: Theme) {
  return html`<meta name="color-scheme" content="${colorScheme(theme)}">
        <meta name="theme-color" content="${THEME_COLORS[theme]}">
        <script src="/static/theme.js" defer></script>`;
}

export function themeToggle(theme: Theme) {
  const label = toggleLabel(theme);
  return html`<button type="button" id="themeToggle" class="btn-action" title="${label}" aria-label="${label}">${raw(moonIcon)}${raw(sunIcon)}</button>`;
}
