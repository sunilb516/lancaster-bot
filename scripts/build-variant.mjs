// Builds a locked variant .exe from a variant file (made on the app's Variants screen).
//   npm run build:variant -- path\to\my-variant.variant.json
// Output: release/variants/<slug>/<slug>-<version>-portable.exe
// The variant file goes into the exe's resources folder (resources/variant.json); the desktop shell
// finds it there and starts the app locked to those sites, flows and browsers.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import builder from 'electron-builder';

// When run by Electron's binary (the desktop app's Build button), don't treat .asar files as folders:
// electron-builder has to copy Electron's default_app.asar as a plain file.
if (process.versions.electron) process.noAsar = true;

const fail = (msg) => {
  console.error(`Error: ${msg}`);
  process.exit(1);
};

const arg = process.argv[2];
if (!arg) fail('Usage: npm run build:variant -- <variant file .json>');
const file = path.resolve(arg); // relative to where the command was started
process.chdir(path.join(path.dirname(fileURLToPath(import.meta.url)), '..')); // project folder

let profile;
try {
  profile = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (e) {
  fail(`Cannot read ${file}: ${e.message}`);
}
if (profile?.format !== 'autoreg-variant') fail(`${file} is not a Lancaster Helper variant file`);
if (!profile.flows?.length) fail('The variant has no flows');
const slug = String(profile.slug || '').replace(/[^a-z0-9-]/gi, '').toLowerCase() || 'variant';
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));

console.log(`Building variant "${profile.name}" (${profile.flows.length} flow(s), browsers: ${profile.browsers.join(', ')})`);

// 1. bundle the server, same as the main app
execFileSync(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit' });

// 2. stage the variant file (kept out of dist/, so the main app's own build never picks it up)
const stage = path.join('variants', '.stage', slug);
fs.mkdirSync(stage, { recursive: true });
fs.copyFileSync(file, path.join(stage, 'variant.json'));

// 3. package it as its own portable exe
const out = path.join('release', 'variants', slug);
fs.rmSync(out, { recursive: true, force: true });
const artifact = `${slug}-${pkg.version}-portable.exe`;
await builder.build({
  targets: builder.Platform.WINDOWS.createTarget('portable'),
  config: {
    ...pkg.build,
    appId: `${pkg.build.appId}.variant.${slug}`,
    productName: profile.name,
    extraMetadata: { productName: profile.name },
    extraResources: [{ from: path.join(stage, 'variant.json'), to: 'variant.json' }],
    directories: { ...pkg.build.directories, output: out },
    portable: { ...pkg.build.portable, artifactName: artifact },
  },
});

const exe = path.resolve(out, artifact);
if (!fs.existsSync(exe)) fail(`electron-builder finished but ${exe} is missing`);
console.log(`Done: ${exe}`);
console.log(`VARIANT_EXE=${exe}`); // read by the app's Variants screen
