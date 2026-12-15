#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..');

const EXCLUDED_DIR_PREFIXES = [
  '.agents/',
  '.codebase-memory/',
  '.git/',
  '.github/',
  '.scratch/',
  'coverage/',
  'dist/',
  'dist-server/',
  'node_modules/',
];

const ROOT_DOC_FILES = new Set([
  'AGENTS.md',
  'CLAUDE.md',
  'CODING_STANDARDS.md',
  'CONTEXT.md',
  'README.md',
  'README.zh-CN.md',
]);

const AI_STYLE_RULES = [
  {
    pattern: /\u2014/,
    message: 'Em-dash (U+2014) is disallowed in docs; use colon, parentheses, or comma',
  },
  {
    pattern: /不仅是.{1,30}更是/,
    message: 'Avoid AI cliché pattern "不仅是…更是…"',
  },
  {
    pattern: /不仅仅是.{1,30}更是/,
    message: 'Avoid AI cliché pattern "不仅仅是…更是…"',
  },
  {
    pattern: /全链路赋能|多维度剖析|一站式解决方案|深度剖析|闭环生态/,
    message: 'Avoid abstract filler buzzwords; cite concrete modules or metrics',
  },
  {
    pattern: /赋能|抓手/,
    message: 'Avoid corporate buzzwords "赋能/抓手"; describe concrete actions',
  },
  {
    pattern: /值得注意的是|综上所述|总而言之/,
    message: 'Avoid AI transition clichés',
  },
  {
    pattern: /让我们一起|在本指南中我们将/,
    message: 'Avoid AI conversational opening phrases',
  },
  {
    pattern: /希望这份文档对你有帮助|如有任何问题欢迎|祝您使用愉快/,
    message: 'Avoid generic sign-off phrases',
  },
  {
    pattern: /\bdelve into\b/i,
    message: 'Avoid AI cliché "delve into"',
  },
  {
    pattern: /\bgame[- ]changer\b/i,
    message: 'Avoid AI cliché "game-changer"',
  },
  {
    pattern: /\bin today's fast[- ]paced\b/i,
    message: 'Avoid AI cliché "in today\'s fast-paced"',
  },
  {
    pattern: /\bit is worth noting that\b/i,
    message: 'Avoid AI cliché "it is worth noting that"',
  },
  {
    pattern: /\bleverage synergies\b/i,
    message: 'Avoid AI cliché "leverage synergies"',
  },
  {
    pattern: /\bunlock the full potential\b/i,
    message: 'Avoid AI cliché "unlock the full potential"',
  },
  {
    pattern: /\bhope this helps\b/i,
    message: 'Avoid generic sign-off phrase "hope this helps"',
  },
  {
    pattern: /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u,
    message: 'Decorative Emoji is disallowed in project documentation',
  },
];

const DEAD_SYMBOL_PATTERNS = [
  { pattern: /\bHomePageA\b/, symbol: 'HomePageA' },
  { pattern: /\bembedOneCellImage\b/, symbol: 'embedOneCellImage' },
  { pattern: /\bSKU_JOURNEY_NAVIGATION\b/, symbol: 'SKU_JOURNEY_NAVIGATION' },
];

const MARKDOWN_LINK_PATTERN = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

export function normalizeRelPath(relPath) {
  return String(relPath || '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '');
}

export function isProjectDocPath(relPath) {
  const norm = normalizeRelPath(relPath);
  if (!norm || !norm.endsWith('.md')) return false;
  if (EXCLUDED_DIR_PREFIXES.some((prefix) => norm.startsWith(prefix))) {
    return false;
  }
  if (ROOT_DOC_FILES.has(norm)) return true;
  if (norm.startsWith('docs/')) return true;
  if (norm.startsWith('client/') && norm.endsWith('/README.md')) return true;
  if (norm.startsWith('server/') && norm.endsWith('/README.md')) return true;
  if (norm.startsWith('scripts/') && norm.endsWith('/README.md')) return true;
  return false;
}

export function walkProjectDocs(root) {
  const results = [];
  function walk(absDir, relPrefix) {
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
        return;
      }
      throw error;
    }
    for (const entry of entries) {
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (EXCLUDED_DIR_PREFIXES.some((prefix) => `${rel}/`.startsWith(prefix))) {
        continue;
      }
      const abs = path.join(absDir, entry.name);
      if (entry.isDirectory()) {
        walk(abs, rel);
      } else if (entry.isFile() && isProjectDocPath(rel)) {
        results.push(rel);
      }
    }
  }
  walk(root, '');
  results.sort();
  return results;
}

