import { readFile, rename, writeFile } from 'node:fs/promises';
import { isLanguageChoice, SYSTEM_LANGUAGE } from '../shared/languages';

/** Réglages de l'app pour toutes les fenêtres (aujourd'hui : la langue). */
export class AppSettings {
  private languageChoice = SYSTEM_LANGUAGE;
  constructor(private readonly file: string) {}

  async load(): Promise<void> {
    try {
      const raw = JSON.parse(await readFile(this.file, 'utf8')) as { language?: unknown };
      if (isLanguageChoice(raw.language)) this.languageChoice = raw.language;
    } catch {
      // Premier lancement ou fichier abîmé : réglages par défaut.
    }
  }

  get language(): string {
    return this.languageChoice;
  }

  async setLanguage(choice: string): Promise<void> {
    if (!isLanguageChoice(choice)) return;
    this.languageChoice = choice;
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, JSON.stringify({ language: choice }), { mode: 0o600 });
    await rename(tmp, this.file);
  }
}
