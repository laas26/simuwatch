import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DOMAIN_PROOF_PATH,
  DOMAIN_PROOF_TXT_PREFIX,
  domainProofToken,
  verifyDomainProof,
} from '../../lib/domain-proof.js';

const DOMAIN = 'simulador.example.com';
const TOKEN = domainProofToken(DOMAIN);

test('verifyDomainProof aceita registro DNS TXT presente', async () => {
  const queried: string[] = [];
  const result = await verifyDomainProof('Simulador.Example.COM.', {
    resolveTxt: async (name) => {
      queried.push(name);
      return [[TOKEN]];
    },
    fetchImpl: async () => {
      throw new Error('fetch nao deveria ser chamado quando o TXT ja comprova');
    },
  });

  assert.equal(result, true);
  assert.deepEqual(queried, [`${DOMAIN_PROOF_TXT_PREFIX}.${DOMAIN}`]);
});

test('verifyDomainProof concatena partes do TXT e rejeita token de outro dominio', async () => {
  const chunked = await verifyDomainProof(DOMAIN, {
    resolveTxt: async () => [['simuwatch-verify=', DOMAIN]],
    fetchImpl: async () => new Response('', { status: 404 }),
  });
  assert.equal(chunked, true);

  let fetched = false;
  const foreign = await verifyDomainProof(DOMAIN, {
    resolveTxt: async () => [[domainProofToken('outro.example.com')]],
    fetchImpl: async () => {
      fetched = true;
      return new Response('', { status: 404 });
    },
  });
  assert.equal(foreign, false);
  assert.equal(fetched, true);
});

test('verifyDomainProof aceita arquivo de verificacao HTTPS no dominio', async () => {
  const requests: Array<{ url: string; init: RequestInit | undefined }> = [];
  const result = await verifyDomainProof(DOMAIN, {
    resolveTxt: async () => {
      throw new Error('ENOTFOUND');
    },
    fetchImpl: async (input, init) => {
      requests.push({ url: String(input), init });
      return new Response(`${TOKEN}\n`, { status: 200 });
    },
  });

  assert.equal(result, true);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, `https://${DOMAIN}${DOMAIN_PROOF_PATH}`);
  assert.equal(requests[0].init?.method, 'GET');
  assert.equal(requests[0].init?.redirect, 'error');
});

test('verifyDomainProof retorna false quando TXT e arquivo estao ausentes ou invalidos', async () => {
  const absent = await verifyDomainProof(DOMAIN, {
    resolveTxt: async () => {
      throw new Error('ENOTFOUND');
    },
    fetchImpl: async () => new Response('not found', { status: 404 }),
  });
  assert.equal(absent, false);

  const wrongContent = await verifyDomainProof(DOMAIN, {
    resolveTxt: async () => [],
    fetchImpl: async () => new Response('simuwatch-verify=outro.example.com', { status: 200 }),
  });
  assert.equal(wrongContent, false);

  const fetchFailure = await verifyDomainProof(DOMAIN, {
    resolveTxt: async () => [],
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED');
    },
  });
  assert.equal(fetchFailure, false);
});

test('verifyDomainProof rejeita dominio invalido sem fazer rede', async () => {
  let called = false;
  const spyOptions = {
    resolveTxt: async () => {
      called = true;
      return [];
    },
    fetchImpl: async () => {
      called = true;
      return new Response('', { status: 200 });
    },
  };

  for (const invalid of ['', 'https://example.com/', 'example.com/path', 'user@example.com', 'example.com:443', 'exa mple.com', '-bad.example.com']) {
    assert.equal(await verifyDomainProof(invalid, spyOptions), false, invalid);
  }
  assert.equal(called, false);
});
