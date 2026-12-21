#!/usr/bin/env node
// Library tooling. No dependencies.
//   node scripts/library.mjs index   rewrite index.json from templates/
//   node scripts/library.mjs check   fail on credentials, bad files or a stale index
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const templatesDir = join(root, 'templates');
const indexPath = join(root, 'index.json');

function walk(dir) {
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return walk(path);
      return name.endsWith('.json') ? [path] : [];
    });
}

// Headers that carry a login or a session. Allowed only when the whole value
// is a placeholder, e.g. `authorization: Bearer {{global.myToken}}`.
const SECRET_HEADERS =
  /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token|x-access-token|x-csrf-token|x-xsrf-token|api-key|apikey|token|baggage|sentry-trace)$/i;
// Providers the app knows; `html` and `json` are the plain request ones.
const PROVIDERS = ['html', 'json', 'telegram'];
const PLACEHOLDER_ONLY = /^(bearer\s+|basic\s+)?\{\{[^{}]+\}\}$/i;

/** Every reason a template must not be published. */
export function findProblems(template) {
  const problems = [];
  const text = JSON.stringify(template);

  for (const key of ['id', 'name', 'curlTemplate', 'resourceType', 'updatedAt']) {
    if (template[key] === undefined || template[key] === '') problems.push(`missing "${key}"`);
  }
  // Templates for a service the app signs in to (Telegram). They name the
  // provider and its settings; the login itself is entered in the app and
  // must never be in the file.
  if (template.providerId && !PROVIDERS.includes(template.providerId)) {
    problems.push(`unknown provider "${template.providerId}"`);
  }
  if (template.isPluginOwned && !template.providerId) problems.push('provider template without "providerId"');
  if (/api_?hash|api_?id|session/i.test(JSON.stringify(template.providerConfig ?? {}))) {
    problems.push('providerConfig carries a login field');
  }

  const curls = [template.curlTemplate, template.preRequest?.curl];
  for (const fetch of template.selectors?.detailFetches ?? []) curls.push(fetch.curlTemplate);
  for (const curl of curls) {
    if (typeof curl !== 'string') continue;
    for (const m of curl.matchAll(/(?:-H|--header)\s+(['"])([^:'"]+):\s*([\s\S]*?)\1/g)) {
      const [, , name, value] = m;
      if (SECRET_HEADERS.test(name.trim()) && !PLACEHOLDER_ONLY.test(value.trim())) {
        problems.push(`header "${name.trim()}" carries a value; remove it or use a {{global.…}} placeholder`);
      }
    }
    if (/(^|\s)(-b|--cookie|-u|--user)\s/.test(curl)) problems.push('curl passes a cookie or a user:password');
  }

  // A JSON Web Token anywhere: three base64url parts, the first two decoding to JSON.
  if (/eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/.test(text)) {
    problems.push('contains a JSON Web Token');
  }
  // key=value pairs whose name says "secret" and whose value is a literal.
  for (const m of text.matchAll(
    /(access_token|api_key|apikey|auth_token|client_secret|password|secret|session_id|sessionid)["']?\s*[=:]\s*["']?([A-Za-z0-9_\-.]{12,})/gi,
  )) {
    problems.push(`"${m[1]}" has a literal value`);
  }
  return [...new Set(problems)];
}

function loadTemplates() {
  return walk(templatesDir).map((path) => {
    const file = relative(root, path).split('\\').join('/');
    let template;
    try {
      template = JSON.parse(readFileSync(path, 'utf8'));
    } catch (e) {
      return { file, template: null, problems: [`not valid JSON: ${e.message}`] };
    }
    return { file, template, problems: findProblems(template) };
  });
}

function buildIndex(entries) {
  const templates = entries
    .filter((e) => e.template)
    .map(({ file, template }) => ({
      id: template.id,
      name: template.name,
      description: template.description ?? '',
      domain: template.domain ?? '',
      file,
      updatedAt: template.updatedAt,
    }))
    .sort((a, b) => a.domain.localeCompare(b.domain) || a.name.localeCompare(b.name));
  return { version: 1, templates };
}

const command = process.argv[2];
const entries = loadTemplates();

if (command === 'index') {
  writeFileSync(indexPath, JSON.stringify(buildIndex(entries), null, 2) + '\n');
  console.log(`index.json: ${entries.length} templates`);
} else if (command === 'check') {
  let failed = false;
  for (const { file, problems } of entries) {
    for (const problem of problems) {
      failed = true;
      console.error(`${file}: ${problem}`);
    }
  }
  const ids = new Map();
  for (const { file, template } of entries) {
    if (!template?.id) continue;
    if (ids.has(template.id)) {
      failed = true;
      console.error(`${file}: same id as ${ids.get(template.id)}`);
    }
    ids.set(template.id, file);
  }
  const expected = JSON.stringify(buildIndex(entries), null, 2) + '\n';
  let actual = '';
  try {
    actual = readFileSync(indexPath, 'utf8');
  } catch {}
  if (actual !== expected) {
    failed = true;
    console.error('index.json is out of date: run "node scripts/library.mjs index"');
  }
  if (failed) process.exit(1);
  console.log(`${entries.length} templates checked, no problems`);
} else if (command) {
  console.error('usage: node scripts/library.mjs index|check');
  process.exit(2);
}
