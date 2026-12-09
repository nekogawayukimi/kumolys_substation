import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOST_PREFIX, hostFilePath, openBeside, relativeTo } from '../src/main/hostFiles';

describe('vidéo à côté d’un sous-titre (section projet des .ass)', () => {
  it('retrouve la vidéo relative au .ass sans donner son chemin à la page', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'kss-'));
    await mkdir(path.join(root, 'subs'));
    await mkdir(path.join(root, 'videos'));
    const video = path.join(root, 'videos', 'girlsundpanzer_S01E09_第9話.mkv');
    await writeFile(video, 'x');
    const ass = path.join(root, 'subs', 'ep9.ass');

    const found = await openBeside(ass, '../videos/girlsundpanzer_S01E09_第9話.mkv');
    expect(found.id).toBeTruthy();
    expect(found.name).toBe('girlsundpanzer_S01E09_第9話.mkv');
    expect(hostFilePath(HOST_PREFIX + found.id)).toBe(video);
    // Même fichier : même identifiant.
    expect((await openBeside(ass, '..\\videos\\girlsundpanzer_S01E09_第9話.mkv')).id).toBe(
      found.id,
    );

    const missing = await openBeside(ass, '../videos/absente.mkv');
    expect(missing.id).toBeNull();
    expect(missing.searchedIn).toBe(path.join(root, 'videos'));
    expect(hostFilePath(HOST_PREFIX + 'inconnu')).toBeUndefined();

    expect(relativeTo(ass, video)).toBe('../videos/girlsundpanzer_S01E09_第9話.mkv');
    expect(relativeTo(ass, path.join(root, 'subs', 'ep9.mkv'))).toBe('ep9.mkv');
  });

  it('refuse un chemin invalide', async () => {
    await expect(openBeside('/tmp/a.ass', '')).rejects.toThrow();
    await expect(openBeside('/tmp/a.ass', 42)).rejects.toThrow();
  });
});
