// Fails when a dependency that ships with AIView has a license outside the allowlist.
// AIView is MIT end to end; a copyleft or source-available dependency would quietly change that.
import { execFileSync } from 'node:child_process';

const ALLOWED =
  /^(MIT|MIT-0|ISC|Apache-2\.0|BSD-2-Clause|BSD-3-Clause|0BSD|BlueOak-1\.0\.0|CC0-1\.0|Unlicense|OFL-1\.1|Python-2\.0|MPL-2\.0)$/;

const out = execFileSync('pnpm', ['licenses', 'list', '--prod', '--json'], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});
const byLicense = JSON.parse(out);
const bad = [];
for (const [license, packages] of Object.entries(byLicense)) {
  // "(MIT OR Apache-2.0)" is fine when any option is allowed.
  const options = license.replace(/[()]/g, '').split(/\s+OR\s+/i);
  if (options.some((option) => ALLOWED.test(option.trim()))) continue;
  for (const pkg of packages) bad.push(`${pkg.name} (${license})`);
}

if (bad.length > 0) {
  console.error(`Dependencies with a license that is not on the allowlist:\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log(
  `Licenses OK: ${Object.values(byLicense).flat().length} production dependencies checked.`,
);
