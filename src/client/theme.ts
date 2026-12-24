import {
  colorScheme,
  parseTheme,
  THEME_COLORS,
  THEME_COOKIE,
  type Theme,
  toggleLabel,
} from "../theme";

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", THEME_COLORS[theme]);
  document
    .querySelector('meta[name="color-scheme"]')
    ?.setAttribute("content", colorScheme(theme));
  const button = document.getElementById("themeToggle");
  button?.setAttribute("aria-label", toggleLabel(theme));
  button?.setAttribute("title", toggleLabel(theme));
}

const saved = () =>
  parseTheme(
    document.cookie
      .split("; ")
      .find((pair) => pair.startsWith(`${THEME_COOKIE}=`))
      ?.split("=")[1],
  );

document.addEventListener("click", (event) => {
  if (!(event.target as Element | null)?.closest?.("#themeToggle")) return;
  const next =
    document.documentElement.dataset.theme === "dim" ? "light" : "dim";
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  // biome-ignore lint/suspicious/noDocumentCookie: Cookie Store API is not in every supported browser.
  document.cookie = `${THEME_COOKIE}=${next}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  apply(next);
});

// A page restored from the back/forward cache may predate the last toggle.
window.addEventListener("pageshow", (event) => {
  if (event.persisted) apply(saved());
});
