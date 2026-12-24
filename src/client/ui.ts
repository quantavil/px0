/**
 * Two-click confirmation for destructive buttons: the first click arms, the
 * second runs `action`. Resolving false shows "Failed" and disarms.
 */
export function armConfirm(
  button: HTMLButtonElement,
  label: HTMLElement,
  action: () => Promise<boolean>,
): void {
  const idle = label.textContent ?? "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const reset = () => {
    button.classList.remove("armed", "failed");
    label.textContent = idle;
    button.setAttribute("aria-label", idle);
  };
  const show = (state: "armed" | "failed", text: string) => {
    button.classList.add(state);
    label.textContent = text;
    button.setAttribute("aria-label", text);
  };

  button.addEventListener("click", async () => {
    clearTimeout(timer);
    if (!button.classList.contains("armed")) {
      reset();
      show("armed", "Confirm?");
      timer = setTimeout(reset, 3000);
      return;
    }
    button.disabled = true;
    const ok = await action();
    button.disabled = false;
    if (ok) return;
    reset();
    show("failed", "Failed");
    timer = setTimeout(reset, 2500);
  });
}

/** Shows/hides a QR code for `url()` in `panel`. */
export function bindQrToggle(
  button: HTMLElement,
  panel: HTMLElement,
  url: () => string,
): void {
  button.setAttribute("aria-expanded", "false");
  button.addEventListener("click", async () => {
    const open = panel.hidden;
    button.setAttribute("aria-expanded", String(open));
    panel.hidden = !open;
    if (!open) return;
    try {
      const { renderQr } = (await import(
        "/static/qr.js"
      )) as unknown as typeof import("./qr");
      panel.innerHTML = renderQr(url());
      const svg = panel.querySelector("svg");
      svg?.setAttribute("role", "img");
      svg?.setAttribute("aria-label", "QR code for this link");
    } catch {
      panel.textContent = "Could not make a QR code for this link.";
    }
  });
}
