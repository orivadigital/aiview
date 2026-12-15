import type { Phrase } from '@aiview/protocol';

const LANGUAGES: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  py: 'python',
  rs: 'rust',
  go: 'go',
  rb: 'ruby',
  php: 'php',
  java: 'java',
  kt: 'kotlin',
  swift: 'swift',
  cs: 'csharp',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  css: 'css',
  scss: 'css',
  html: 'html',
  vue: 'vue',
  svelte: 'svelte',
  json: 'json',
  yml: 'yaml',
  yaml: 'yaml',
  toml: 'toml',
  md: 'markdown',
  mdx: 'markdown',
  sql: 'sql',
  prisma: 'prisma',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
};

/** Names shown to people, for the fallback "a TypeScript file". */
const LANGUAGE_NAMES: Record<string, string> = {
  typescript: 'TypeScript',
  javascript: 'JavaScript',
  python: 'Python',
  rust: 'Rust',
  go: 'Go',
  ruby: 'Ruby',
  php: 'PHP',
  java: 'Java',
  kotlin: 'Kotlin',
  swift: 'Swift',
  csharp: 'C#',
  c: 'C',
  cpp: 'C++',
  vue: 'Vue',
  svelte: 'Svelte',
};

export function languageOf(file: string): string {
  const name = file.slice(Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\')) + 1);
  if (/^dockerfile/i.test(name)) return 'docker';
  const dot = name.lastIndexOf('.');
  if (dot === -1) return 'text';
  return LANGUAGES[name.slice(dot + 1).toLowerCase()] ?? 'text';
}

/** `app/(shop)/api/checkout/route.ts` → `/api/checkout` */
function routeFrom(dirs: string[], root: string): string | undefined {
  const start = dirs.lastIndexOf(root);
  if (start === -1) return undefined;
  const parts = dirs
    .slice(start + 1)
    .filter((part) => !(part.startsWith('(') && part.endsWith(')')) && !part.startsWith('@'));
  return `/${parts.join('/')}`;
}

const METHODS = /export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE)\b/g;

/**
 * Says what a file is for, judged from where it lives and what it is called.
 * These are conventions, not guesses about the code: a `route.ts` under `app/`
 * is an address the app answers at no matter what is inside it.
 */
