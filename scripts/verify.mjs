#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const STEPS = [
  {
    name: 'Coding Standards & Sanitization Guard',
    args: ['scripts/check-coding-standards.mjs', '--all'],
  },
  {
    name: 'Docs Quality Guard',
    args: ['scripts/check-docs-quality.mjs'],
  },
  {
    name: 'TypeScript Typecheck',
    args: ['node_modules/typescript/bin/tsc', '--noEmit'],
  },
  {
    name: 'Vitest Suite',
    args: ['node_modules/vitest/vitest.mjs', 'run'],
  },
  {
    name: 'Vite Production Build',
    args: ['node_modules/vite/bin/vite.js', 'build', '--config', 'vite.config.ts'],
  },
];

function runStep(step) {
  const startedAt = Date.now();
  console.log(`\n=== [${step.name}] node ${step.args.join(' ')} ===`);
  const result = spawnSync(process.execPath, step.args, {
    cwd: ROOT,
    stdio: 'inherit',
  });
  const elapsedMs = Date.now() - startedAt;
  if (result.error) {
    console.error(`[FAIL] ${step.name} errored after ${elapsedMs}ms: ${result.error.message}`);
    return 1;
  }
  if (result.status !== 0) {
    console.error(`[FAIL] ${step.name} exited with code ${result.status} (${elapsedMs}ms)`);
    return result.status || 1;
  }
  console.log(`[OK] ${step.name} completed in ${elapsedMs}ms`);
  return 0;
}

const totalStart = Date.now();
for (const step of STEPS) {
  const exitCode = runStep(step);
  if (exitCode !== 0) {
    process.exitCode = exitCode;
    process.exit(exitCode);
  }
}

console.log(`\n[PASS] All ${STEPS.length} verification gates passed in ${Date.now() - totalStart}ms.`);