function shouldSkipLinkTarget(rawTarget) {
  if (!rawTarget) return true;
  if (/^(?:https?:|mailto:|#|file:|data:|javascript:)/i.test(rawTarget)) {
    return true;
  }
  if (rawTarget.includes('{') || rawTarget.includes('}') || rawTarget.includes('<')) {
    return true;
  }
  return false;
}

function resolveDocLinkPath(root, normRelPath, cleanTarget) {
  if (cleanTarget.startsWith('/')) {
    const looksLikeRepoFile =
      /\.(?:md|ts|tsx|js|cjs|mjs|sql|json|css)$/i.test(cleanTarget) ||
      cleanTarget.startsWith('/docs/') ||
      cleanTarget.startsWith('/client/') ||
      cleanTarget.startsWith('/server/') ||
      cleanTarget.startsWith('/shared/') ||
      cleanTarget.startsWith('/scripts/') ||
      cleanTarget.startsWith('/test/');
    if (!looksLikeRepoFile) return null;
    return path.resolve(root, cleanTarget.slice(1));
  }
  return path.resolve(root, path.dirname(normRelPath), cleanTarget);
}

export function scanDocContent(relPath, content, options = {}) {
  const root = path.resolve(options.root || DEFAULT_ROOT);
  const normRel = normalizeRelPath(relPath);
  const addedLinesSet = Array.isArray(options.addedLines)
    ? new Set(options.addedLines)
    : null;
  const lines = String(content || '').split(/\r?\n/);

  const aiViolations = [];
  const refViolations = [];
  let fenceMarker = null;

  for (let idx = 0; idx < lines.length; idx += 1) {
    const lineNumber = idx + 1;
    const rawLine = lines[idx];
    const fenceMatch = rawLine.match(/^\s*(```+|~~~+)/);
    if (fenceMatch) {
      const markerChar = fenceMatch[1][0];
      if (!fenceMarker) {
        fenceMarker = markerChar;
      } else if (fenceMarker === markerChar) {
        fenceMarker = null;
      }
      continue;
    }
    if (fenceMarker) continue;

    const lineIncluded = !addedLinesSet || addedLinesSet.has(lineNumber);
    const proseWithoutInlineCode = rawLine.replace(/`[^`]*`/g, ' ');

    if (lineIncluded) {
      for (const rule of AI_STYLE_RULES) {
        if (rule.pattern.test(proseWithoutInlineCode)) {
          aiViolations.push({
            rule: 'docs/no-ai-style',
            file: normRel,
            line: lineNumber,
            message: rule.message,
            text: rawLine.trim(),
          });
          break;
        }
      }

      for (const sym of DEAD_SYMBOL_PATTERNS) {
        if (sym.pattern.test(rawLine)) {
          refViolations.push({
            rule: 'docs/no-broken-links-or-dead-refs',
            file: normRel,
            line: lineNumber,
            message: `Dead historical symbol reference: ${sym.symbol}`,
            text: rawLine.trim(),
          });
        }
      }
    }

    MARKDOWN_LINK_PATTERN.lastIndex = 0;
    let match;
    while ((match = MARKDOWN_LINK_PATTERN.exec(proseWithoutInlineCode)) !== null) {
      let target = match[1].trim();
      if (target.startsWith('<') && target.endsWith('>')) {
        target = target.slice(1, -1).trim();
      }
      if (shouldSkipLinkTarget(target)) continue;
      const cleanTarget = target.split('#')[0].split('?')[0].trim();
      if (!cleanTarget) continue;
      const resolved = resolveDocLinkPath(root, normRel, cleanTarget);
      if (!resolved) continue;
      if (!fs.existsSync(resolved)) {
        refViolations.push({
          rule: 'docs/no-broken-links-or-dead-refs',
          file: normRel,
          line: lineNumber,
          message: `Broken relative link target: ${target}`,
          text: rawLine.trim(),
        });
      }
    }
  }

  return { aiViolations, refViolations };
}

export function runDocsQualityGuard(options = {}) {
  const root = path.resolve(
    options.root || process.env.CODING_STANDARDS_ROOT || DEFAULT_ROOT,
  );
  const log =
    typeof options.log === 'function' ? options.log : (line) => console.log(line);
  const error =
    typeof options.error === 'function'
      ? options.error
      : (line) => console.error(line);
  const loadText =
    typeof options.loadFileText === 'function'
      ? options.loadFileText
      : (file) => fs.readFileSync(path.join(root, file), 'utf8');

  const targets =
    typeof options.collectTargets === 'function'
      ? options.collectTargets().filter((t) => isProjectDocPath(t.file))
      : walkProjectDocs(root).map((file) => ({ file, addedLines: null }));

  const aiViolations = [];
  const refViolations = [];

  for (const target of targets) {
    const content = loadText(target.file);
    const res = scanDocContent(target.file, content, {
      root,
      addedLines: target.addedLines,
    });
    aiViolations.push(...res.aiViolations);
    refViolations.push(...res.refViolations);
  }

  log(`[docs-guard] Checking ${targets.length} project documentation files...`);

  if (aiViolations.length > 0) {
    error('\n[FAIL] docs/no-ai-style violations detected:');
    for (const v of aiViolations) {
      error(`  - ${v.file}:${v.line}: [${v.message}] ${v.text}`);
    }
  }

  if (refViolations.length > 0) {
    error('\n[FAIL] docs/no-broken-links-or-dead-refs violations detected:');
    for (const v of refViolations) {
      error(`  - ${v.file}:${v.line}: [${v.message}] ${v.text}`);
    }
  }

  if (aiViolations.length > 0 || refViolations.length > 0) {
    error('');
    return 1;
  }

  log(`[PASS] Documentation quality guard passed (${targets.length} files clean)`);
  return 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  process.exitCode = runDocsQualityGuard();
}
