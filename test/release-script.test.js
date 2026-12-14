import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const release = require('../scripts/release.cjs');

const CHANGELOG = `# Changelog
All notable changes to this project will be documented in this file.

## [Unreleased]
### Added
- A new thing.


## [2.4.0] - 2026-12-15
### Fixed
- An old fix.


## [2.3.0] - 2026-12-08
- Older.
`;

test('the next version follows the bump type, or an exact higher version', () => {
  assert.equal(release.nextVersion('2.4.0', 'patch'), '2.4.1');
  assert.equal(release.nextVersion('2.4.3', 'minor'), '2.5.0');
  assert.equal(release.nextVersion('2.4.3', 'major'), '3.0.0');
  assert.equal(release.nextVersion('2.4.0', '2.10.0'), '2.10.0');
  assert.throws(() => release.nextVersion('2.4.0', '2.4.0'), /must be higher/);
  assert.throws(() => release.nextVersion('2.4.0', '2.3.9'), /must be higher/);
  assert.throws(() => release.nextVersion('2.4.0', 'v2.5.0'), /Unknown version/);
  assert.throws(() => release.nextVersion('2.4.0', ''), /Unknown version/);
});

test('releasing moves the Unreleased entries under the new version, with an empty Unreleased above', () => {
  const result = release.releaseChangelog(CHANGELOG, '2.5.0', '2026-12-20');
  assert.equal(result, `# Changelog
All notable changes to this project will be documented in this file.

## [Unreleased]


## [2.5.0] - 2026-12-20
### Added
- A new thing.


## [2.4.0] - 2026-12-15
### Fixed
- An old fix.


## [2.3.0] - 2026-12-08
- Older.
`);
});

test('a release without changelog entries is refused', () => {
  const empty = CHANGELOG.replace('### Added\n- A new thing.\n', '');
  assert.throws(() => release.releaseChangelog(empty, '2.5.0', '2026-12-20'), /Unreleased.*empty/);
  assert.throws(() => release.releaseChangelog(CHANGELOG, '2.4.0', '2026-12-20'), /already has a section/);
  assert.throws(() => release.releaseChangelog('# Changelog\n', '2.5.0', '2026-12-20'), /no "## \[Unreleased\]"/);
});

test('the release notes are the body of the version section', () => {
  assert.equal(release.releaseNotes(CHANGELOG, '2.4.0'), '### Fixed\n- An old fix.');
  assert.equal(release.releaseNotes(CHANGELOG, '2.3.0'), '- Older.', 'the last section ends at the end of the file');
  assert.throws(() => release.releaseNotes(CHANGELOG, '9.9.9'), /no section/);
});

test('prepare bumps package.json and the changelog, and changes nothing when it fails', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'release-test-'));
  const packageText = '{\n  "name": "x",\n  "version": "2.4.0",\n  "engines": {\n    "node": "^22"\n  }\n}\n';
  fs.writeFileSync(path.join(root, 'package.json'), packageText);
  fs.writeFileSync(path.join(root, 'CHANGELOG.md'), CHANGELOG.replace('### Added\n- A new thing.\n', ''));

  assert.throws(() => release.prepare('minor', { root, date: '2026-12-20' }), /empty/);
  assert.equal(fs.readFileSync(path.join(root, 'package.json'), 'utf8'), packageText, 'package.json untouched');

  fs.writeFileSync(path.join(root, 'CHANGELOG.md'), CHANGELOG);
  assert.equal(release.prepare('minor', { root, date: '2026-12-20' }), '2.5.0');
  assert.equal(fs.readFileSync(path.join(root, 'package.json'), 'utf8'), packageText.replace('"2.4.0"', '"2.5.0"'), 'only the version line changed');
  assert.match(fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'), /## \[Unreleased\]\n\n\n## \[2\.5\.0\] - 2026-12-20\n### Added/);
  fs.rmSync(root, { recursive: true });
});

test('the plugin reports the version from package.json', () => {
  const index = fs.readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(index, /const PLUGIN_VERSION = JSON\.parse\(fs\.readFileSync\(new URL\('\.\/package\.json', import\.meta\.url\), 'utf8'\)\)\.version;/);
});
