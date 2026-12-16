import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DOMAIN_PROOF_PATH,
  DOMAIN_PROOF_TXT_PREFIX,
  domainProofToken,
  verifyDomainProof,
} from '../../lib/domain-proof.js';
import {
  ONBOARDING_PROOF_PATH,
  ONBOARDING_PROOF_TXT_PREFIX,
  buildAllowlistConfig,
  createOnboardingFlow,
  onboardingProofToken,
  parseConfigUrl,
  proofInstructions,
  verifyDomainProofPublic,
} from '../../../dashboard/src/onboarding.js';

const DOMAIN = 'simulador.example.com';
const URL_APP = `https://${DOMAIN}/jogos/arena/`;
const TOKEN = domainProofToken(DOMAIN);

function approvedVerifier() {
  return (domain: string) => verifyDomainProof(domain, {
    resolveTxt: async () => [[domainProofToken(domain)]],
    fetchImpl: async () => new Response('', { status: 404 }),
  });
}

function rejectedVerifier() {
  return (domain: string) => verifyDomainProof(domain, {
    resolveTxt: async () => {
      throw new Error('ENOTFOUND');
    },
    fetchImpl: async () => new Response('', { status: 404 }),
  });
}

function input(overrides: Record<string, unknown> = {}): any {
  return {
    name: 'Arena Sumô 2D',
    url: URL_APP,
    criticality: 'alta',
    requireCanvas: true,
    requireIframe: false,
    startButtonText: 'Iniciar',
    key: 'ArrowUp',
    ...overrides,
  };
}

test('instrucoes de prova do onboarding seguem o mesmo contrato do runner', () => {
  assert.equal(ONBOARDING_PROOF_TXT_PREFIX, DOMAIN_PROOF_TXT_PREFIX);
  assert.equal(ONBOARDING_PROOF_PATH, DOMAIN_PROOF_PATH);
  assert.equal(onboardingProofToken(DOMAIN), TOKEN);

  assert.deepEqual(proofInstructions(DOMAIN), {
    domain: DOMAIN,
    token: TOKEN,
    txtName: `${DOMAIN_PROOF_TXT_PREFIX}.${DOMAIN}`,
    txtValue: TOKEN,
    fileUrl: `https://${DOMAIN}${DOMAIN_PROOF_PATH}`,
    fileContent: TOKEN,
  });
});

test('assistente exige prova aprovada antes de gerar a allowlist', async () => {
  let builds = 0;
  const flow = createOnboardingFlow({
    verifyProof: approvedVerifier(),
    buildAllowlist: (draft) => {
      builds += 1;
      return buildAllowlistConfig(draft);
    },
  });

  const domainStep = flow.submitInput(input());
  assert.equal(domainStep.step, 'proof');
  assert.equal(domainStep.domain, DOMAIN);
  assert.equal(domainStep.allowlist, null);
  assert.equal(domainStep.instructions?.txtName, `_simuwatch.${DOMAIN}`);
  assert.equal(domainStep.instructions?.fileUrl, `https://${DOMAIN}${DOMAIN_PROOF_PATH}`);
  assert.equal(builds, 0);

  const withoutProof = flow.generateAllowlist();
  assert.equal(withoutProof.allowlist, null);
  assert.equal(withoutProof.step, 'proof');
  assert.match(withoutProof.errors.join(' '), /prova de dom[ií]nio/i);
  assert.equal(builds, 0);

  const verified = await flow.verifyProof();
  assert.equal(verified.step, 'allowlist');
  assert.equal(verified.proof?.domain, DOMAIN);
  assert.equal(verified.errors.length, 0);
  assert.equal(builds, 1);

  const allowlist = verified.allowlist as any;
  assert.equal(allowlist.schemaVersion, 1);
  assert.deepEqual(allowlist.hosts, [DOMAIN]);
  assert.equal(allowlist.routes.length, 1);
  assert.equal(allowlist.routes[0].id, 'arena-sumo-2d');
  assert.equal(allowlist.routes[0].name, 'Arena Sumô 2D');
  assert.equal(allowlist.routes[0].path, '/jogos/arena/');
  assert.equal(allowlist.routes[0].requireCanvas, true);
  assert.equal(allowlist.routes[0].requireIframe, false);
  assert.equal(allowlist.routes[0].criticality, 'alta');
  assert.deepEqual(allowlist.routes[0].actions, [{ type: 'key', value: 'ArrowUp' }]);
});

test('sem prova aprovada nenhuma allowlist e gerada e o gerador nao e chamado', async () => {
  let builds = 0;
  const flow = createOnboardingFlow({
    verifyProof: rejectedVerifier(),
    buildAllowlist: (draft) => {
      builds += 1;
      return buildAllowlistConfig(draft);
    },
  });

  flow.submitInput(input());
  const result = await flow.verifyProof();

  assert.equal(result.step, 'proof');
  assert.equal(result.proof, null);
  assert.equal(result.allowlist, null);
  assert.match(result.errors.join(' '), /prova de dom[ií]nio/i);
  assert.equal(builds, 0);

  const direct = flow.generateAllowlist();
  assert.equal(direct.allowlist, null);
  assert.equal(builds, 0);
});

