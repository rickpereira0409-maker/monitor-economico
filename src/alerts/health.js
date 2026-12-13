// Saúde das fontes: avisa uma única vez quando uma fonte falha várias coletas seguidas e outra quando ela volta.
// Não repete o aviso a cada coleta: a chave de deduplicação inclui o último sucesso (um aviso por sequência de falhas).
import { jobStatus } from '../scheduler.js';
import { createAlert } from './engine.js';
import { fmtSP } from '../lib/time.js';

export const LIMITE_FALHAS = 3;

export function evaluateSourceHealth(db, jobs, now = new Date(), limite = LIMITE_FALHAS) {
  let criados = 0;
  for (const s of jobStatus(db, jobs, now)) {
    const chave = `fonte:${s.name}:${s.lastOkAt || 'nunca'}`;
    if (s.consecutiveFailures >= limite) {
      const id = createAlert(db, {
        kind: 'fonte', dedupeKey: chave, severity: 'atencao', channels: ['inapp', 'ntfy'], now, link: '#/config',
        title: `Fonte com falha: ${s.label}`,
        body: `${s.consecutiveFailures} coletas seguidas falharam. Última coleta bem-sucedida: ${s.lastOkAt ? fmtSP(new Date(s.lastOkAt)) : 'nenhuma'} (horário de Brasília). Último erro: ${s.lastError || 'não informado'}. Os dados dessa área podem estar desatualizados. Este aviso não se repete enquanto a falha continuar.`,
      });
      if (id) criados++;
    } else if (s.consecutiveFailures === 0) {
      const falha = db.prepare("SELECT id FROM alerts WHERE kind = 'fonte' AND dedupe_key LIKE ? ORDER BY id DESC LIMIT 1").get(`fonte:${s.name}:%`);
      if (falha) {
        const id = createAlert(db, {
          kind: 'fonte', dedupeKey: `fonte-ok:${s.name}:${falha.id}`, severity: 'info', channels: ['inapp'], now, link: '#/config',
          title: `Fonte recuperada: ${s.label}`, body: `A coleta voltou a funcionar (último sucesso: ${s.lastOkAt ? fmtSP(new Date(s.lastOkAt)) : 'agora'}, horário de Brasília).`,
        });
        if (id) criados++;
      }
    }
  }
  return criados;
}
