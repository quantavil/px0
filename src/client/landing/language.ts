import { detectLanguage } from "./detect";

export function createLanguagePicker(select: HTMLSelectElement) {
  const auto = select.options[0];
  let detected = "md";

  const label = (value: string) =>
    Array.from(select.options).find((o) => o.value === value)?.text ?? value;

  return {
    update(text: string) {
      detected = detectLanguage(text);
      auto.text =
        text.trim() && detected !== "md" ? `Auto · ${label(detected)}` : "Auto";
    },
    /** "" when the paste renders as markdown. */
    get ext() {
      const value = select.value === "auto" ? detected : select.value;
      return value === "md" ? "" : value;
    },
    set(ext: string) {
      if (!Array.from(select.options).some((o) => o.value === ext)) {
        select.add(new Option(`.${ext}`, ext));
      }
      select.value = ext;
    },
    reset() {
      select.value = "auto";
    },
  };
}
export type LanguagePicker = ReturnType<typeof createLanguagePicker>;
