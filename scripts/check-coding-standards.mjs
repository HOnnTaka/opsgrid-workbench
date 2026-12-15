#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import {
  isProjectDocPath,
  normalizeRelPath,
  scanDocContent,
} from './check-docs-quality.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..');

const BUSINESS_PREFIXES = [
  'client/src/pages/',
  'client/src/components/',
  'client/src/views/',
  'client/src/features/',
];

const CHART_THEME_SOURCE_FILES = new Set([
  'client/src/hooks/use-dashboard-chart-theme.ts',
]);

/**
 * Legacy migrated stylesheets/chart consumers that predate the incremental
 * showcase guardrail; exempted only in `--all` full-tree mode for CSS/chart
 * style rules while still strictly checked for sanitization, TS hygiene, and
 * incremental diffs.
 */
const LEGACY_STYLE_EXEMPT_FILES = new Set([
  'client/src/index.css',
  'client/src/tailwind-theme.css',
  'client/src/theme.css',
  'client/src/theme-arc.css',
  'client/src/components/business-ui/SkuDecisionDock/sku-decision-dock.css',
  'client/src/components/business-ui/SpuFilterPopovers/spu-filter-popovers.css',
  'client/src/pages/DailyInventory/config-placeholder-page.css',
  'client/src/pages/DailyInventory/daily-inventory.css',
  'client/src/pages/DailyInventory/delivery-tracking-page.css',
  'client/src/pages/DailyInventory/four-country-replenishment/styles.css',
  'client/src/pages/DailyInventory/inventory-admin-page.css',
  'client/src/pages/DailyInventory/raw-data-page.css',
  'client/src/pages/DailyInventory/spu-hierarchy-page-new.css',
]);

const LEGACY_CHART_EXEMPT_FILES = new Set([
  'client/src/pages/DailyInventory/HomePageB.tsx',
  'client/src/pages/DailyInventory/SkuCountryComparisonDrawer.tsx',
]);

const SCAN_EXTENSIONS = ['.css', '.ts', '.tsx'];
const PROD_SCAN_PREFIXES = ['client/src/', 'server/', 'shared/'];
const PROD_EXTENSIONS = ['.ts', '.tsx', '.js', '.cjs', '.mjs', '.css'];
const SANITIZATION_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.cjs',
  '.mjs',
  '.css',
  '.html',
  '.json',
  '.md',
  '.sql',
  '.yml',
  '.yaml',
]);
const SANITIZATION_EXCLUDED_FILES = new Set([
  'package-lock.json',
  'scripts/check-coding-standards.mjs',
  'scripts/check-docs-quality.mjs',
]);

const EXCLUDED_WALK_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'dist-server',
  'coverage',
]);

const LINT_DISABLE_PATTERN =
  /(?:eslint-disable|stylelint-disable)(?:-next-line|-line)?\b/;
const TS_SUPPRESS_PATTERN = /@(?:ts-ignore|ts-expect-error|ts-nocheck)\b/;
const TODO_WORKAROUND_PATTERN = /\b(?:TODO|FIXME|HACK|WORKAROUND)\b/i;
const UPPERCASE_XXX_PATTERN = /\bXXX\b/;

const HEX_COLOR_PATTERN =
  /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![0-9a-zA-Z_-])/g;
