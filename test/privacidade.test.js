import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, setPrefs } from '../src/db.js';
import { buildSiteData, publicPrefs } from '../src/services/site.js';
import { createAlert } from '../src/alerts/engine.js';

const NOW = new Date('2026-12-13T15:00:00Z');
const SEGREDOS = ['financeiro@empresa.example', '987654321', 'topico-secreto-ntfy', 'SENHA-DO-SMTP', 'bot123:ABC-token'];

function todos(dir) {
  const out = [];
  for (const nome of readdirSync(dir)) { const p = join(dir, nome); if (statSync(p).isDirectory()) out.push(...todos(p)); else out.push(p); }
  return out;
}

test('publicPrefs remove contato e credenciais, mantendo o que o painel mostra', () => {
  const p = publicPrefs({ delivery: { startHour: 7 }, channels: { email: { enabled: true, to: SEGREDOS[0] }, telegram: { enabled: true, chatId: SEGREDOS[1] }, ntfy: { enabled: true, topic: SEGREDOS[2], server: 'https://ntfy.sh' } }, digest: { daily: { enabled: true, hour: 8, channels: ['inapp'] } }, profile: { regime: 'Lucro Real' } });
  assert.deepEqual(p.channels, { email: { enabled: true }, telegram: { enabled: true }, ntfy: { enabled: true } });
  assert.equal(p.delivery.startHour, 7); assert.equal(p.profile.regime, 'Lucro Real'); assert.deepEqual(p.digest.daily.channels, ['inapp']);
  assert.deepEqual(publicPrefs([{ to: 'x', a: 1 }]), [{ a: 1 }]); assert.equal(publicPrefs(5), 5);
});

test('JSONs do site público não contêm e-mail, chat, tópico do ntfy nem credenciais', () => {
  const db = openDb(':memory:');
  setPrefs(db, { channels: { email: { enabled: true, to: SEGREDOS[0] }, telegram: { enabled: true, chatId: SEGREDOS[1] }, ntfy: { enabled: true, topic: SEGREDOS[2] } }, smtp: { password: SEGREDOS[3] }, bot: { token: SEGREDOS[4] } });
  createAlert(db, { kind: 'cambio', dedupeKey: 'k1', title: 'USD acima de 6', body: 'Comercial: R$ 6,01. Fonte: AwesomeAPI.', link: '#/moedas', channels: ['inapp', 'ntfy'], now: NOW });
  const dir = mkdtempSync(join(tmpdir(), 'site-'));
  buildSiteData(db, dir, { jobs: [], channels: { email: false, telegram: false, ntfy: true }, now: NOW });
  const arquivos = todos(dir);
  assert.ok(arquivos.length > 5);
  for (const f of arquivos) {
    const txt = readFileSync(f, 'utf8');
    for (const seg of SEGREDOS) assert.equal(txt.includes(seg), false, `${f} expõe ${seg}`);
    assert.equal(/[\w.+-]+@[\w-]+\.[\w.-]+/.test(txt), false, `${f} contém algo parecido com e-mail`);
    assert.equal(/\.db|\.env|sqlite/i.test(f), false, 'banco ou .env no site');
  }
  const prefs = JSON.parse(readFileSync(join(dir, 'prefs.json'), 'utf8'));
  assert.equal(prefs.channels.email.enabled, true); assert.equal('to' in prefs.channels.email, false);
});

test('"Minhas operações" é só do navegador: nada em src/ ou scripts/ lê, grava ou publica esses registros', () => {
  const lista = (d) => readdirSync(d, { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => join(d, f));
  for (const f of [...lista(fileURLToPath(new URL('../src', import.meta.url))), ...lista(fileURLToPath(new URL('../scripts', import.meta.url)))]) {
    const txt = readFileSync(f, 'utf8');
    assert.equal(/operacoes\.js|rp\.operacoes|monitor\.ops/.test(txt), false, `${f} não deve tocar nos registros privados`);
  }
});
