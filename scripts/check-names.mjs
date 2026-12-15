// Windows and macOS treat `Markdown.tsx` and `markdown.ts` as the same file.
// Two tracked files whose paths differ only by case, or by extension within
// one folder of source, break the build there while passing on Linux.
import { execFileSync } from 'node:child_process';

const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);
const seen = new Map();
const clashes = [];
for (const file of files) {
  // Imports leave the extension out, so source files are compared without it.
  const source = /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(file);
  const key = (source ? file.replace(/\.[^.]+$/, '') : file).toLowerCase();
  const other = seen.get(key);
  if (other) clashes.push(`${other}  <->  ${file}`);
  else seen.set(key, file);
}
if (clashes.length > 0) {
  console.error(`Files that collide on a disk that ignores case:\n  ${clashes.join('\n  ')}`);
  process.exit(1);
}
console.log(`File names OK: ${files.length} files checked.`);
