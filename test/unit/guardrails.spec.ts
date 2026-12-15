import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  runCodingStandardsGuard,
  scanTargets,
} from '../../scripts/check-coding-standards.mjs';
import {
  isProjectDocPath,
  runDocsQualityGuard,
  scanDocContent,
} from '../../scripts/check-docs-quality.mjs';

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

function listFilesUnder(relDir: string): string[] {
  const absDir = path.join(REPO_ROOT, relDir);
  if (!fs.existsSync(absDir)) return [];
  const results: string[] = [];
  const stack = [absDir];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile()) {
        results.push(path.relative(REPO_ROOT, fullPath).replace(/\\/g, '/'));
      }
    }
  }
  return results;
}

describe('coding standards & docs quality guardrails', () => {
  it('flags synthetic sanitization leaks, banned CSS/chart/TS patterns while passing clean code', () => {
    const leakedPkg = ['@lark', 'apaas'].join('-') + '/react';
    const leakedTbl = ['tbl', 'DemoLeak123456'].join('');
    const leakedDomain = ['https://tenant.', 'fe', 'ishu', '.cn/sheet'].join('');
    const leakedOfficialPkg = ['@official', 'plugins'].join('-') + '/demo';

    const importantToken = `!${['impor', 'tant'].join('')}`;
    const px2Token = `${2}${'px'}`;
    const roundedToken = `rounded-[${px2Token}]`;
    const hexColor = `#${'3b82f6'}`;
    const lintSuppress = ['// ', 'eslint', '-disable-next-line'].join('');
    const tsSuppress = ['// @', 'ts', '-ignore'].join('');
    const asAnyExpr = `const raw = {} ${'as'} ${'any'};`;
    const todoExpr = ['// ', 'TO', 'DO: replace temporary branch'].join('');

    const fixtures: Record<string, string> = {
      'shared/leak-sample.ts': [
        `import { Foo } from '${leakedPkg}';`,
        `export const tableId = '${leakedTbl}';`,
        `export const sheetUrl = '${leakedDomain}';`,
        `export const pkgName = '${leakedOfficialPkg}';`,
      ].join('\n'),
      'client/src/pages/SyntheticPanel.css': [
        `.panel-card {`,
        `  color: var(--text-primary) ${importantToken};`,
        `  border-radius: ${px2Token};`,
        `}`,
      ].join('\n'),
      'client/src/components/SyntheticChartCard.tsx': [
        `import type { EChartsOption } from 'echarts';`,
        `export const option: EChartsOption = {`,
        `  series: [{ type: 'bar', itemStyle: { color: '${hexColor}' } }],`,
        `};`,
        `export const cardClass = '${roundedToken}';`,
      ].join('\n'),
      'client/src/hooks/use-dashboard-chart-theme.ts': [
        `import type { EChartsOption } from 'echarts';`,
        `export const DEFAULT_SERIES_COLOR = '${hexColor}';`,
      ].join('\n'),
      'server/synthetic-service.ts': [
        lintSuppress,
        'export function runTask() {',
        `  ${tsSuppress}`,
        `  ${asAnyExpr}`,
        `  ${todoExpr}`,
        `  try { return raw; } catch {}`,
        '}',
      ].join('\n'),
      'client/src/pages/CleanPanel.tsx': [
        `import type { EChartsOption } from 'echarts';`,
        `export function makeOption(primaryColor: string): EChartsOption {`,
        `  return { series: [{ type: 'line', itemStyle: { color: primaryColor } }] };`,
        `}`,
      ].join('\n'),
    };

    const targets = Object.keys(fixtures).map((file) => ({
      file,
      addedLines: null,
    }));

    const res = scanTargets(targets, (f) => fixtures[f], REPO_ROOT);

    expect(res.sanitizationViolations.length).toBe(4);
    expect(res.importantViolations.map((v) => v.file)).toEqual([
      'client/src/pages/SyntheticPanel.css',
    ]);
    expect(res.radiusViolations.map((v) => v.file).sort()).toEqual([
      'client/src/components/SyntheticChartCard.tsx',
      'client/src/pages/SyntheticPanel.css',
    ]);
    expect(res.chartViolations.map((v) => v.file)).toEqual([
      'client/src/components/SyntheticChartCard.tsx',
    ]);
    expect(res.lintDisableViolations.map((v) => v.file)).toEqual([
      'server/synthetic-service.ts',
    ]);
    expect(res.tsSuppressViolations.map((v) => v.file)).toEqual([
      'server/synthetic-service.ts',
    ]);
    expect(res.asAnyViolations.map((v) => v.file)).toEqual([
      'server/synthetic-service.ts',
    ]);
    expect(res.silentCatchViolations.map((v) => v.file)).toEqual([
      'server/synthetic-service.ts',
    ]);
    expect(res.todoViolations.map((v) => v.file)).toEqual([
      'server/synthetic-service.ts',
    ]);

    const cleanExit = runCodingStandardsGuard({
      root: REPO_ROOT,
      argv: ['--all'],
      collectTargets: () => [{ file: 'client/src/pages/CleanPanel.tsx', addedLines: null }],
      loadFileText: (f) => fixtures[f],
      log: () => {},
      error: () => {},
    });
    expect(cleanExit).toBe(0);
  });

  it('catches em-dashes, decorative emojis, AI cliches, dead symbols, and broken doc links while ignoring fenced code', () => {
    const emDash = '\u2014';
    const rocketEmoji = '\u{1F680}';
    const badDoc = [
      '# Architecture Overview',
      '',
      `This system avoids bad patterns ${emDash} wait no.`,
      `Fast launch ${rocketEmoji}`,
      'It is worth noting that throughput improved.',
      'Legacy symbol: HomePageA and embedOneCellImage and SKU_JOURNEY_NAVIGATION.',
      'See [missing spec](./docs/adr/non-existent-adr-9999.md) for details.',
      'See [valid package manifest](./package.json) for details.',
    ].join('\n');

    const badRes = scanDocContent('README.md', badDoc, { root: REPO_ROOT });
    expect(badRes.aiViolations.length).toBe(3);
    expect(badRes.refViolations.length).toBe(4);

    const fencedAndInlineSafeDoc = [
      '# Safe Technical Doc',
      '',
      'Inline code with em-dash `a \u2014 b` and cliché `delve into` is exempt.',
      '',
      '```ts',
      `// code fence em-dash ${emDash} and ${rocketEmoji} stay exempt`,
      '```',
      '',
      'Link to [package.json](./package.json).',
    ].join('\n');

    const safeRes = scanDocContent('README.md', fencedAndInlineSafeDoc, {
      root: REPO_ROOT,
    });
    expect(safeRes.aiViolations).toEqual([]);
    expect(safeRes.refViolations).toEqual([]);

    expect(isProjectDocPath('README.md')).toBe(true);
    expect(isProjectDocPath('README.zh-CN.md')).toBe(true);
    expect(isProjectDocPath('docs/adr/0001-outbox-batch-and-snapshot-gate.md')).toBe(true);
    expect(isProjectDocPath('test/unit/guardrails.spec.ts')).toBe(false);

    const guardPass = runDocsQualityGuard({
      root: REPO_ROOT,
      collectTargets: () => [{ file: 'README.md', addedLines: null }],
      loadFileText: () => fencedAndInlineSafeDoc,
      log: () => {},
      error: () => {},
    });
    expect(guardPass).toBe(0);
  });

  it('confirms zero private platform SDK dependencies in package.json and zero leaks across shared, docs/migrations, and test files', () => {
    const pkgRaw = fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const bannedPrefix = ['@lark', 'apaas'].join('-');
    const allDeps = [
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.devDependencies ?? {}),
    ];
    expect(allDeps.some((name) => name.includes(bannedPrefix))).toBe(false);

    const trackedFiles = [
      'package.json',
      ...listFilesUnder('shared'),
      ...listFilesUnder('docs/migrations'),
      ...listFilesUnder('test'),
    ];
    expect(trackedFiles.length).toBeGreaterThan(5);

    const res = scanTargets(
      trackedFiles.map((file) => ({ file, addedLines: null })),
      (file) => fs.readFileSync(path.join(REPO_ROOT, file), 'utf8'),
      REPO_ROOT,
    );
    expect(res.sanitizationViolations).toEqual([]);
  });
});
