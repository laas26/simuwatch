import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { assertValidMonitorResult } from '../lib/schema.js';
import { historyPathFor, readJson, rebuildHistory, writeJson } from '../lib/normalize.js';
import { sanitizeError } from '../lib/time.js';
import type { MonitorResult } from '../lib/types.js';

interface Args {
  result: string;
  branch: string;
  repo: string;
  remote: string;
}

interface GitResult {
  ok: boolean;
  status: number | null;
  stdout: string;
  stderr: string;
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    result: '',
    branch: 'monitor-data',
    repo: process.env.GITHUB_REPOSITORY || '',
    remote: process.env.SIMUWATCH_MONITOR_GIT_REMOTE || '',
  };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--result') args.result = argv[index + 1] ?? '';
    if (argv[index] === '--branch') args.branch = argv[index + 1] ?? args.branch;
    if (argv[index] === '--repo') args.repo = argv[index + 1] ?? args.repo;
    if (argv[index] === '--remote') args.remote = argv[index + 1] ?? args.remote;
  }
  return args;
}

function assertSafeBranch(branch: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(branch) || branch.includes('..') || branch.endsWith('/')) {
    throw new Error(`Branch invalida: ${branch}`);
  }
}

function assertSafeRepo(repo: string): void {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new Error(`Repositorio invalido: ${repo}`);
  }
}

function gitEnvWithCredentials(tempDir: string, token: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  if (!token) return env;
  const credentialsFile = path.join(tempDir, 'git-credentials');
  fs.writeFileSync(credentialsFile, `https://x-access-token:${token}@github.com\n`, { encoding: 'utf8', mode: 0o600 });
  return {
    ...env,
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'credential.helper',
    GIT_CONFIG_VALUE_0: `store --file=${credentialsFile}`,
  };
}

interface ExecError {
  status?: unknown;
  stdout?: unknown;
  stderr?: unknown;
}