export function roleOf(file: string, content = ''): Phrase {
  const path = file.replace(/\\/g, '/');
  const parts = path.split('/');
  const name = parts.at(-1) ?? path;
  const dirs = parts.slice(0, -1);
  const lower = name.toLowerCase();
  const stem = name.replace(/\.[^.]+$/, '');
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : '';
  const language = languageOf(path);
  const inDir = (...names: string[]) => dirs.some((dir) => names.includes(dir.toLowerCase()));

  if (/^\.env(\.|$)/.test(lower)) return { key: 'role.env' };
  if (
    /\.(test|spec)\.[a-z]+$/.test(lower) ||
    /^test_.*\.py$/.test(lower) ||
    /_test\.(go|py|rs)$/.test(lower) ||
    inDir('__tests__', 'tests', 'test', 'e2e')
  )
    return { key: 'role.test' };

  if (/^route\.(ts|js|mjs)$/.test(lower) || lower === '+server.ts' || lower === '+server.js') {
    const route = routeFrom(dirs, 'app') ?? routeFrom(dirs, 'routes');
    const methods = [...new Set([...content.matchAll(METHODS)].map((match) => match[1]!))];
    if (route && methods.length > 0)
      return { key: 'role.api_route.methods', params: { route, methods: methods.join(', ') } };
    return route ? { key: 'role.api_route', params: { route } } : { key: 'role.api' };
  }
  if (dirs.includes('pages') && dirs.includes('api')) {
    const base = routeFrom(dirs, 'pages') ?? '/api';
    return {
      key: 'role.api_route',
      params: { route: stem === 'index' ? base : `${base}/${stem}` },
    };
  }
  if (/^(page|\+page)\.(tsx|jsx|js|ts|svelte|vue|mdx)$/.test(lower)) {
    const route = routeFrom(dirs, 'app') ?? routeFrom(dirs, 'routes');
    return route ? { key: 'role.page', params: { route } } : { key: 'role.page.plain' };
  }
  if (/^(layout|\+layout)\.[a-z]+$/.test(lower)) return { key: 'role.layout' };
  if (/^loading\.(tsx|jsx)$/.test(lower)) return { key: 'role.loading' };
  if (/^(error|not-found|global-error)\.(tsx|jsx)$/.test(lower)) return { key: 'role.error_page' };
  if (/^middleware\.(ts|js)$/.test(lower)) return { key: 'role.middleware' };
  if (dirs.includes('pages') && /^(tsx|jsx|vue|svelte)$/.test(ext)) {
    const base = routeFrom(dirs, 'pages') ?? '';
    const route = stem === 'index' ? base || '/' : `${base === '/' ? '' : base}/${stem}`;
    return { key: 'role.page', params: { route } };
  }

  if (ext === 'prisma' || /^schema\.(sql|ts|py|rb)$/.test(lower)) return { key: 'role.schema' };
  if (inDir('migrations', 'migrate')) return { key: 'role.migration' };
  if (ext === 'sql') return { key: 'role.sql' };

  if (/^readme(\.|$)/.test(lower)) return { key: 'role.readme' };
  if (
    /^(package\.json|cargo\.toml|pyproject\.toml|go\.mod|requirements.*\.txt|gemfile|composer\.json|pom\.xml)$/.test(
      lower,
    )
  )
    return { key: 'role.manifest' };
  if (/(^|[-.])lock(\.|$)|\.lock$|^pnpm-lock\.yaml$/.test(lower)) return { key: 'role.lockfile' };
  if (path.includes('.github/workflows/')) return { key: 'role.workflow' };
  if (/^dockerfile|^docker-compose|^compose\.ya?ml$/.test(lower)) return { key: 'role.docker' };
  if (
    /\.config\.[a-z]+$/.test(lower) ||
    /^(tsconfig.*\.json|\.eslintrc.*|\.prettierrc.*|biome\.jsonc?|\.gitignore|\.editorconfig|turbo\.json|vercel\.json|netlify\.toml|makefile)$/.test(
      lower,
    )
  )
    return { key: 'role.config' };

  if (/^(css|scss|sass|less)$/.test(ext)) return { key: 'role.styles' };
  if (/\.d\.ts$/.test(lower) || /^types?\.(ts|py)$/.test(lower) || inDir('types'))
    return { key: 'role.types' };
  if (/^use[A-Z]/.test(stem) && /^(ts|tsx|js|jsx)$/.test(ext))
    return { key: 'role.hook', params: { name: stem } };
  if (/^(tsx|jsx|vue|svelte)$/.test(ext) || inDir('components', 'ui'))
    return { key: 'role.component', params: { name: stem } };
  if (inDir('store', 'stores', 'state') || /store\.(ts|js)$/.test(lower))
    return { key: 'role.store' };
  if (inDir('models', 'entities')) return { key: 'role.model' };
  if (inDir('scripts', 'bin') || language === 'shell') return { key: 'role.script' };
  if (inDir('lib', 'utils', 'util', 'helpers', 'shared')) return { key: 'role.helper' };
  if (/^(main|index|server|app)\.(ts|js|py|rs|go|rb)$/.test(lower)) return { key: 'role.entry' };
  if (ext === 'html') return { key: 'role.html' };
  if (/^(md|mdx|txt|rst)$/.test(ext)) return { key: 'role.docs' };
  if (/^(json|ya?ml|toml|csv|xml)$/.test(ext)) return { key: 'role.data' };
  if (/^(png|jpe?g|gif|svg|webp|ico|avif)$/.test(ext)) return { key: 'role.image' };

  const languageName = LANGUAGE_NAMES[language];
  return languageName
    ? { key: 'role.code', params: { language: languageName } }
    : { key: 'role.file' };
}

const DEFINITIONS: RegExp[] = [
  /^\s*export\s+(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/,
  /^\s*export\s+(?:const|let|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/,
  /^\s*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/,
  /^\s*class\s+([A-Za-z_]\w*)/,
  /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/,
  /^\s*(?:pub(?:\([a-z]+\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/,
  /^\s*(?:pub\s+)?(?:struct|enum|trait)\s+([A-Za-z_]\w*)/,
  /^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/,
  /^\s*model\s+([A-Za-z_]\w*)\s*\{/,
  /^\s*create\s+table\s+(?:if\s+not\s+exists\s+)?["`]?([A-Za-z_]\w*)/i,
];

/** The named things a file defines, in the order they appear. */
export function outlineOf(content: string, max = 6): string[] {
  const names: string[] = [];
  for (const line of content.split('\n')) {
    for (const pattern of DEFINITIONS) {
      const name = pattern.exec(line)?.[1];
      if (name) {
        if (!names.includes(name)) names.push(name);
        break;
      }
    }
    if (names.length >= max) break;
  }
  return names;
}
