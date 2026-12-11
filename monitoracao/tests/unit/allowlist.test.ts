import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateAllowlist, validateLiveTarget, validateRoutePath } from '../../lib/allowlist.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const configDir = path.resolve(here, '../../config');

const validAllowlist = {
  schemaVersion: 1,
  hosts: ['simuladores.example.com'],
  routes: [
    {
      id: 'simulador-exemplo',
      name: 'Simulador exemplo',
      path: '/games/2d/exemplo/',
    },
  ],
};

test('allowlist live aponta para as duas aplicacoes proprias e exige canvas', () => {
  const config = JSON.parse(fs.readFileSync(path.join(configDir, 'allowlist.json'), 'utf8'));
  assert.deepEqual(config.hosts, ['laas26.github.io', '127.0.0.1']);
  assert.deepEqual(config.routes.map((route: { id: string }) => route.id), [
    'arena-sumo',
    'robo-labirinto',
  ]);
  for (const route of config.routes) {
    assert.equal(route.requireCanvas, true);
    assert.equal(route.requireIframe, false);
    assert.ok(route.path.startsWith('/simuwatch/simuladores/'), route.path);
    assert.equal(route.host, undefined);
  }
  assert.equal(validateAllowlist(config, { requireRoutes: true }).ok, true);
  assert.equal(validateLiveTarget('https://laas26.github.io/', config).ok, true);
});

test('loopback HTTP so e aceito com liberacao explicita e continua preso na allowlist', () => {
  const config = JSON.parse(fs.readFileSync(path.join(configDir, 'allowlist.json'), 'utf8'));

  assert.equal(validateLiveTarget('http://127.0.0.1:4180/', config).ok, false);
  assert.equal(validateLiveTarget('http://127.0.0.1:4180/', config, { allowLocalHttp: true }).ok, true);

  // A liberacao local nao afrouxa o alvo remoto nem o cadastro de hosts.
  assert.equal(validateLiveTarget('http://simuladores.example.com/', validAllowlist, { allowLocalHttp: true }).ok, false);
  assert.equal(validateLiveTarget('http://127.0.0.1:4180/', {
    schemaVersion: 1,
    hosts: ['laas26.github.io'],
    routes: config.routes,
  }, { allowLocalHttp: true }).ok, false);
  assert.equal(validateLiveTarget('https://laas26.github.io/simuwatch/', config, { allowLocalHttp: true }).ok, false);
});

test('modelo de allowlist live usa host reservado e não habilita produção', () => {
  const example = JSON.parse(fs.readFileSync(path.join(configDir, 'allowlist.example.json'), 'utf8'));
  assert.equal(validateAllowlist(example, { requireRoutes: true }).ok, true);
  assert.deepEqual(example.hosts, ['simuladores.example.com']);
});

test('rejeita HTTP, host fora da allowlist e credenciais', () => {
  assert.equal(validateLiveTarget('http://simuladores.example.com/', validAllowlist).ok, false);
  assert.equal(validateLiveTarget('https://outro.example.com/', validAllowlist).ok, false);
  assert.equal(validateLiveTarget('https://user:pass@simuladores.example.com/', validAllowlist).ok, false);
});

test('rejeita caminho adicional na base URL', () => {
  const result = validateLiveTarget('https://simuladores.example.com/prefixo/', validAllowlist);
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /sem caminho adicional/);
});

test('aceita host HTTPS autorizado com rotas', () => {
  const result = validateLiveTarget('https://simuladores.example.com/', validAllowlist);
  assert.equal(result.ok, true);
  assert.equal(result.host, 'simuladores.example.com');
  assert.equal(result.routes.length, 1);
});

test('valida ações permitidas para o canvas e rejeita comandos inválidos', () => {
  const interactive = {
    ...validAllowlist,
    routes: [{
      ...validAllowlist.routes[0],
      startButtonText: 'Jogar',
      requireCanvas: true,
      actions: [{ type: 'key', value: 'ArrowUp' }, { type: 'click', x: 20 }],
    }],
  };
  assert.equal(validateAllowlist(interactive).ok, true);
  assert.equal(validateAllowlist({
    ...interactive,
    routes: [{ ...interactive.routes[0], actions: [{ type: 'key', value: 'Control+Alt+Delete' }] }],
  }).ok, false);
});

test('requireIframe é opcional, booleano e ausente mantém o padrão compatível', () => {
  assert.equal(validateAllowlist(validAllowlist).ok, true);
  assert.equal(validateAllowlist({
    ...validAllowlist,
    routes: [{ ...validAllowlist.routes[0], requireIframe: false }],
  }).ok, true);
  assert.equal(validateAllowlist({
    ...validAllowlist,
    routes: [{ ...validAllowlist.routes[0], requireIframe: 'false' }],
  }).ok, false);
});

test('criticality é opcional e restrita a alta, media ou baixa', () => {
  assert.equal(validateAllowlist({
    ...validAllowlist,
    routes: [{ ...validAllowlist.routes[0], criticality: 'alta' }],
  }).ok, true);
  assert.equal(validateAllowlist({
    ...validAllowlist,
    routes: [{ ...validAllowlist.routes[0], criticality: 'urgente' }],
  }).ok, false);
  assert.equal(validateAllowlist({
    ...validAllowlist,
    routes: [{ ...validAllowlist.routes[0], criticality: 3 }],
  }).ok, false);
});

test('allowlist mock declara criticality alta para o cenário local', () => {
  const config = JSON.parse(fs.readFileSync(path.join(configDir, 'mock-allowlist.json'), 'utf8'));
  assert.equal(validateAllowlist(config).ok, true);
  assert.equal(config.routes[0].criticality, 'alta');
});

test('rejeita rota com travessia, query ou duplicidade', () => {
  assert.match(validateRoutePath('/games/../admin/') ?? '', /travessia/);
  assert.match(validateRoutePath('/games/x/?token=1') ?? '', /query/);
  const duplicate = {
    ...validAllowlist,
    routes: [
      validAllowlist.routes[0],
      { ...validAllowlist.routes[0], id: 'outro-id' },
    ],
  };
  assert.equal(validateAllowlist(duplicate).ok, false);
});

test('allowlist vazia bloqueia live', () => {
  const result = validateLiveTarget('https://simuladores.example.com/', {
    schemaVersion: 1,
    hosts: ['simuladores.example.com'],
    routes: [],
  });
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /Nenhuma rota autorizada/);
});
