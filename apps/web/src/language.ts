import { type Language, setFormatLanguage } from "./format.ts";
import i18n from "./i18n/index.ts";

/**
 * The device's language as the app knows it (D34): the first of the user's preferred languages
 * that is Italian or English; English when neither is there.
 */
export function deviceLanguage(): Language {
  const list = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const tag of list) {
    const code = tag.slice(0, 2).toLowerCase();
    if (code === "it" || code === "en") return code;
  }
  return "en";
}

let chosenHere: Language | null = null;

/**
 * The language was just chosen on this device: apply it at once. A change made on another device
 * waits for the next sign-in or start, so a form being filled in here is never wiped.
 */
export function languageChosenHere(lang: Language | null): void {
  chosenHere = lang ?? deviceLanguage();
}

/** Whether `lang` is the one just chosen here; the choice is used once. */
export function takeLanguageChosenHere(lang: Language): boolean {
  const was = chosenHere === lang;
  if (was) chosenHere = null;
  return was;
}

/** Texts, formats and the page's language together; the caller re-renders what shows them. */
export function applyLanguage(lang: Language): void {
  setFormatLanguage(lang);
  document.documentElement.lang = lang;
  void i18n.changeLanguage(lang);
}
