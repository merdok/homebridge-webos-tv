#!/usr/bin/env node
// Release helper for the Release workflow (.github/workflows/release.yml).
//
//   node scripts/release.cjs prepare <patch|minor|major|x.y.z>
//     Bumps the version in package.json and turns the CHANGELOG "Unreleased" section
//     into the new version's section, with a fresh empty "Unreleased" above it.
//     Prints the new version. Fails if the Unreleased section is empty.
//
//   node scripts/release.cjs notes <x.y.z>
//     Prints the CHANGELOG section of that version (the GitHub release notes).

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const UNRELEASED_HEADING = '## [Unreleased]';

function nextVersion(current, bump) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(current);
  if (!match) throw new Error(`The current version ${current} is not a plain x.y.z version.`);
  const [major, minor, patch] = match.slice(1).map(Number);
  if (bump === 'major') return `${major + 1}.0.0`;
  if (bump === 'minor') return `${major}.${minor + 1}.0`;
  if (bump === 'patch') return `${major}.${minor}.${patch + 1}`;
  if (!/^\d+\.\d+\.\d+$/.test(bump)) {
    throw new Error(`Unknown version "${bump}". Use patch, minor, major or an exact version like 2.5.0.`);
  }
  if (compareVersions(bump, current) <= 0) {
    throw new Error(`The version ${bump} must be higher than the current version ${current}.`);
  }
  return bump;
}

function compareVersions(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

// Returns the changelog with the Unreleased entries moved under "## [version] - date".
function releaseChangelog(changelog, version, date) {
  const start = changelog.indexOf(UNRELEASED_HEADING);
  if (start === -1) throw new Error(`CHANGELOG.md has no "${UNRELEASED_HEADING}" section.`);
  if (changelog.includes(`## [${version}]`)) throw new Error(`CHANGELOG.md already has a section for ${version}.`);
  const bodyStart = start + UNRELEASED_HEADING.length;
  const next = changelog.indexOf('\n## [', bodyStart);
  const bodyEnd = next === -1 ? changelog.length : next;
  const body = changelog.slice(bodyStart, bodyEnd).trim();
  if (!body) {
    throw new Error('The "Unreleased" section of CHANGELOG.md is empty. Add the changes of this release first.');
  }
  return `${changelog.slice(0, start)}${UNRELEASED_HEADING}\n\n\n## [${version}] - ${date}\n${body}\n\n\n${changelog.slice(bodyEnd).replace(/^\n+/, '')}`;
}

// The body of one version's section, without its heading.
function releaseNotes(changelog, version) {
  const heading = `## [${version}]`;
  const start = changelog.indexOf(heading);
  if (start === -1) throw new Error(`CHANGELOG.md has no section for ${version}.`);
  const bodyStart = changelog.indexOf('\n', start) + 1;
  const next = changelog.indexOf('\n## [', bodyStart);
  const notes = changelog.slice(bodyStart, next === -1 ? changelog.length : next).trim();
  if (!notes) throw new Error(`The CHANGELOG.md section for ${version} is empty.`);
  return notes;
}

function prepare(bump, { root = ROOT, date = new Date().toISOString().slice(0, 10) } = {}) {
  const packagePath = path.join(root, 'package.json');
  const changelogPath = path.join(root, 'CHANGELOG.md');
  const packageText = fs.readFileSync(packagePath, 'utf8');
  const pkg = JSON.parse(packageText);
  const version = nextVersion(pkg.version, bump);
  // check everything before writing anything
  const changelog = releaseChangelog(fs.readFileSync(changelogPath, 'utf8'), version, date);
  // replace only the version line, so the rest of package.json keeps its formatting
  const newPackageText = packageText.replace(/("version"\s*:\s*")[^"]*(")/, `$1${version}$2`);
  if (JSON.parse(newPackageText).version !== version) throw new Error('Could not update the version in package.json.');
  fs.writeFileSync(packagePath, newPackageText);
  fs.writeFileSync(changelogPath, changelog);
  return version;
}

if (require.main === module) {
  const [command, arg] = process.argv.slice(2);
  try {
    if (command === 'prepare') {
      process.stdout.write(`${prepare(arg)}\n`);
    } else if (command === 'notes') {
      process.stdout.write(`${releaseNotes(fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8'), arg)}\n`);
    } else {
      throw new Error('Usage: release.cjs prepare <patch|minor|major|x.y.z> | notes <x.y.z>');
    }
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    process.exit(1);
  }
}

module.exports = { nextVersion, releaseChangelog, releaseNotes, prepare };
