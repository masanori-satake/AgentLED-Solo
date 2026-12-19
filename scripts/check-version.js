const fs = require('fs');
const path = require('path');
const { execFileSync, execSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');

// Check CLI arguments
const checkBump = process.argv.includes('--check-bump');

// 1. package.json
const pkgPath = path.join(rootDir, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const version = pkg.version;

if (!version) {
  console.error('Error: "version" field is missing in package.json');
  process.exit(1);
}

console.log(`Checking version consistency for v${version}...`);

let errors = [];

// 2. package-lock.json
const lockPath = path.join(rootDir, 'package-lock.json');
if (fs.existsSync(lockPath)) {
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  if (lock.version !== version) {
    errors.push(`package-lock.json root "version" (${lock.version}) does not match package.json version (${version})`);
  }
  if (!lock.packages || !lock.packages['']) {
    errors.push('package-lock.json packages[""] root package record is missing');
  } else if (lock.packages[''].version !== version) {
    errors.push(`package-lock.json packages[""].version (${lock.packages[''].version}) does not match package.json version (${version})`);
  }
} else {
  errors.push('package-lock.json does not exist');
}

// 3. CHANGELOG.md
const changelogPath = path.join(rootDir, 'CHANGELOG.md');
if (fs.existsSync(changelogPath)) {
  const changelog = fs.readFileSync(changelogPath, 'utf8');
  const changelogHeader = `## [${version}]`;
  if (!changelog.includes(changelogHeader)) {
    errors.push(`CHANGELOG.md does not contain entry header "${changelogHeader}"`);
  }
} else {
  errors.push('CHANGELOG.md does not exist');
}

// 4. README.md
const readmePath = path.join(rootDir, 'README.md');
if (fs.existsSync(readmePath)) {
  const readme = fs.readFileSync(readmePath, 'utf8');
  if (!readme.includes(version)) {
    errors.push(`README.md does not mention version "${version}"`);
  }
} else {
  errors.push('README.md does not exist');
}

/**
 * Parse a strict semantic version string into numeric components.
 *
 * @param {string} v Version string to parse.
 * @returns {[number, number, number] | null} Parsed components, or null when invalid.
 */
function parseSemver(v) {
  if (!v) return null;
  const m = v.match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return null;
  return [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)];
}

/**
 * Determine whether the current version is newer than the base version.
 *
 * @param {string} baseVer Version from the base branch.
 * @param {string} curVer Version from the current checkout.
 * @returns {boolean} True when the current version is greater than the base version.
 */
function isVersionBumped(baseVer, curVer) {
  const b = parseSemver(baseVer);
  const c = parseSemver(curVer);
  if (!b || !c) return false;
  if (c[0] > b[0]) return true;
  if (c[0] === b[0] && c[1] > b[1]) return true;
  if (c[0] === b[0] && c[1] === b[1] && c[2] > b[2]) return true;
  return false;
}

/**
 * Determine whether a changed file is included in the packaged extension.
 *
 * @param {string} filepath Repository-relative file path.
 * @returns {boolean} True when the file requires a version bump.
 */
function isVsixRelevant(filepath) {
  const normalized = filepath.replace(/\\/g, '/');
  const ignoredPrefixes = [
    '.vscode/',
    '.vscode-test/',
    '.github/',
    '.jules/',
    'docs/',
    'scripts/',
    // README screenshots: excluded from the package by .vscodeignore
    // (they resolve from the repository), so they need no bump.
    'images/',
  ];
  const ignoredFiles = new Set([
    '.gitignore',
    '.markdownlint.json',
    '.pre-commit-config.yaml',
    '.pre-commit-ci.yaml',
    '.vscode-test.mjs',
    'esbuild.js',
    'tsconfig.json',
    'eslint.config.mjs',
    'vsc-extension-quickstart.md',
    'CHANGELOG.md',
  ]);

  if (ignoredFiles.has(normalized)) return false;
  for (const prefix of ignoredPrefixes) {
    if (normalized.startsWith(prefix)) return false;
  }
  return true;
}

// 5. Version bump check (--check-bump)
if (checkBump) {
  console.log('Checking if version bump is required...');
  try {
    const versionBaseRef = process.env.VERSION_BASE_REF;
    const baseRefIsZero = /^0{40}$/.test(versionBaseRef || '');
    if (baseRefIsZero) {
      // Initial push: there is no comparison commit yet, so the bump
      // check cannot run against it. Fall back to the branch refs; the
      // version is new by definition and later pushes are checked in CI.
      console.warn('Warning: VERSION_BASE_REF is an all-zero SHA (initial push); falling back to branch refs for the version bump check.');
    }

    let baseRef = null;
    let baseRefName = '';

    const candidates = versionBaseRef && !baseRefIsZero
      ? [versionBaseRef]
      : ['origin/main', 'main', 'origin/master', 'master'];

    for (const cand of candidates) {
      try {
        baseRef = execFileSync('git', ['rev-parse', '--verify', '--end-of-options', `${cand}^{commit}`], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
        baseRefName = cand;
        break;
      } catch (e) {
        // continue
      }
    }

    if (!baseRef) {
      // Shallow or single-branch clones (e.g. pre-commit.ci) carry no
      // base ref to compare against. Warn and skip: the authoritative
      // bump check runs in GitHub Actions with VERSION_BASE_REF set.
      console.warn('Warning: could not determine base git ref (origin/main, main, etc.); skipping the version bump check.');
    } else {
      let basePkgContent = null;
      try {
        basePkgContent = execSync(`git show ${baseRef}:package.json`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] });
      } catch (e) {
        // package.json might not exist in baseRef or git error
      }

      if (basePkgContent) {
        const basePkg = JSON.parse(basePkgContent);
        const baseVersion = basePkg.version;

        // Get diff files compared to merge-base of HEAD and baseRef
        const mergeBase = execSync(`git merge-base HEAD ${baseRef}`, { encoding: 'utf8' }).trim();
        const diffOutput = execSync(`git diff --name-only ${mergeBase}`, { encoding: 'utf8' }).trim();
        const untrackedOutput = execSync('git ls-files -o --exclude-standard', { encoding: 'utf8' }).trim();

        const diffFiles = diffOutput ? diffOutput.split('\n') : [];
        const untrackedFiles = untrackedOutput ? untrackedOutput.split('\n') : [];
        const allChangedFiles = Array.from(new Set([...diffFiles, ...untrackedFiles].filter(Boolean)));

        const vsixChangedFiles = allChangedFiles.filter(isVsixRelevant);

        if (vsixChangedFiles.length > 0) {
          if (!isVersionBumped(baseVersion, version)) {
            errors.push(
              `VSIX-relevant files have been modified compared to ${baseRefName} (base: v${baseVersion}, current: v${version}), but package.json version was not bumped.\n` +
              `    Modified VSIX files:\n` +
              vsixChangedFiles.map(f => `      - ${f}`).join('\n') + '\n' +
              `    Please update package.json version to increment version.`
            );
          }
        }
      }
    }
  } catch (err) {
    errors.push(`Failed to execute git diff check (${err.message}). Cannot verify whether a version bump is required.`);
  }
}

if (errors.length > 0) {
  console.error('\nVersion check FAILED:');
  errors.forEach(err => console.error(`  - ${err}`));
  process.exit(1);
}

console.log('Version check PASSED successfully!');
