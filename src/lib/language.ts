/** Language the visitor picked in the language popup ('en' | 'ru'), or undefined if none/unavailable. */
export function getSelectedLanguage(): string | undefined {
  try {
    return localStorage.getItem('languageSelected') || undefined;
  } catch {
    return undefined;
  }
}
