import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildLatestJson,
  DEFAULT_RELEASE_NOTES,
} from '../.github/scripts/generate-latest-json.mjs';

describe('release updater latest.json builder', () => {
  const repository = 'Vinello28/lonestar';
  const tagName = 'v1.7.1';
  const version = '1.7.1';
  const pubDate = '2026-12-02T14:50:00.000Z';

  const v171Assets = [
    { name: 'LoneStar_1.7.1_aarch64.dmg' },
    { name: 'LoneStar_1.7.1_amd64.AppImage' },
    { name: 'LoneStar_1.7.1_amd64.AppImage.sig' },
    { name: 'LoneStar_1.7.1_amd64.deb' },
    { name: 'LoneStar_1.7.1_amd64.deb.sig' },
    { name: 'LoneStar_1.7.1_x64-setup.exe' },
    { name: 'LoneStar_1.7.1_x64-setup.exe.sig' },
    { name: 'LoneStar_1.7.1_x64.dmg' },
    { name: 'LoneStar_1.7.1_x64_en-US.msi' },
    { name: 'LoneStar_1.7.1_x64_en-US.msi.sig' },
    { name: 'LoneStar_aarch64.app.tar.gz' },
    { name: 'LoneStar_aarch64.app.tar.gz.sig' },
    { name: 'LoneStar_x64.app.tar.gz' },
    { name: 'LoneStar_x64.app.tar.gz.sig' },
  ];

  const v171Signatures: Record<string, string> = {
    'LoneStar_1.7.1_amd64.AppImage.sig': 'sig-linux-appimage\n',
    'LoneStar_1.7.1_amd64.deb.sig': 'sig-linux-deb\n',
    'LoneStar_1.7.1_x64-setup.exe.sig': 'sig-windows-nsis  \n',
    'LoneStar_1.7.1_x64_en-US.msi.sig': 'sig-windows-msi\n',
    'LoneStar_aarch64.app.tar.gz.sig': 'sig-darwin-aarch64\n',
    'LoneStar_x64.app.tar.gz.sig': 'sig-darwin-x64\n',
  };

  it('builds all 10 Tauri v2 platform entries for the exact v1.7.1 asset set', () => {
    const manifest = buildLatestJson({
      version,
      notes: DEFAULT_RELEASE_NOTES,
      pubDate,
      repository,
      tagName,
      assets: v171Assets,
      signatures: v171Signatures,
      expectedPlatforms: [
        'darwin-aarch64',
        'darwin-x86_64',
        'linux-x86_64',
        'windows-x86_64',
      ],
    });

    expect(manifest.version).toBe('1.7.1');
    expect(manifest.notes).toBe(DEFAULT_RELEASE_NOTES);
    expect(manifest.pub_date).toBe(pubDate);
    expect(Object.keys(manifest.platforms)).toEqual([
      'darwin-aarch64',
      'darwin-aarch64-app',
      'darwin-x86_64',
      'darwin-x86_64-app',
      'linux-x86_64',
      'linux-x86_64-appimage',
      'linux-x86_64-deb',
      'windows-x86_64',
      'windows-x86_64-msi',
      'windows-x86_64-nsis',
    ]);

    expect(manifest.platforms['darwin-aarch64']).toEqual({
      signature: 'sig-darwin-aarch64',
      url: 'https://github.com/Vinello28/lonestar/releases/download/v1.7.1/LoneStar_aarch64.app.tar.gz',
    });
    expect(manifest.platforms['darwin-x86_64']).toEqual({
      signature: 'sig-darwin-x64',
      url: 'https://github.com/Vinello28/lonestar/releases/download/v1.7.1/LoneStar_x64.app.tar.gz',
    });
    expect(manifest.platforms['linux-x86_64']).toEqual({
      signature: 'sig-linux-appimage',
      url: 'https://github.com/Vinello28/lonestar/releases/download/v1.7.1/LoneStar_1.7.1_amd64.AppImage',
    });
    expect(manifest.platforms['linux-x86_64-deb']).toEqual({
      signature: 'sig-linux-deb',
      url: 'https://github.com/Vinello28/lonestar/releases/download/v1.7.1/LoneStar_1.7.1_amd64.deb',
    });
    expect(manifest.platforms['windows-x86_64']).toEqual({
      signature: 'sig-windows-msi',
      url: 'https://github.com/Vinello28/lonestar/releases/download/v1.7.1/LoneStar_1.7.1_x64_en-US.msi',
    });
    expect(manifest.platforms['windows-x86_64-nsis']).toEqual({
      signature: 'sig-windows-nsis',
      url: 'https://github.com/Vinello28/lonestar/releases/download/v1.7.1/LoneStar_1.7.1_x64-setup.exe',
    });

    for (const entry of Object.values(manifest.platforms)) {
      expect(entry.url).not.toContain('untagged-');
      expect(entry.signature).toBe(entry.signature.trim());
    }
  });

  it('falls back to NSIS .exe and Linux .deb when .msi and .AppImage are absent', () => {
    const manifest = buildLatestJson({
      version,
      notes: DEFAULT_RELEASE_NOTES,
      pubDate,
      repository,
      tagName,
      assets: [
        { name: 'LoneStar_1.7.1_x64-setup.exe' },
        { name: 'LoneStar_1.7.1_x64-setup.exe.sig' },
        { name: 'LoneStar_1.7.1_amd64.deb' },
        { name: 'LoneStar_1.7.1_amd64.deb.sig' },
      ],
      signatures: {
        'LoneStar_1.7.1_x64-setup.exe.sig': 'sig-nsis',
        'LoneStar_1.7.1_amd64.deb.sig': 'sig-deb',
      },
    });

    expect(manifest.platforms['windows-x86_64']).toEqual({
      signature: 'sig-nsis',
      url: 'https://github.com/Vinello28/lonestar/releases/download/v1.7.1/LoneStar_1.7.1_x64-setup.exe',
    });
    expect(manifest.platforms['windows-x86_64-nsis']).toEqual(
      manifest.platforms['windows-x86_64'],
    );
    expect(manifest.platforms['linux-x86_64']).toEqual({
      signature: 'sig-deb',
      url: 'https://github.com/Vinello28/lonestar/releases/download/v1.7.1/LoneStar_1.7.1_amd64.deb',
    });
    expect(manifest.platforms['linux-x86_64-deb']).toEqual(
      manifest.platforms['linux-x86_64'],
    );
  });

  it('throws when no signed updater assets exist or an expected platform is missing', () => {
    expect(() =>
      buildLatestJson({
        version,
        notes: DEFAULT_RELEASE_NOTES,
        pubDate,
        repository,
        tagName,
        assets: [{ name: 'LoneStar_1.7.1_x64.dmg' }],
        signatures: {},
      }),
    ).toThrow(/No signed updater assets found/);

    expect(() =>
      buildLatestJson({
        version,
        notes: DEFAULT_RELEASE_NOTES,
        pubDate,
        repository,
        tagName,
        assets: [
          { name: 'LoneStar_aarch64.app.tar.gz' },
          { name: 'LoneStar_aarch64.app.tar.gz.sig' },
        ],
        signatures: {
          'LoneStar_aarch64.app.tar.gz.sig': 'sig-mac-arm',
        },
        expectedPlatforms: ['darwin-aarch64', 'windows-x86_64'],
      }),
    ).toThrow(/Missing expected updater platform\(s\) \[windows-x86_64\]/);
  });
});

describe('release workflow single-writer latest.json invariants', () => {
  it('separates create-release, parallel build/upload (without updater json), and final publish-release', () => {
    const workflowPath = resolve(process.cwd(), '.github/workflows/release.yml');
    const workflow = readFileSync(workflowPath, 'utf8');

    expect(workflow).toContain('create-release:');
    expect(workflow).toContain('publish-tauri:');
    expect(workflow).toContain('needs: create-release');
    expect(workflow).toContain('releaseId: ${{ needs.create-release.outputs.release_id }}');
    expect(workflow).toContain('includeUpdaterJson: false');
    expect(workflow).toContain('publish-release:');
    expect(workflow).toContain('needs: [create-release, publish-tauri]');
    expect(workflow).toContain('.github/scripts/generate-latest-json.mjs');
    expect(workflow).not.toContain('includeUpdaterJson: true');
    expect(workflow).not.toContain('includeUpdaterJson: ${{');
  });
});
