import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_RELEASE_NOTES =
  'Cross-platform release of LoneStar — Native iStar 2.0 (i*) Modeling Studio built with Rust (Tauri v2) & Svelte 5.';

/**
 * @typedef {Object} ReleaseAsset
 * @property {string} name
 * @property {number} [id]
 */

/**
 * @typedef {Object} UpdaterPlatformEntry
 * @property {string} signature
 * @property {string} url
 */

/**
 * @typedef {Object} LatestJson
 * @property {string} version
 * @property {string} notes
 * @property {string} pub_date
 * @property {Record<string, UpdaterPlatformEntry>} platforms
 */

/**
 * @typedef {Object} BuildLatestJsonInput
 * @property {string} version
 * @property {string} notes
 * @property {string} [pubDate]
 * @property {string} [serverUrl]
 * @property {string} repository
 * @property {string} tagName
 * @property {ReleaseAsset[]} assets
 * @property {Record<string, string>} signatures
 * @property {string[]} [expectedPlatforms]
 */

/**
 * @typedef {Object} ClassifiedTarget
 * @property {'darwin' | 'windows' | 'linux'} os
 * @property {'aarch64' | 'x86_64' | 'universal' | 'i686'} arch
 * @property {'app' | 'msi' | 'nsis' | 'appimage' | 'deb' | 'rpm'} bundle
 * @property {number} priority
 */

/** @type {Array<{ suffix: string; os: 'darwin' | 'windows' | 'linux'; bundle: 'app' | 'msi' | 'nsis' | 'appimage' | 'deb' | 'rpm'; priority: number }>} */
const BUNDLE_RULES = [
  { suffix: '.app.tar.gz', os: 'darwin', bundle: 'app', priority: 100 },
  { suffix: '.msi', os: 'windows', bundle: 'msi', priority: 100 },
  { suffix: '.msi.zip', os: 'windows', bundle: 'msi', priority: 99 },
  { suffix: '.exe', os: 'windows', bundle: 'nsis', priority: 90 },
  { suffix: '.nsis.zip', os: 'windows', bundle: 'nsis', priority: 89 },
  { suffix: '.AppImage', os: 'linux', bundle: 'appimage', priority: 100 },
  { suffix: '.AppImage.tar.gz', os: 'linux', bundle: 'appimage', priority: 99 },
  { suffix: '.deb', os: 'linux', bundle: 'deb', priority: 90 },
  { suffix: '.rpm', os: 'linux', bundle: 'rpm', priority: 80 },
];

/** @type {Array<{ pattern: RegExp; arch: 'aarch64' | 'x86_64' | 'universal' | 'i686' }>} */
const ARCH_RULES = [
  { pattern: /(?:^|[._-])(aarch64|arm64)(?:[._-]|$)/i, arch: 'aarch64' },
  { pattern: /(?:^|[._-])(x86_64|amd64|x64)(?:[._-]|$)/i, arch: 'x86_64' },
  { pattern: /(?:^|[._-])(universal)(?:[._-]|$)/i, arch: 'universal' },
  { pattern: /(?:^|[._-])(i686|i386|x86)(?:[._-]|$)/i, arch: 'i686' },
];

/**
 * Classifies a signed Tauri updater binary filename into OS, architecture, bundle, and priority.
 * @param {string} binaryName
 * @returns {ClassifiedTarget | null}
 */
export function classifyBinaryAsset(binaryName) {
  const bundleRule = BUNDLE_RULES.find((rule) => binaryName.endsWith(rule.suffix));
  if (!bundleRule) {
    return null;
  }

  const stem = binaryName.slice(0, -bundleRule.suffix.length);
  const archRule = ARCH_RULES.find((rule) => rule.pattern.test(stem));
  if (!archRule) {
    return null;
  }

  return {
    os: bundleRule.os,
    arch: archRule.arch,
    bundle: bundleRule.bundle,
    priority: bundleRule.priority,
  };
}

/**
 * Builds a deterministic Tauri v2 `latest.json` manifest from release assets and `.sig` contents.
 * @param {BuildLatestJsonInput} input
 * @returns {LatestJson}
 */
