import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.resolve(here, '../../scripts/persist-history.ts');

function fixture(): any {
  return JSON.parse(fs.readFileSync(path.resolve(here, '../../fixtures/monitor-result.example.json'), 'utf8'));
}

function clone(value: any): any {
  return JSON.parse(JSON.stringify(value));
}

function git(gitDir: string, args: string[]): string {
  return execFileSync('git', [`--git-dir=${gitDir}`, ...args], { encoding: 'utf8' });
}

function showJson(gitDir: string, file: string): any {
  return JSON.parse(git(gitDir, ['show', `monitor-data:${file}`]));
}

function persistenceEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.GITHUB_TOKEN;
  delete env.GITHUB_REPOSITORY;
  delete env.GITHUB_RUN_ID;
  delete env.GITHUB_RUN_ATTEMPT;
  return env;
}

function runPersist(resultFile: string, remote: string): string {
  return execFileSync(process.execPath, [
    '--import', 'tsx',
    script,
    '--result', resultFile,
    '--branch', 'monitor-data',
    '--remote', remote,
  ], {
    cwd: path.dirname(script),
    env: persistenceEnv(),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function writeResult(root: string, result: any, name: string): string {
  const file = path.join(root, name);
  fs.writeFileSync(file, JSON.stringify(result, null, 2), 'utf8');
  return file;
}

function resultWith({ id, attempt = 1, generatedAt, nameSuffix = '' }: {
  id: string;
  attempt?: number;
  generatedAt: string;
  nameSuffix?: string;
}): any {
  const result = clone(fixture());
  result.run.id = id;
  result.run.attempt = attempt;
  result.run.startedAt = generatedAt;
  result.run.finishedAt = generatedAt;
  result.generatedAt = generatedAt;
  result.run.url = `https://github.com/laas26/simuwatch/actions/runs/${id}`;
  if (nameSuffix) result.monitors[0].name = `${result.monitors[0].name} ${nameSuffix}`;
  return result;
}

function setup(t: any): { root: string; bare: string; remote: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'simuwatch-persist-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const bare = path.join(root, 'monitor-data.git');
  execFileSync('git', ['init', '--bare', bare], { encoding: 'utf8' });
  return { root, bare, remote: pathToFileURL(bare).href };
}

test('persistencia publica historico imutavel, latest e index', (t) => {
  const { root, bare, remote } = setup(t);
  const first = resultWith({ id: '2001', generatedAt: '2026-12-07T10:00:00.000Z' });
  const firstFile = writeResult(root, first, 'first.json');

  runPersist(firstFile, remote);

  const history = showJson(bare, 'history/2026/12/07/2001-1.json');
  assert.equal(history.run.id, '2001');
  const latest = showJson(bare, 'latest.json');
  assert.equal(latest.run.id, '2001');
  const index = showJson(bare, 'index.json');
  assert.equal(index.latest.runId, '2001');
  assert.equal(index.runs.length, 1);

  const second = resultWith({ id: '2002', generatedAt: '2026-12-07T11:00:00.000Z' });
  const secondFile = writeResult(root, second, 'second.json');
  runPersist(secondFile, remote);

  const updated = showJson(bare, 'index.json');
  assert.equal(updated.latest.runId, '2002');
  assert.equal(updated.runs.length, 2);
  assert.equal(showJson(bare, 'history/2026/12/07/2001-1.json').run.id, '2001');
});

test('persistencia e idempotente para o mesmo run/tentativa', (t) => {
  const { root, bare, remote } = setup(t);
  const result = resultWith({ id: '3001', generatedAt: '2026-12-07T12:00:00.000Z' });
  const file = writeResult(root, result, 'same.json');

  runPersist(file, remote);
  const output = runPersist(file, remote);
  assert.match(output, /ja persistida/);
  assert.equal(showJson(bare, 'index.json').runs.length, 1);
});

test('persistencia recusa sobrescrever arquivo imutavel com conteudo diferente', (t) => {
  const { root, bare, remote } = setup(t);
  const original = resultWith({ id: '4001', generatedAt: '2026-12-07T13:00:00.000Z' });
  runPersist(writeResult(root, original, 'original.json'), remote);

  const conflicting = resultWith({ id: '4001', generatedAt: '2026-12-07T13:00:00.000Z', nameSuffix: 'alterado' });
  const conflictingFile = writeResult(root, conflicting, 'conflicting.json');

  assert.throws(
    () => runPersist(conflictingFile, remote),
    (error: any) => {
      const text = `${error.stderr ?? ''}\n${error.stdout ?? ''}`;
      return error.status === 1 && /Historico imutavel/.test(text);
    },
  );

  const index = showJson(bare, 'index.json');
  assert.equal(index.runs.length, 1);
  const stored = showJson(bare, 'history/2026/12/07/4001-1.json');
  assert.equal(stored.monitors[0].name, original.monitors[0].name);
});