function makeGit(env: NodeJS.ProcessEnv) {
  return function git(cwd: string, args: string[], { allowFailure = false }: { allowFailure?: boolean } = {}): GitResult {
    try {
      const stdout = execFileSync('git', args, {
        cwd,
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      if (allowFailure) return { ok: true, status: 0, stdout, stderr: '' };
      return { ok: true, status: 0, stdout, stderr: '' };
    } catch (error) {
      const failure = (error ?? {}) as ExecError;
      const status = typeof failure.status === 'number' ? failure.status : null;
      const stdout = failure.stdout ? String(failure.stdout) : '';
      const stderr = failure.stderr ? String(failure.stderr) : '';
      if (allowFailure) {
        return { ok: false, status, stdout, stderr };
      }
      const detail = [stderr.trim(), stdout.trim()].filter(Boolean).join(' | ');
      throw new Error(`git ${args.join(' ')} falhou${detail ? `: ${detail}` : ''}`);
    }
  };
}

function appendStepSummary(result: MonitorResult, branch: string, targetPath: string, deleted: string[]): void {
  const summaryFile = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryFile) return;
  const lines = [
    '### SimuWatch — historico persistido',
    '',
    `- Branch: \`${branch}\``,
    `- Execucao: \`${result.run.id}\` / tentativa ${result.run.attempt}`,
    `- Arquivo imutavel: \`${targetPath}\``,
    `- Status geral: \`${result.overallStatus}\``,
    `- Registros removidos pela retencao: ${deleted.length}`,
    '',
  ];
  fs.appendFileSync(summaryFile, `${lines.join('\n')}\n`, 'utf8');
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  if (!args.result) throw new Error('Informe --result <arquivo.json>.');
  assertSafeBranch(args.branch);

  const resultPath = path.resolve(process.cwd(), args.result);
  const result = assertValidMonitorResult(readJson(resultPath));

  const remote = args.remote || (() => {
    assertSafeRepo(args.repo);
    return `https://github.com/${args.repo}.git`;
  })();

  const token = remote.startsWith('https://github.com/') ? (process.env.GITHUB_TOKEN || '') : '';
  if (remote.startsWith('https://github.com/') && !token) {
    throw new Error('GITHUB_TOKEN ausente para publicar a branch de dados.');
  }

  const retentionDays = Math.max(1, Math.floor(Number(process.env.SIMUWATCH_MONITOR_HISTORY_RETENTION_DAYS) || 90));
  const maxRuns = Math.max(1, Math.floor(Number(process.env.SIMUWATCH_MONITOR_HISTORY_MAX_RUNS) || 500));
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'simuwatch-history-'));
  const worktree = path.join(tempDir, 'repo');
  const targetPath = historyPathFor(result);
  const targetFile = path.join(worktree, targetPath);
  const historyDir = path.join(worktree, 'history');

  try {
    fs.mkdirSync(worktree, { recursive: true });
    const env = gitEnvWithCredentials(tempDir, token);
    const git = makeGit(env);

    git(worktree, ['init', '--quiet']);
    git(worktree, ['config', 'user.name', 'github-actions[bot]']);
    git(worktree, ['config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com']);
    git(worktree, ['config', 'core.autocrlf', 'false']);
    git(worktree, ['config', 'core.eol', 'lf']);
    git(worktree, ['remote', 'add', 'origin', remote]);

    const remoteCheck = git(worktree, ['ls-remote', '--exit-code', '--heads', 'origin', `refs/heads/${args.branch}`], { allowFailure: true });
    const remoteBranchExists = remoteCheck.ok;
    if (!remoteCheck.ok && remoteCheck.status !== 2) {
      throw new Error(`Nao foi possivel consultar a branch ${args.branch}.`);
    }

    if (remoteBranchExists) {
      git(worktree, ['fetch', '--quiet', 'origin', args.branch]);
      git(worktree, ['checkout', '--quiet', '-B', args.branch, `origin/${args.branch}`]);
    } else {
      git(worktree, ['checkout', '--quiet', '--orphan', args.branch]);
      git(worktree, ['rm', '-rf', '--ignore-unmatch', '.'], { allowFailure: true });
    }

    let branchExists = remoteBranchExists;
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      if (branchExists) {
        git(worktree, ['fetch', '--quiet', 'origin', args.branch]);
        git(worktree, ['reset', '--hard', '--quiet', `origin/${args.branch}`]);
      }

      if (fs.existsSync(targetFile)) {
        const existing = readJson(targetFile);
        if (isDeepStrictEqual(existing, result)) {
          console.log(`Execucao ${result.run.id}/${result.run.attempt} ja persistida em ${targetPath}.`);
          return;
        }
        throw new Error(`Historico imutavel: ${targetPath} ja existe com conteudo diferente. Nada foi sobrescrito.`);
      }

      writeJson(targetFile, result);
      const rebuilt = rebuildHistory(historyDir, {
        retentionDays,
        maxRuns,
        generatedAt: new Date().toISOString(),
        applyPrune: true,
        keepPath: targetPath,
      });

      writeJson(path.join(worktree, 'latest.json'), rebuilt.latestResult);
      writeJson(path.join(worktree, 'index.json'), rebuilt.index);
      git(worktree, ['add', '--all']);

      const diff = git(worktree, ['diff', '--cached', '--quiet'], { allowFailure: true });
      if (diff.ok) {
        console.log('Nenhuma alteracao nova para persistir.');
        return;
      }

      git(worktree, ['commit', '--quiet', '-m', `chore(monitor-data): run ${result.run.id} attempt ${result.run.attempt}`]);

      const push = git(worktree, ['push', '--quiet', 'origin', `HEAD:${args.branch}`], { allowFailure: true });
      if (push.ok) {
        console.log(JSON.stringify({
          branch: args.branch,
          targetPath,
          latest: rebuilt.index.latest?.runId ?? null,
          runs: rebuilt.index.runs.length,
          deleted: rebuilt.deleted,
        }, null, 2));
        appendStepSummary(result, args.branch, targetPath, rebuilt.deleted);
        return;
      }

      const pushText = `${push.stderr}\n${push.stdout}`;
      const retryable = /non-fast-forward|fetch first|rejected|failed to push some refs/i.test(pushText);
      if (!retryable) {
        throw new Error(`Falha ao publicar ${args.branch}: ${pushText.trim() || 'erro desconhecido'}`);
      }

      console.warn(`Push rejeitado por concorrencia (tentativa ${attempt}); reconstruindo sobre a versao remota.`);
      branchExists = true;
    }

    throw new Error(`Nao foi possivel publicar ${args.branch} apos 6 tentativas. Nenhuma execucao foi descartada localmente.`);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  console.error(sanitizeError(error));
  process.exitCode = 1;
}
