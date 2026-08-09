import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { buildPlan, classifyFile, executePlan, scanDirectory, standardizeName, undoPlan } from '../src/core.js';

test('classifyFile maps supported files and screenshots to stable categories', () => {
  assert.equal(classifyFile('quarterly-report.pdf'), 'Documents');
  assert.equal(classifyFile('Screenshot 2026-08-05.png'), 'Screenshots');
  assert.equal(classifyFile('setup-x64.exe'), 'Installers');
  assert.equal(classifyFile('holiday.webp'), 'Images');
  assert.equal(classifyFile('unknown.xyz'), 'Others');
});

test('standardizeName creates a safe deterministic preview', () => {
  const result = standardizeName('My Report (final).PDF', new Date('2026-08-05T10:30:00Z'), 'abc123ef');
  assert.equal(result, '2026-08-05_my-report-final_abc123ef.pdf');
});

test('scanDirectory reports regular files only and finds duplicate content', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'downdoc-scan-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, 'a.txt'), 'same');
  await writeFile(path.join(root, 'b.txt'), 'same');
  await mkdir(path.join(root, 'nested'));

  const files = await scanDirectory(root);
  assert.equal(files.length, 2);
  assert.deepEqual(files.map((file) => file.duplicate).sort(), [false, true]);
});

test('executePlan moves files inside root and undoPlan restores them', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'downdoc-move-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, 'report.pdf'), 'report');
  const files = await scanDirectory(root);
  const plan = buildPlan(root, files, { documents: true, rename: false });

  const manifest = await executePlan(root, plan);
  assert.equal(await readFile(path.join(root, 'Documents', 'report.pdf'), 'utf8'), 'report');
  await undoPlan(root, manifest);
  assert.equal(await readFile(path.join(root, 'report.pdf'), 'utf8'), 'report');
  assert.deepEqual((await readdir(path.join(root, 'Documents'))), []);
});

test('executePlan rejects destinations escaping the selected root', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'downdoc-safe-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, 'safe.txt'), 'safe');
  await assert.rejects(
    executePlan(root, [{ source: path.join(root, 'safe.txt'), destination: path.join(root, '..', 'escaped.txt') }]),
    /outside/i,
  );
});