export function buildLatestJson({
  version,
  notes,
  pubDate = new Date().toISOString(),
  serverUrl = 'https://github.com',
  repository,
  tagName,
  assets,
  signatures,
  expectedPlatforms = [],
}) {
  if (!version) {
    throw new Error('Cannot build latest.json without a non-empty version.');
  }
  if (!repository) {
    throw new Error('Cannot build latest.json without a repository (owner/repo).');
  }
  if (!tagName) {
    throw new Error('Cannot build latest.json without a tagName.');
  }

  const assetNames = new Set(assets.map((asset) => asset.name));
  const normalizedServerUrl = serverUrl.replace(/\/+$/, '');
  const encodedTag = encodeURIComponent(tagName);

  /** @type {Map<string, { priority: number; entry: UpdaterPlatformEntry }>} */
  const candidates = new Map();

  /**
   * @param {string} key
   * @param {number} priority
   * @param {UpdaterPlatformEntry} entry
   */
  const recordPlatform = (key, priority, entry) => {
    const existing = candidates.get(key);
    if (!existing || priority > existing.priority) {
      candidates.set(key, { priority, entry });
    }
  };

  for (const asset of assets) {
    if (!asset.name.endsWith('.sig')) {
      continue;
    }

    const binaryName = asset.name.slice(0, -'.sig'.length);
    if (!assetNames.has(binaryName)) {
      continue;
    }

    const classified = classifyBinaryAsset(binaryName);
    if (!classified) {
      continue;
    }

    const rawSignature = signatures[asset.name];
    const signature = typeof rawSignature === 'string' ? rawSignature.trim() : '';
    if (!signature) {
      throw new Error(`Missing or empty signature content for asset "${asset.name}".`);
    }

    const url = `${normalizedServerUrl}/${repository}/releases/download/${encodedTag}/${encodeURIComponent(binaryName)}`;
    const entry = { signature, url };

    const primaryKey = `${classified.os}-${classified.arch}`;
    const bundleKey = `${classified.os}-${classified.arch}-${classified.bundle}`;

    recordPlatform(primaryKey, classified.priority, entry);
    recordPlatform(bundleKey, classified.priority, entry);
  }

  /** @type {Record<string, UpdaterPlatformEntry>} */
  const platforms = {};
  for (const key of Array.from(candidates.keys()).sort()) {
    const candidate = candidates.get(key);
    if (candidate) {
      platforms[key] = candidate.entry;
    }
  }

  const presentKeys = Object.keys(platforms);
  if (presentKeys.length === 0) {
    throw new Error(`No signed updater assets found for tag "${tagName}".`);
  }

  const missingExpected = expectedPlatforms
    .map((platform) => platform.trim())
    .filter((platform) => platform.length > 0 && !platforms[platform]);

  if (missingExpected.length > 0) {
    throw new Error(
      `Missing expected updater platform(s) [${missingExpected.join(', ')}] for tag "${tagName}". Found: [${presentKeys.join(', ')}].`,
    );
  }

  return {
    version,
    notes,
    pub_date: pubDate,
    platforms,
  };
}

/**
 * Sleeps for the specified duration.
 * @param {number} ms
 * @returns {Promise<void>}
 */
function delay(ms) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, ms));
}

/**
 * Performs a GitHub API request with optional retry on transient network/5xx/429 responses.
 * @param {string} url
 * @param {{ method?: string; token?: string; headers?: Record<string, string>; body?: string; retries?: number }} [options]
 * @returns {Promise<Response>}
 */
async function githubFetch(url, options = {}) {
  const { method = 'GET', token, headers = {}, body, retries = 3 } = options;
  /** @type {Record<string, string>} */
  const requestHeaders = {
    'User-Agent': 'lonestar-release-script',
    'X-GitHub-Api-Version': '2022-11-28',
    ...headers,
  };
  if (token) {
    requestHeaders.Authorization = `Bearer ${token}`;
  }

  /** @type {unknown} */
  let lastError;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url, {
        method,
        headers: requestHeaders,
        body,
      });

      if (response.ok) {
        return response;
      }

      const retryable = response.status === 429 || response.status >= 500;
      const errorText = await response.text();
      if (!retryable || attempt === retries) {
        throw new Error(
          `GitHub API ${method} ${url} failed with HTTP ${response.status}: ${errorText}`,
        );
      }
      lastError = new Error(`HTTP ${response.status}: ${errorText}`);
    } catch (error) {
      if (attempt === retries) {
        throw error;
      }
      lastError = error;
    }

    await delay(1000 * attempt);
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/**
 * @typedef {Object} GitHubRelease
 * @property {number} id
 * @property {string} tag_name
 * @property {boolean} draft
 * @property {string} [body]
 * @property {string} [upload_url]
 * @property {string} [html_url]
 */