const IMPORTANT_PATTERN = /!important\b/i;
const CSS_HARDCODED_RADIUS_PATTERN = /\bborder-radius\s*:\s*2px\b/i;
const TSX_HARDCODED_RADIUS_PATTERN =
  /\brounded(?:-[a-z]+)?-\[2px\]|\bborderRadius\s*:\s*['"]?2px\b/;

const CHART_STRONG_SIGNALS = [
  /\bfrom\s+['"]echarts(?:-for-react|\/core)?['"]/,
  /\brequire\(\s*['"]echarts(?:-for-react|\/core)?['"]\s*\)/,
  /\bEChartsOption\b/,
  /\buseDashboardPalette\b/,
  /\buseDashboardChartTheme\b/,
  /\bapplyChartThemeDefaults\b/,
  /\.setOption\s*\(/,
];

const CHART_STRUCTURE_SIGNALS = [
  /\bseries\s*:/,
  /\bxAxis\s*:/,
  /\byAxis\s*:/,
  /\bvisualMap\s*:/,
];

const SANITIZATION_B64_PATTERNS = [
  '57Gz5p6c',
  'bWlnb28=',
  'Y29tZXVw',
  'Y29yb2xsYQ==',
  '5paw54mp5LqR',
  'ZW1pZ28=',
  'ZS1taWdv',
  '5paH5a6P',
  '5rGH5oGS',
  '6LaF6L2p',
  'VWFLSWJ6UEw=',
  'aGNubml0b28=',
  'ZmVpc2h1YXBw',
  '5p2o6Z2Z57uS',
  '6ams6KOV5Y2a',
  'Y294XGQr',
  'dGJsW0EtWmEtejAtOV17MTAsfQ==',
  'YXBwXzE3W2EtejAtOV0r',
  'ZmVpc2h1XC5jbg==',
  'QGxhcmstYXBhYXM=',
  'QG9mZmljaWFsLXBsdWdpbnM=',
];

const SANITIZATION_REGEX = new RegExp(
  SANITIZATION_B64_PATTERNS.map((b64) =>
    Buffer.from(b64, 'base64').toString('utf8'),
  ).join('|'),
  'i',
);

class GuardFailure extends Error {}

function isScannable(file) {
  return SCAN_EXTENSIONS.some((extension) => file.endsWith(extension));
}

function isTestOrSpecFile(file) {
  return file.startsWith('test/') || /\.(?:spec|test)\.[jt]sx?$/i.test(file);
}

function isProdCodeTarget(file) {
  return (
    PROD_SCAN_PREFIXES.some((prefix) => file.startsWith(prefix)) &&
    PROD_EXTENSIONS.some((extension) => file.endsWith(extension)) &&
    !isTestOrSpecFile(file)
  );
}

function isSanitizationTarget(file) {
  if (SANITIZATION_EXCLUDED_FILES.has(file)) return false;
  if (file.startsWith('client/src/api/gen/')) return false;
  const ext = path.extname(file).toLowerCase();
  return SANITIZATION_EXTENSIONS.has(ext);
}

function isAnyTrackedOrDiffTarget(file) {
  return (
    isScannable(file) ||
    isProdCodeTarget(file) ||
    isProjectDocPath(file) ||
    isSanitizationTarget(file)
  );
}

function isBusinessFile(file) {
  return BUSINESS_PREFIXES.some((prefix) => file.startsWith(prefix));
}

function runGit(root, gitArgs) {
  const args = ['-c', 'core.quotepath=false', ...gitArgs];
  const result = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const command = `git ${gitArgs.join(' ')}`;
  if (result.error) {
    throw new Error(`${command} failed: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const detail = String(result.stderr || result.stdout || '').trim();
    throw new Error(`${command} exited ${result.status}${detail ? `: ${detail}` : ''}`);
  }
  return result.stdout || '';
}

function hasGitRepo(root) {
  return fs.existsSync(path.join(root, '.git'));
}

function hasGitHead(root) {
  const result = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
  });
  return result.status === 0;
}

function gitFileList(root, gitArgs) {
  return runGit(root, gitArgs).split('\0').filter(Boolean).map(normalizeRelPath);
}

function walkFilesystemTargets(root) {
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
      if (EXCLUDED_WALK_DIRS.has(entry.name)) continue;
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      const abs = path.join(absDir, entry.name);
      if (entry.isDirectory()) {
        walk(abs, rel);
      } else if (entry.isFile() && isAnyTrackedOrDiffTarget(rel)) {
        results.push(rel);
      }
    }
  }
  walk(root, '');
  results.sort();
  return results;
}

function decodeQuotedPath(value) {
  const body = value.slice(1, -1);
  const bytes = [];
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index];
    if (char !== '\\') {
      bytes.push(...Buffer.from(char, 'utf8'));
      continue;
    }
    const next = body[index + 1];
    if (next === undefined) break;
    if (next === 'n') {
      bytes.push(10);
      index += 1;
      continue;
    }
    if (next === 't') {
      bytes.push(9);
      index += 1;
      continue;
    }
    if (next === 'r') {
      bytes.push(13);
      index += 1;
      continue;
    }
    if (next >= '0' && next <= '7') {
      bytes.push(parseInt(body.slice(index + 1, index + 4), 8));
      index += 3;
      continue;
    }
    bytes.push(next.codePointAt(0));
    index += 1;
  }
  return Buffer.from(bytes).toString('utf8');
}

function normalizeDiffPath(raw) {
  let value = raw.trim();
  if (value.startsWith('"') && value.endsWith('"') && value.length > 1) {
    value = decodeQuotedPath(value);
  }
  if (value === '/dev/null') return '';
  return normalizeRelPath(value.replace(/^[ab]\//, ''));
}

function parseUnifiedDiff(output) {
  const changes = [];
  let current = null;
  let inHunk = false;
  let newLineNumber = 0;

  for (const raw of output.split('\n')) {
    if (raw.startsWith('diff --git ')) {
      current = null;
      inHunk = false;
      continue;
    }
    if (!inHunk && raw.startsWith('--- ')) continue;
    if (!inHunk && raw.startsWith('+++ ')) {
      const file = normalizeDiffPath(raw.slice(4));
      current = file ? { file, addedLines: [] } : null;
      if (current) changes.push(current);
      continue;
    }
    if (!current) continue;

    if (raw.startsWith('@@')) {
      const matched = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
      if (matched) newLineNumber = Number(matched[1]);
      inHunk = true;
      continue;
    }
    if (raw.startsWith('+')) {
      current.addedLines.push(newLineNumber);
      newLineNumber += 1;
      continue;
    }
    if (raw.startsWith('-') || raw.startsWith('\\')) continue;
    newLineNumber += 1;
  }

  return changes;
}

function collectTargets(root, options) {
  if (!hasGitRepo(root)) {
    return walkFilesystemTargets(root).map((file) => ({ file, addedLines: null }));
  }

  if (options.checkAll || (!options.checkStaged && !hasGitHead(root))) {
    return gitFileList(root, [
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
      '-z',
    ])
      .filter(isAnyTrackedOrDiffTarget)
      .map((file) => ({ file, addedLines: null }));
  }

  const diffArgs = options.checkStaged
    ? ['diff', '--cached', '--ignore-cr-at-eol', '--unified=0', '--no-color']
    : ['diff', 'HEAD', '--ignore-cr-at-eol', '--unified=0', '--no-color'];
  const targets = parseUnifiedDiff(runGit(root, diffArgs)).filter(
    (change) => isAnyTrackedOrDiffTarget(change.file) && change.addedLines.length > 0,
  );

  if (!options.checkStaged) {
    const known = new Set(targets.map((target) => target.file));
    for (const file of gitFileList(root, [
      'ls-files',
      '--others',
      '--exclude-standard',
      '-z',
    ])) {
      if (!isAnyTrackedOrDiffTarget(file)) continue;
      if (known.has(file)) continue;
      known.add(file);
      targets.push({ file, addedLines: null });
    }
  }

  return targets;
}

function maskRanges(text, ranges) {
  let masked = '';
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start < cursor) continue;
    masked += text.slice(cursor, start);
    masked += text.slice(start, end).replace(/[^\n]/g, ' ');
    cursor = end;
  }
  return masked + text.slice(cursor);
}

function maskCssCommentsAndStrings(text) {
  const ranges = [];
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === '/' && text[index + 1] === '*') {
      const end = text.indexOf('*/', index + 2);
      const stop = end === -1 ? text.length : end + 2;
      ranges.push([index, stop]);
      index = stop;
      continue;
    }
    if (char === '"' || char === "'") {
      let cursor = index + 1;
      while (cursor < text.length && text[cursor] !== char) {
        if (text[cursor] === '\\') cursor += 1;
        cursor += 1;
      }
      ranges.push([index, Math.min(cursor + 1, text.length)]);
      index = cursor + 1;
      continue;
    }
    index += 1;
  }
  return maskRanges(text, ranges);
}

function analyzeScriptText(text, file) {
  const variant = file.endsWith('.tsx')
    ? ts.LanguageVariant.JSX
    : ts.LanguageVariant.Standard;
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, variant, text);
  const ranges = [];
  const comments = [];
  const asAnyLines = new Set();

  let prevSignificantToken = null;
  for (
    let token = scanner.scan();
    token !== ts.SyntaxKind.EndOfFileToken;
    token = scanner.scan()
  ) {
    if (
      token === ts.SyntaxKind.SingleLineCommentTrivia ||
      token === ts.SyntaxKind.MultiLineCommentTrivia
    ) {
      const start = scanner.getTokenPos();
      const end = scanner.getTokenEnd();
      ranges.push([start, end]);
      comments.push({ start, text: text.slice(start, end) });
      continue;
    }
    if (
      token === ts.SyntaxKind.WhitespaceTrivia ||
      token === ts.SyntaxKind.NewLineTrivia
    ) {
      continue;
    }
    if (
      prevSignificantToken === ts.SyntaxKind.AsKeyword &&
      token === ts.SyntaxKind.AnyKeyword
    ) {
      const tokenPos = scanner.getTokenPos();
      const lineNum = text.slice(0, tokenPos).split('\n').length;
      asAnyLines.add(lineNum);
    }
    prevSignificantToken = token;
  }
  return { maskedText: maskRanges(text, ranges), comments, asAnyLines };
}

function extractEmptyCatchViolations(file, text, rawLines, addedLinesSet, violations) {
  if (!text.includes('catch')) return;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
  const visit = (node) => {
    if (
      ts.isCatchClause(node) &&
      node.block.statements.length === 0 &&
      !text.slice(node.block.getStart(source) + 1, node.block.getEnd() - 1).trim()
    ) {
      const startLine =
        source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      const endLine =
        source.getLineAndCharacterOfPosition(node.block.getEnd() - 1).line + 1;
      for (let line = startLine; line <= endLine; line += 1) {
        if (!addedLinesSet || addedLinesSet.has(line)) {
          violations.push({
            file,
            line,
            text: (rawLines[line - 1] || '').trim(),
          });
          break;
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

function isChartConsumer(file, maskedText) {
  if (!file.startsWith('client/src/')) return false;
  if (CHART_THEME_SOURCE_FILES.has(file)) return false;
  if (CHART_STRONG_SIGNALS.some((pattern) => pattern.test(maskedText))) {
    return true;
  }
  const structureHits = CHART_STRUCTURE_SIGNALS.filter((pattern) =>
    pattern.test(maskedText),
  ).length;
  return structureHits >= 2;
}

function buildChartContext(file, text) {
  const sourceFile = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const stringRanges = [];
  const svgRanges = [];

  const visit = (node) => {
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const opening = ts.isJsxElement(node) ? node.openingElement : node;
      if (opening.tagName.getText(sourceFile) === 'svg') {
        svgRanges.push({ start: node.getStart(sourceFile), end: node.getEnd() });
        return;
      }
    }
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateExpression(node)
    ) {
      stringRanges.push({ start: node.getStart(sourceFile), end: node.getEnd() });
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  return { stringRanges, svgRanges };
}

function isNonColorHexContext(text, offset, context) {
  if (
    context.svgRanges.some((range) => offset >= range.start && offset < range.end)
  ) {
    return true;
  }

  const container = context.stringRanges.find(
    (range) => offset >= range.start && offset < range.end,
  );
  if (!container) return true;

  const nodeText = text.slice(container.start, container.end);
  if (/data:|base64/i.test(nodeText)) return true;
  if (/<svg[\s>]/i.test(nodeText) || /<\/svg>/i.test(nodeText)) return true;
  if (/\.(?:svg|png|jpe?g|gif|webp)\b/i.test(nodeText)) return true;

  const before = text.slice(container.start, offset);
  const preceding = text.slice(
    Math.max(0, container.start - 160),
    container.start,
  );
  if (/var\([^()]*,\s*['"`]?$/.test(before)) return true;
  if (
    /(?:url|href|xlink:href|src|id|to|from)\s*[:=]\s*['"`]?$/.test(preceding)
  ) {
    return true;
  }
  if (/https?:\/\/[^\s'"`]*$/.test(before)) return true;
  if (
    /(?:querySelector(?:All)?|getElementById)\s*\(\s*['"`]?$/.test(preceding)
  ) {
    return true;
  }
  if (/\.hash\s*=\s*['"`]?$/.test(preceding)) return true;

  return false;
}

function scanChartViolations(file, text, maskedText, addedLines) {
  if (!isChartConsumer(file, maskedText)) return [];

  const context = buildChartContext(file, text);
  const rawLines = text.split('\n');
  const maskedLines = maskedText.split('\n');
  const lineOffsets = [];
  let offset = 0;
  for (const line of rawLines) {
    lineOffsets.push(offset);
    offset += line.length + 1;
  }

  const violations = [];
  const reportedLines = new Set();
  for (const lineNumber of addedLines) {
    if (reportedLines.has(lineNumber)) continue;
    const lineIndex = lineNumber - 1;
    const maskedLine = maskedLines[lineIndex];
    if (maskedLine === undefined) continue;

    for (const matched of maskedLine.matchAll(HEX_COLOR_PATTERN)) {
      const absoluteOffset = lineOffsets[lineIndex] + matched.index;
      if (isNonColorHexContext(text, absoluteOffset, context)) continue;
      reportedLines.add(lineNumber);
      violations.push({
        file,
        line: lineNumber,
        text: (rawLines[lineIndex] || '').trim(),
      });
      break;
    }
  }
  return violations;
}

function extractCommentLineViolations(
  file,
  rawLines,
  text,
  comments,
  addedLinesSet,
  pattern,
  outList,
) {
  for (const comment of comments) {
    const baseLine = text.slice(0, comment.start).split('\n').length;
    const commentLines = comment.text.split('\n');
    for (let offset = 0; offset < commentLines.length; offset += 1) {
      const lineNumber = baseLine + offset;
      if (addedLinesSet && !addedLinesSet.has(lineNumber)) continue;
      if (pattern.test(commentLines[offset])) {
        outList.push({
          file,
          line: lineNumber,
          text: (rawLines[lineNumber - 1] || '').trim(),
        });
      }
    }
  }
}

function extractCssCommentViolations(
  file,
  rawLines,
  text,
  addedLinesSet,
  pattern,
  outList,
) {
  let index = 0;
  while (index < text.length) {
    if (text[index] === '/' && text[index + 1] === '*') {
      const end = text.indexOf('*/', index + 2);
      const stop = end === -1 ? text.length : end + 2;
      const baseLine = text.slice(0, index).split('\n').length;
      const commentLines = text.slice(index, stop).split('\n');
      for (let offset = 0; offset < commentLines.length; offset += 1) {
        const lineNumber = baseLine + offset;
        if (addedLinesSet && !addedLinesSet.has(lineNumber)) continue;
        if (pattern.test(commentLines[offset])) {
          outList.push({
            file,
            line: lineNumber,
            text: (rawLines[lineNumber - 1] || '').trim(),
          });
        }
      }
      index = stop;
      continue;
    }
    index += 1;
  }
}

export function scanTargets(targets, loadText, root = DEFAULT_ROOT) {
  const sanitizationViolations = [];
  const importantViolations = [];
  const radiusViolations = [];
  const chartViolations = [];
  const lintDisableViolations = [];
  const tsSuppressViolations = [];
  const asAnyViolations = [];
  const silentCatchViolations = [];
  const todoViolations = [];
  const docAiViolations = [];
  const docRefViolations = [];

  for (const target of targets) {
    const file = normalizeRelPath(target.file);
    const text = loadText(file);
    const rawLines = text.split('\n');
    const addedLines =
      target.addedLines === null
        ? rawLines.map((_line, index) => index + 1)
        : target.addedLines;
    const addedLinesSet =
      target.addedLines === null ? null : new Set(addedLines);

    if (isSanitizationTarget(file)) {
      for (const lineNumber of addedLines) {
        const lineText = rawLines[lineNumber - 1];
        if (lineText === undefined) continue;
        const match = SANITIZATION_REGEX.exec(lineText);
        if (match) {
          sanitizationViolations.push({
            file,
            line: lineNumber,
            text: `[matched=${match[0]}] ${lineText.trim().slice(0, 120)}`,
          });
        }
      }
    }

    if (isProjectDocPath(file)) {
      const docRes = scanDocContent(file, text, {
        root,
        addedLines: target.addedLines,
      });
      docAiViolations.push(...docRes.aiViolations);
      docRefViolations.push(...docRes.refViolations);
      continue;
    }

    const isCss = file.endsWith('.css');
    const isLegacyCssOrTs = isScannable(file);
    const isProd = isProdCodeTarget(file);
    if (!isLegacyCssOrTs && !isProd) {
      continue;
    }

    const isFullScan = target.addedLines === null;
    const skipLegacyStyleRules = isFullScan && LEGACY_STYLE_EXEMPT_FILES.has(file);
    const skipLegacyChartRules = isFullScan && LEGACY_CHART_EXEMPT_FILES.has(file);

    const scriptInfo = isCss ? null : analyzeScriptText(text, file);
    const maskedText = isCss
      ? maskCssCommentsAndStrings(text)
      : scriptInfo.maskedText;
    const maskedLines = maskedText.split('\n');

    for (const lineNumber of addedLines) {
      const lineIndex = lineNumber - 1;
      const maskedLine = maskedLines[lineIndex];
      if (maskedLine === undefined) continue;
      const rawLine = (rawLines[lineIndex] || '').trim();

      if (isCss && isLegacyCssOrTs && !skipLegacyStyleRules) {
        if (IMPORTANT_PATTERN.test(maskedLine)) {
          importantViolations.push({ file, line: lineNumber, text: rawLine });
        }
        if (isBusinessFile(file) && CSS_HARDCODED_RADIUS_PATTERN.test(maskedLine)) {
          radiusViolations.push({ file, line: lineNumber, text: rawLine });
        }
      } else if (!isCss && isLegacyCssOrTs && !skipLegacyStyleRules) {
        if (isProd && IMPORTANT_PATTERN.test(maskedLine)) {
          importantViolations.push({ file, line: lineNumber, text: rawLine });
        }
        if (isBusinessFile(file) && TSX_HARDCODED_RADIUS_PATTERN.test(maskedLine)) {
          radiusViolations.push({ file, line: lineNumber, text: rawLine });
        }
      }

      if (isProd && !isCss && scriptInfo.asAnyLines.has(lineNumber)) {
        asAnyViolations.push({ file, line: lineNumber, text: rawLine });
      }
    }

    if (isProd) {
      if (isCss) {
        extractCssCommentViolations(
          file,
          rawLines,
          text,
          addedLinesSet,
          LINT_DISABLE_PATTERN,
          lintDisableViolations,
        );
      } else {
        extractCommentLineViolations(
          file,
          rawLines,
          text,
          scriptInfo.comments,
          addedLinesSet,
          LINT_DISABLE_PATTERN,
          lintDisableViolations,
        );
        extractCommentLineViolations(
          file,
          rawLines,
          text,
          scriptInfo.comments,
          addedLinesSet,
          TS_SUPPRESS_PATTERN,
          tsSuppressViolations,
        );
        extractCommentLineViolations(
          file,
          rawLines,
          text,
          scriptInfo.comments,
          addedLinesSet,
          TODO_WORKAROUND_PATTERN,
          todoViolations,
        );
        extractCommentLineViolations(
          file,
          rawLines,
          text,
          scriptInfo.comments,
          addedLinesSet,
          UPPERCASE_XXX_PATTERN,
          todoViolations,
        );
        extractEmptyCatchViolations(
          file,
          text,
          rawLines,
          addedLinesSet,
          silentCatchViolations,
        );
      }
    }

    if (!isCss && isLegacyCssOrTs && !skipLegacyChartRules) {
      chartViolations.push(
        ...scanChartViolations(file, text, maskedText, addedLines),
      );
    }
  }

  return {
    sanitizationViolations,
    importantViolations,
    radiusViolations,
    chartViolations,
    lintDisableViolations,
    tsSuppressViolations,
    asAnyViolations,
    silentCatchViolations,
    todoViolations,
    docAiViolations,
    docRefViolations,
  };
}

function reportViolations(errorFn, title, hint, violations) {
  if (violations.length === 0) return false;
  errorFn(`\n[FAIL] ${title}`);
  for (const violation of violations) {
    errorFn(`  - ${violation.file}:${violation.line}: ${violation.text}`);
  }
  errorFn(hint);
  return true;
}

export function runCodingStandardsGuard(options = {}) {
  const root = path.resolve(
    options.root || process.env.CODING_STANDARDS_ROOT || DEFAULT_ROOT,
  );
  const argv = Array.isArray(options.argv) ? options.argv : [];
  const checkStaged = argv.includes('--staged');
  const checkAll = argv.includes('--all');
  const log =
    typeof options.log === 'function' ? options.log : (line) => console.log(line);
  const error =
    typeof options.error === 'function'
      ? options.error
      : (line) => console.error(line);

  try {
    if (checkAll && checkStaged) {
      throw new GuardFailure('Conflicting flags: --all and --staged cannot be used together.');
    }

    const modeLabel = checkAll
      ? 'full scan'
      : checkStaged
        ? 'staged diff check'
        : 'incremental check';
    log(`[standards-guard] Running ${modeLabel}...`);

    const targets =
      typeof options.collectTargets === 'function'
        ? options.collectTargets()
        : collectTargets(root, { checkAll, checkStaged });

    const loadText =
      typeof options.loadFileText === 'function'
        ? options.loadFileText
        : (file) => fs.readFileSync(path.join(root, file), 'utf8');

    const results = scanTargets(targets, loadText, root);

    const hasFailures = [
      reportViolations(
        error,
        'Sensitive internal / platform package leak detected (sanitization guard):',
        '  Fix: remove private brand/factory/person/token/URL references and internal platform SDK imports.',
        results.sanitizationViolations,
      ),
      reportViolations(
        error,
        'Disallowed !important declaration detected:',
        '  Fix: increase CSS selector specificity or use semantic theme selectors instead of !important.',
        results.importantViolations,
      ),
      reportViolations(
        error,
        'Hardcoded 2px border-radius detected in business UI code:',
        '  Fix: use var(--radius-sm) / var(--radius-md) CSS tokens.',
        results.radiusViolations,
      ),
      reportViolations(
        error,
        'Hardcoded hex color detected in chart consumer component:',
        '  Fix: source chart palette colors from client/src/hooks/use-dashboard-chart-theme.ts.',
        results.chartViolations,
      ),
      reportViolations(
        error,
        'eslint-disable / stylelint-disable suppression detected:',
        '  Fix: resolve the underlying lint issue instead of suppressing rules in production code.',
        results.lintDisableViolations,
      ),
      reportViolations(
        error,
        '@ts-ignore / @ts-expect-error / @ts-nocheck detected:',
        '  Fix: add explicit TypeScript types or proper runtime narrowing.',
        results.tsSuppressViolations,
      ),
      reportViolations(
        error,
        '`as any` type assertion detected in production code:',
        '  Fix: use concrete interfaces, generics, or unknown type guards.',
        results.asAnyViolations,
      ),
      reportViolations(
        error,
        'Empty catch block detected in production code:',
        '  Fix: handle, rethrow, log, or document why the exception is intentionally ignored.',
        results.silentCatchViolations,
      ),
      reportViolations(
        error,
        'TODO / FIXME / HACK / WORKAROUND marker detected in production code:',
        '  Fix: resolve the item or replace with factual behavior comments.',
        results.todoViolations,
      ),
      reportViolations(
        error,
        'Documentation AI-style / em-dash / Emoji violation detected:',
        '  Fix: remove em-dashes, AI clichés, and decorative Emojis.',
        results.docAiViolations,
      ),
      reportViolations(
        error,
        'Broken documentation link or dead symbol reference detected:',
        '  Fix: repair relative paths and remove stale symbols.',
        results.docRefViolations,
      ),
    ].some(Boolean);

    if (hasFailures) {
      error('');
      return 1;
    }

    log(`[PASS] Coding standards guard passed (${targets.length} files scanned)`);
    return 0;
  } catch (err) {
    const message =
      err instanceof GuardFailure
        ? err.message
        : `Coding standards guard failed: ${err instanceof Error ? err.message : String(err)}`;
    error(`\n[FAIL] ${message}\n`);
    return 1;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  process.exitCode = runCodingStandardsGuard({ argv: process.argv.slice(2) });
}
