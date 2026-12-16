import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateLiveTargetProof } from '../../lib/allowlist.js';
import { runValidateConfig } from '../../scripts/validate-config.js';

const DOMAIN = 'simuladores.example.com';
const OTHER_DOMAIN = 'outro.example.com';

function makeAllowlist(overrides: Record<string, unknown> = {}): any {
  return {
    schemaVersion: 1,
    hosts: [DOMAIN],
    routes: [
      {
        id: 'simulador-exemplo',
        name: 'Simulador exemplo',
        path: '/games/2d/exemplo/',
      },
    ],
    ...overrides,
  };
}

test('validateLiveTargetProof reprova alvo remoto sem prova aprovada', async () => {
  const calls: string[] = [];
  const result = await validateLiveTargetProof(`https://${DOMAIN}/`, makeAllowlist(), {
    verifyProof: async (domain) => {
      calls.push(domain);
      return false;
    },
  });

  assert.equal(result.ok, false);
  assert.equal(result.host, DOMAIN);
  assert.deepEqual(calls, [DOMAIN]);
  assert.match(result.errors.join(' '), /prova de dom[ií]nio/i);
  assert.match(result.errors.join(' '), /_simuwatch\.simuladores\.example\.com/);
});

test('validateLiveTargetProof aceita alvo remoto com prova aprovada', async () => {
  const calls: string[] = [];
  const result = await validateLiveTargetProof(`https://${DOMAIN}/`, makeAllowlist(), {
    verifyProof: async (domain) => {
      calls.push(domain);
      return domain === DOMAIN;
    },
  });

  assert.equal(result.ok, true);
  assert.deepEqual(calls, [DOMAIN]);
  assert.deepEqual(result.verifiedDomains, [DOMAIN]);
  assert.equal(result.baseUrl, `https://${DOMAIN}/`);
  assert.deepEqual(result.routes.map((route) => route.path), ['/games/2d/exemplo/']);
  assert.deepEqual(result.errors, []);
});

test('validateLiveTargetProof exige prova de cada host de rota e fecha em falha do verificador', async () => {
  const calls: string[] = [];
  const multiHost = makeAllowlist({
    hosts: [DOMAIN, OTHER_DOMAIN],
    routes: [
      { id: 'rota-a', name: 'Rota A', path: '/a/', host: OTHER_DOMAIN },
      { id: 'rota-b', name: 'Rota B', path: '/b/' },
      { id: 'rota-c', name: 'Rota C', path: '/c/', host: OTHER_DOMAIN },
    ],
  });
  const partial = await validateLiveTargetProof(`https://${DOMAIN}/`, multiHost, {
    verifyProof: async (domain) => {
      calls.push(domain);
      return domain === DOMAIN;
    },
  });

  assert.equal(partial.ok, false);
  assert.deepEqual(calls, [OTHER_DOMAIN, DOMAIN]);
  assert.match(partial.errors.join(' '), /outro\.example\.com/);
  assert.deepEqual(partial.verifiedDomains, [DOMAIN]);

  const throwing = await validateLiveTargetProof(`https://${DOMAIN}/`, makeAllowlist(), {
    verifyProof: async () => {
      throw new Error('DNS indisponivel');
    },
  });
  assert.equal(throwing.ok, false);
  assert.match(throwing.errors.join(' '), /prova de dom[ií]nio/i);
  assert.deepEqual(throwing.verifiedDomains, []);
});

test('validateLiveTargetProof libera loopback local sem consultar prova publica', async () => {
  let calls = 0;
  const local = makeAllowlist({
    hosts: ['127.0.0.1'],
    routes: [{ id: 'local', name: 'Local', path: '/local/' }],
  });
  const result = await validateLiveTargetProof('http://127.0.0.1:4180/', local, {
    allowLocalHttp: true,
    verifyProof: async () => {
      calls += 1;
      return false;
    },
  });

  assert.equal(result.ok, true);
  assert.equal(calls, 0);
  assert.deepEqual(result.verifiedDomains, []);
});

test('validateLiveTargetProof nao consulta prova quando a validacao estrutural falha', async () => {
  let calls = 0;
  const result = await validateLiveTargetProof('https://outro.example.com/', makeAllowlist(), {
    verifyProof: async () => {
      calls += 1;
      return true;
    },
  });

  assert.equal(result.ok, false);
  assert.equal(calls, 0);
  assert.deepEqual(result.verifiedDomains, []);
});

test('validate:config --mode live reprova alvos sem prova aprovada', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'simuwatch-proof-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const allowlistFile = path.join(root, 'allowlist.json');
  fs.writeFileSync(allowlistFile, JSON.stringify(makeAllowlist(), null, 2));

  let stdout = '';
  let stderr = '';
  const rejected = await runValidateConfig(['--mode', 'live'], {
    baseUrl: `https://${DOMAIN}/`,
    allowlistPath: allowlistFile,
    allowLocalHttp: false,
    verifyProof: async () => false,
    stdout: (text) => {
      stdout += text;
    },
    stderr: (text) => {
      stderr += text;
    },
  });

  assert.equal(rejected, 1);
  assert.equal(stdout, '');
  assert.match(stderr, /prova de dom[ií]nio/i);
  assert.match(stderr, /simuladores\.example\.com/);

  stdout = '';
  stderr = '';
  const approved = await runValidateConfig(['--mode', 'live'], {
    baseUrl: `https://${DOMAIN}/`,
    allowlistPath: allowlistFile,
    allowLocalHttp: false,
    verifyProof: async (domain) => domain === DOMAIN,
    stdout: (text) => {
      stdout += text;
    },
    stderr: (text) => {
      stderr += text;
    },
  });

  assert.equal(approved, 0);
  assert.equal(stderr, '');
  const payload = JSON.parse(stdout);
  assert.equal(payload.ok, true);
  assert.equal(payload.mode, 'live');
  assert.equal(payload.host, DOMAIN);
  assert.deepEqual(payload.proof, [DOMAIN]);
});