/**
 * Finds a release (including drafts) by tag name using paginated release listings.
 * GitHub's `/releases/tags/{tag}` endpoint returns 404 for draft releases, so pagination is required.
 * @param {{ apiUrl: string; repository: string; tagName: string; token?: string }} params
 * @returns {Promise<GitHubRelease | null>}
 */
async function findReleaseByTag({ apiUrl, repository, tagName, token }) {
  const normalizedApi = apiUrl.replace(/\/+$/, '');
  for (let page = 1; page <= 20; page++) {
    const response = await githubFetch(
      `${normalizedApi}/repos/${repository}/releases?per_page=100&page=${page}`,
      {
        token,
        headers: { Accept: 'application/vnd.github+json' },
      },
    );
    /** @type {GitHubRelease[]} */
    const releases = await response.json();
    const match = releases.find((release) => release.tag_name === tagName);
    if (match) {
      return match;
    }
    if (releases.length < 100) {
      return null;
    }
  }
  return null;
}

/**
 * Lists all assets for a GitHub release using pagination.
 * @param {{ apiUrl: string; repository: string; releaseId: number; token?: string }} params
 * @returns {Promise<Array<{ id: number; name: string }>>}
 */
async function listAllReleaseAssets({ apiUrl, repository, releaseId, token }) {
  const normalizedApi = apiUrl.replace(/\/+$/, '');
  /** @type {Array<{ id: number; name: string }>} */
  const allAssets = [];
  for (let page = 1; page <= 20; page++) {
    const response = await githubFetch(
      `${normalizedApi}/repos/${repository}/releases/${releaseId}/assets?per_page=100&page=${page}`,
      {
        token,
        headers: { Accept: 'application/vnd.github+json' },
      },
    );
    /** @type {Array<{ id: number; name: string }>} */
    const pageAssets = await response.json();
    allAssets.push(...pageAssets);
    if (pageAssets.length < 100) {
      return allAssets;
    }
  }
  return allAssets;
}

/**
 * Resolves the target release version from tag ref or `src-tauri/tauri.conf.json`.
 * @param {string} [tauriConfPath]
 * @returns {string}
 */
export function resolveReleaseVersion(tauriConfPath = resolve(process.cwd(), 'src-tauri/tauri.conf.json')) {
  const ref = process.env.GITHUB_REF || '';
  const refName = process.env.GITHUB_REF_NAME || '';
  if (ref.startsWith('refs/tags/v') && refName) {
    const fromTag = refName.replace(/^v/i, '').trim();
    if (fromTag) {
      return fromTag;
    }
  }

  const conf = JSON.parse(readFileSync(tauriConfPath, 'utf8'));
  const fromConf = typeof conf.version === 'string' ? conf.version.trim() : '';
  if (!fromConf) {
    throw new Error(`Unable to determine release version from GITHUB_REF or ${tauriConfPath}.`);
  }
  return fromConf;
}

/**
 * Creates a draft release for the resolved version or reuses an existing release with the same tag.
 * @param {{ apiUrl: string; repository: string; token: string; notes?: string; sha?: string; githubOutputPath?: string }} params
 * @returns {Promise<{ releaseId: number; tagName: string; version: string; hasSigningKey: boolean }>}
 */