test('verificador customizado e chamado com o dominio normalizado e falha explicita mantem o gate', async () => {
  const calls: string[] = [];
  const flow = createOnboardingFlow({
    verifyProof: async (domain) => {
      calls.push(domain);
      return false;
    },
  });
  flow.submitInput(input({ url: `https://${DOMAIN}/` }));
  await flow.verifyProof();
  assert.deepEqual(calls, [DOMAIN]);
  assert.equal(flow.getState().allowlist, null);

  const throwing = createOnboardingFlow({
    verifyProof: async () => {
      throw new Error('rede indisponivel');
    },
  });
  throwing.submitInput(input());
  const result = await throwing.verifyProof();
  assert.equal(result.allowlist, null);
  assert.match(result.errors.join(' '), /prova de dom[ií]nio/i);
});

test('trocar a URL depois de verificado limpa a prova e volta ao passo de prova', async () => {
  const flow = createOnboardingFlow({ verifyProof: approvedVerifier() });
  flow.submitInput(input());
  await flow.verifyProof();
  assert.notEqual(flow.getState().allowlist, null);

  const changed = flow.submitInput(input({ url: 'https://outro.example.com/jogo/' }));
  assert.equal(changed.domain, 'outro.example.com');
  assert.equal(changed.step, 'proof');
  assert.equal(changed.proof, null);
  assert.equal(changed.allowlist, null);
  assert.equal(changed.instructions?.txtName, '_simuwatch.outro.example.com');
  assert.equal(flow.generateAllowlist().allowlist, null);
});

test('assistente rejeita URL insegura e campos invalidos sem gerar configuracao', async () => {
  let verifierCalls = 0;
  const flow = createOnboardingFlow({
    verifyProof: async () => {
      verifierCalls += 1;
      return true;
    },
  });

  const httpOnly = flow.submitInput(input({ url: 'http://example.com/jogo/' }));
  assert.equal(httpOnly.step, 'domain');
  assert.equal(httpOnly.allowlist, null);
  assert.match(httpOnly.errors.join(' '), /HTTPS/);

  const badName = flow.submitInput(input({ name: '   ' }));
  assert.equal(badName.allowlist, null);
  assert.match(badName.errors.join(' '), /nome/i);

  const badCriticality = flow.submitInput(input({ criticality: 'urgente' }));
  assert.equal(badCriticality.allowlist, null);
  assert.match(badCriticality.errors.join(' '), /criticidade/i);

  const verifyWithoutDomain = await flow.verifyProof();
  assert.equal(verifyWithoutDomain.allowlist, null);
  assert.equal(verifierCalls, 0);
});

test('verificador publico do navegador aceita TXT via DoH e arquivo HTTPS', async () => {
  const dohCalls: string[] = [];
  const txtOk = await verifyDomainProofPublic(DOMAIN, {
    fetchImpl: async (input) => {
      dohCalls.push(String(input));
      return new Response(JSON.stringify({
        Answer: [{ type: 16, data: JSON.stringify(TOKEN) }],
      }), { status: 200, headers: { 'content-type': 'application/dns-json' } });
    },
  });
  assert.equal(txtOk, true);
  assert.match(dohCalls[0], /cloudflare-dns\.com\/dns-query\?name=_simuwatch\.simulador\.example\.com&type=TXT/);

  const fileCalls: string[] = [];
  const fileOk = await verifyDomainProofPublic(DOMAIN, {
    fetchImpl: async (input) => {
      const url = String(input);
      fileCalls.push(url);
      if (url.startsWith('https://cloudflare-dns.com/')) throw new Error('DoH bloqueado');
      return new Response(`${TOKEN}\n`, { status: 200 });
    },
  });
  assert.equal(fileOk, true);
  assert.equal(fileCalls.some((url) => url === `https://${DOMAIN}${ONBOARDING_PROOF_PATH}`), true);

  const absent = await verifyDomainProofPublic(DOMAIN, {
    fetchImpl: async () => new Response('ausente', { status: 404 }),
  });
  assert.equal(absent, false);
});

test('parseConfigUrl e buildAllowlistConfig continuam aceitando o contrato existente', () => {
  const parsed = parseConfigUrl('https://meu-site.com/simulador/');
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.target.host, 'meu-site.com');
  const json = buildAllowlistConfig({
    name: 'Meu Simulador 2D',
    target: parsed.target,
    criticality: 'media',
    requireCanvas: true,
    requireIframe: false,
    startButtonText: '',
    key: '',
  });
  assert.equal((json as any).routes[0].id, 'meu-simulador-2d');
  assert.equal((json as any).routes[0].startButtonText, undefined);
  assert.equal((json as any).routes[0].actions, undefined);
});
