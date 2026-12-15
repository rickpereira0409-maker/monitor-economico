import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { buildDigest } from '../src/alerts/engine.js';

const NOW = new Date('2026-12-14T12:00:00Z');
const noticia = (db, i, url, source) => db.prepare(`INSERT INTO news (key, norm_title, url, source, title, summary, published_at, first_seen_at, last_seen_at, content_hash, relevance, level, direction, topics, analysis)
  VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, ?, 80, 'alta', 'incerto', '[]', '{}')`).run(`k${i}`, `n${i}`, url, source, `Título ${i} da notícia`, NOW.toISOString(), NOW.toISOString(), NOW.toISOString(), `h${i}`);

test('resumo diário: notícia com título e fonte legíveis, sem link longo de redirecionamento', () => {
  const db = openDb(':memory:');
  noticia(db, 1, 'https://news.google.com/rss/articles/CBMi' + 'A'.repeat(300) + '?oc=5', 'InfoMoney');
  noticia(db, 2, 'https://www.g1.globo.com/economia/noticia/x.html', 'G1');
  noticia(db, 3, 'texto-que-nao-e-url', 'Fonte X');
  const txt = buildDigest(db, NOW, 'daily');
  assert.match(txt, /• Título 1 da notícia — InfoMoney\n/);
  assert.match(txt, /• Título 2 da notícia — G1 \(g1\.globo\.com\)/);
  assert.match(txt, /• Título 3 da notícia — Fonte X\n/);
  assert.equal(/https?:\/\//.test(txt), false, 'nenhum endereço cru no resumo enviado por notificação');
  assert.equal(txt.length < 1500, true);
});