export async function createOrGetDraftRelease({
  apiUrl,
  repository,
  token,
  notes = DEFAULT_RELEASE_NOTES,
  sha = process.env.GITHUB_SHA || '',
  githubOutputPath = process.env.GITHUB_OUTPUT || '',
}) {
  if (!token) {
    throw new Error('GITHUB_TOKEN is required to create or look up a release.');
  }
  if (!repository) {
    throw new Error('GITHUB_REPOSITORY is required.');
  }

  const version = resolveReleaseVersion();
  const tagName = `v${version}`;
  const hasSigningKey = Boolean((process.env.TAURI_SIGNING_PRIVATE_KEY || '').trim());
  const normalizedApi = apiUrl.replace(/\/+$/, '');

  let release = await findReleaseByTag({ apiUrl: normalizedApi, repository, tagName, token });
  if (release) {
    console.log(
      `Reusing existing release id=${release.id} for tag ${tagName} (draft=${release.draft}).`,
    );
  } else {
    /** @type {Record<string, unknown>} */
    const payload = {
      tag_name: tagName,
      name: `LoneStar v${version}`,
      body: notes,
      draft: true,
      prerelease: false,
    };
    if (sha) {
      payload.target_commitish = sha;
    }

    const response = await githubFetch(`${normalizedApi}/repos/${repository}/releases`, {
      method: 'POST',
      token,
      headers: {
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    release = /** @type {GitHubRelease} */ (await response.json());
    console.log(`Created draft release id=${release.id} for tag ${tagName}.`);
  }

  if (githubOutputPath) {
    appendFileSync(
      githubOutputPath,
      [
        `release_id=${release.id}`,
        `tag_name=${tagName}`,
        `version=${version}`,
        `has_signing_key=${hasSigningKey}`,
        '',
      ].join('\n'),
    );
  }

  return {
    releaseId: release.id,
    tagName,
    version,
    hasSigningKey,
  };
}

/**
 * Generates and uploads `latest.json` once from all signed assets, then publishes the draft release.
 * @param {{
 *   apiUrl: string;
 *   serverUrl: string;
 *   repository: string;
 *   token?: string;
 *   releaseId?: number;
 *   tagName?: string;
 *   version?: string;
 *   notes?: string;
 *   hasSigningKey?: boolean;
 *   expectedPlatforms?: string[];
 *   dryRun?: boolean;
 * }} params
 * @returns {Promise<{ latestJson: LatestJson | null; published: boolean }>}
 */
export async function publishLatestJsonAndRelease({
  apiUrl,
  serverUrl,
  repository,
  token,
  releaseId,
  tagName,
  version,
  notes,
  hasSigningKey = false,
  expectedPlatforms = [],
  dryRun = false,
}) {
  if (!repository) {
    throw new Error('GITHUB_REPOSITORY is required.');
  }
  if (!dryRun && !token) {
    throw new Error('GITHUB_TOKEN is required when not running in --dry-run mode.');
  }

  const normalizedApi = apiUrl.replace(/\/+$/, '');
  /** @type {GitHubRelease | null} */
  let release = null;

  if (releaseId) {
    const response = await githubFetch(
      `${normalizedApi}/repos/${repository}/releases/${releaseId}`,
      {
        token,
        headers: { Accept: 'application/vnd.github+json' },
      },
    );
    release = /** @type {GitHubRelease} */ (await response.json());
  } else if (tagName) {
    release = await findReleaseByTag({ apiUrl: normalizedApi, repository, tagName, token });
  } else {
    throw new Error('Either --release-id / RELEASE_ID or --tag / TAG_NAME must be provided.');
  }

  if (!release) {
    throw new Error(`Release not found for ${releaseId ? `id=${releaseId}` : `tag=${tagName}`}.`);
  }

  const resolvedTag = tagName || release.tag_name;
  const resolvedVersion = (version || resolvedTag.replace(/^v/i, '')).trim();
  const resolvedNotes = (notes || release.body || DEFAULT_RELEASE_NOTES).trim();

  const assets = await listAllReleaseAssets({
    apiUrl: normalizedApi,
    repository,
    releaseId: release.id,
    token,
  });

  /** @type {LatestJson | null} */
  let latestJson = null;
  if (dryRun || hasSigningKey) {
    const assetNameSet = new Set(assets.map((asset) => asset.name));
    const sigAssets = assets.filter(
      (asset) => asset.name.endsWith('.sig') && assetNameSet.has(asset.name.slice(0, -'.sig'.length)),
    );

    /** @type {Record<string, string>} */
    const signatures = {};
    for (const sigAsset of sigAssets) {
      const response = await githubFetch(
        `${normalizedApi}/repos/${repository}/releases/assets/${sigAsset.id}`,
        {
          token,
          headers: { Accept: 'application/octet-stream' },
        },
      );
      signatures[sigAsset.name] = await response.text();
    }

    latestJson = buildLatestJson({
      version: resolvedVersion,
      notes: resolvedNotes,
      serverUrl,
      repository,
      tagName: resolvedTag,
      assets,
      signatures,
      expectedPlatforms,
    });

    const jsonText = JSON.stringify(latestJson, null, 2) + '\n';

    if (dryRun) {
      process.stdout.write(jsonText);
      return { latestJson, published: false };
    }

    const existingLatest = assets.find((asset) => asset.name === 'latest.json');
    if (existingLatest) {
      console.log(`Deleting existing latest.json (asset id=${existingLatest.id})...`);
      await githubFetch(
        `${normalizedApi}/repos/${repository}/releases/assets/${existingLatest.id}`,
        {
          method: 'DELETE',
          token,
          headers: { Accept: 'application/vnd.github+json' },
        },
      );
    }

    const uploadBase = release.upload_url
      ? release.upload_url.replace(/\{[^}]*\}$/, '')
      : `https://uploads.github.com/repos/${repository}/releases/${release.id}/assets`;

    console.log(`Uploading latest.json (${Object.keys(latestJson.platforms).length} platform keys)...`);
    await githubFetch(`${uploadBase}?name=${encodeURIComponent('latest.json')}`, {
      method: 'POST',
      token,
      headers: {
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'Content-Length': String(Buffer.byteLength(jsonText, 'utf8')),
      },
      body: jsonText,
    });
  } else {
    console.log('Updater signing disabled for this release: skipping latest.json upload.');
  }

  let published = !release.draft;
  if (release.draft && !dryRun) {
    console.log(`Publishing release id=${release.id} (${resolvedTag})...`);
    await githubFetch(`${normalizedApi}/repos/${repository}/releases/${release.id}`, {
      method: 'PATCH',
      token,
      headers: {
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ draft: false }),
    });
    published = true;
  }

  return { latestJson, published };
}

/**
 * Parses simple CLI flags (`--flag value` or `--dry-run`).
 * @param {string[]} argv
 */
function parseCliArgs(argv) {
  /** @type {Record<string, string | boolean>} */
  const parsed = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      continue;
    }
    const eqIndex = arg.indexOf('=');
    if (eqIndex !== -1) {
      parsed[arg.slice(2, eqIndex)] = arg.slice(eqIndex + 1);
      continue;
    }
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      parsed[key] = next;
      i++;
    } else {
      parsed[key] = true;
    }
  }
  return parsed;
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const mode = typeof args.mode === 'string' ? args.mode : '';
  const apiUrl = process.env.GITHUB_API_URL || 'https://api.github.com';
  const serverUrl = process.env.GITHUB_SERVER_URL || 'https://github.com';
  const repository =
    (typeof args.repo === 'string' ? args.repo : '') || process.env.GITHUB_REPOSITORY || '';
  const token = process.env.GITHUB_TOKEN || '';

  if (mode === 'create-release') {
    await createOrGetDraftRelease({
      apiUrl,
      repository,
      token,
      notes: typeof args.notes === 'string' ? args.notes : process.env.RELEASE_BODY || DEFAULT_RELEASE_NOTES,
    });
    return;
  }

  if (mode === 'publish-release') {
    const rawReleaseId =
      typeof args['release-id'] === 'string' ? args['release-id'] : process.env.RELEASE_ID || '';
    const parsedReleaseId = rawReleaseId ? Number(rawReleaseId) : undefined;
    const rawTag =
      typeof args.tag === 'string'
        ? args.tag
        : process.env.TAG_NAME ||
          (process.env.GITHUB_REF?.startsWith('refs/tags/') ? process.env.GITHUB_REF_NAME || '' : '');
    const rawExpect = typeof args['expect-platforms'] === 'string' ? args['expect-platforms'] : '';
    const expectedPlatforms = rawExpect
      ? rawExpect
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
      : [];

    await publishLatestJsonAndRelease({
      apiUrl,
      serverUrl,
      repository,
      token,
      releaseId: Number.isFinite(parsedReleaseId) ? parsedReleaseId : undefined,
      tagName: rawTag || undefined,
      version: typeof args.version === 'string' ? args.version : process.env.VERSION || undefined,
      notes: typeof args.notes === 'string' ? args.notes : process.env.RELEASE_BODY || undefined,
      hasSigningKey: process.env.HAS_SIGNING_KEY === 'true',
      expectedPlatforms,
      dryRun: Boolean(args['dry-run']),
    });
    return;
  }

  throw new Error(
    `Unknown or missing --mode "${mode}". Expected "--mode create-release" or "--mode publish-release".`,
  );
}

const isEntrypoint =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isEntrypoint) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack || error.message : String(error));
    process.exit(1);
  });
}
