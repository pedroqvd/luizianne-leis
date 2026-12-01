/**
 * Ficha de Viagem A4 do município — abre janela imprimível (PDF) em 2 modos:
 *  - interna: com notas reservadas, pendências e entraves (uso exclusivo do gabinete)
 *  - institucional: versão limpa, sem nada sigiloso
 */
import { formatCompactBRL, formatDateBR } from '@/lib/utils';

export type DossierMode = 'interna' | 'institucional';

const esc = (s: unknown) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const STAGE: Record<string, string> = {
  aguardando_plano: 'Aguardando plano',
  em_licitacao: 'Em licitação',
  em_execucao: 'Em execução',
  entregue_inaugurado: 'Entregue',
  travado_pendencia: 'Com entrave',
};

const CLOSED = ['resolvido', 'atendida', 'arquivado', 'arquivada'];

export function openTravelDossier(mode: DossierMode, mun: any, dossier: any) {
  const internal = mode === 'interna';
  const pref = dossier?.bloco_prefeitura;
  const inst = dossier?.bloco_instituicoes;
  const stk = pref?.stakeholder;
  const insts: any[] = inst?.stakeholders ?? [];

  const allPresences: any[] = [...(pref?.presences ?? []), ...(inst?.presences ?? [])]
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 8);
  const allDemands: any[] = [...(pref?.demands ?? []), ...(inst?.demands ?? [])];
  const openDemands = allDemands.filter((d) => !CLOSED.includes(d.status));
  const allEmendas: any[] = [...(pref?.emendas ?? []), ...(inst?.emendas ?? [])];

  const section = (title: string, body: string) =>
    body ? `<h2>${esc(title)}</h2>${body}` : '';

  const presHtml = allPresences.length
    ? `<ul>${allPresences
        .map((p) => {
          const names = (p.attendees ?? [])
            .map((a: any) => a.name)
            .filter(Boolean)
            .slice(0, 4)
            .join(', ');
          return `<li><b>${esc(formatDateBR(p.date))}</b> — ${esc(p.title || p.pauta || 'Atendimento')}${names ? ` <span class="muted">(${esc(names)})</span>` : ''}</li>`;
        })
        .join('')}</ul>`
    : '';

  const demandsHtml = openDemands.length
    ? `<ul>${openDemands
        .slice(0, 10)
        .map(
          (d) =>
            `<li>${esc(d.title)}${internal ? ` <span class="muted">· ${esc(d.status)}${d.urgency === 'urgente' ? ' · URGENTE' : ''}</span>` : ''}${d.estimated_value ? ` <span class="muted">· ${esc(formatCompactBRL(d.estimated_value))}</span>` : ''}</li>`,
        )
        .join('')}</ul>`
    : '';

  const emendasHtml = allEmendas.length
    ? `<ul>${allEmendas
        .slice(0, 10)
        .map(
          (e) =>
            `<li>${esc(e.ano)} · ${esc(e.codigo_emenda || e.numero_emenda || '')} — ${esc(formatCompactBRL(e.valor_pago))} pagos${e.execution_stage ? ` <span class="muted">· ${esc(STAGE[e.execution_stage] ?? e.execution_stage)}</span>` : ''}${internal && e.bottleneck_reason ? ` <span class="warn">· Entrave: ${esc(e.bottleneck_reason)}</span>` : ''}</li>`,
        )
        .join('')}</ul>`
    : '';

  const instHtml = insts.length
    ? `<ul>${insts
        .map(
          (i) =>
            `<li><b>${esc(i.short_name || i.name)}</b>${i.leader_name ? ` — ${esc(i.leader_name)}` : ''}${i.public_notes ? `<br/><span class="muted">${esc(i.public_notes)}</span>` : ''}</li>`,
        )
        .join('')}</ul>`
    : '';

  let internalHtml = '';
  if (internal) {
    const conf: string[] = [];
    if (stk?.confidential_notes) conf.push(`<li><b>Prefeitura:</b> ${esc(stk.confidential_notes)}</li>`);
    for (const i of insts)
      if (i.confidential_notes)
        conf.push(`<li><b>${esc(i.short_name || i.name)}:</b> ${esc(i.confidential_notes)}</li>`);
    for (const d of allDemands)
      if (d.confidential_notes) conf.push(`<li><b>${esc(d.title)}:</b> ${esc(d.confidential_notes)}</li>`);

    const pend = openDemands.filter(
      (d) => d.status === 'aguardando' || d.urgency === 'urgente' || d.urgency === 'alta',
    );
    internalHtml =
      section('Pendências de retorno', pend.length ? `<ul>${pend.map((d) => `<li>${esc(d.title)} <span class="muted">· ${esc(d.status)}</span></li>`).join('')}</ul>` : '') +
      section('Notas reservadas', conf.length ? `<ul>${conf.join('')}</ul>` : '');
  }

  const rel = (mun.relationship_status ?? '').replace(/_/g, ' ');
  const win = window.open('', '_blank', 'width=860,height=940');
  if (!win) return;
  win.document.write(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"/>
<title>Ficha de Viagem — ${esc(mun.name)}</title>
<style>
@page{size:A4;margin:16mm}
body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#0f172a;font-size:11.5pt;line-height:1.5;max-width:740px;margin:20px auto;padding:0 14px}
.toolbar{display:flex;justify-content:flex-end;gap:8px;margin-bottom:14px}
.btn{padding:7px 13px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;font-size:12px;font-weight:600;cursor:pointer}
.btn.p{background:#7c3aed;border-color:#7c3aed;color:#fff}
header{border-bottom:2px solid #7c3aed;padding-bottom:10px;margin-bottom:14px;display:flex;justify-content:space-between;align-items:flex-end}
h1{margin:0;font-size:20pt}
.tag{font-size:9pt;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${internal ? '#dc2626' : '#475569'}}
h2{font-size:10pt;letter-spacing:.08em;text-transform:uppercase;color:#7c3aed;margin:16px 0 4px;border-bottom:1px solid #e2e8f0;padding-bottom:2px}
ul{margin:4px 0;padding-left:18px}li{margin:2px 0}
.kpis{display:flex;gap:10px;margin:6px 0}
.kpi{flex:1;border:1px solid #e2e8f0;border-radius:8px;padding:6px 10px}
.kpi b{display:block;font-size:14pt}.kpi span{font-size:8.5pt;color:#64748b}
.muted{color:#64748b;font-size:10pt}.warn{color:#b45309;font-size:10pt}
footer{margin-top:20px;font-size:8.5pt;color:#64748b;border-top:1px solid #e2e8f0;padding-top:6px}
@media print{.toolbar{display:none}body{margin:0;max-width:none}}
</style></head><body>
<div class="toolbar"><button class="btn" onclick="window.close()">Fechar</button><button class="btn p" onclick="window.print()">Imprimir / Salvar PDF</button></div>
<header><div><div class="tag">${internal ? 'Interna · Sigilosa' : 'Institucional'}</div><h1>${esc(mun.name)}</h1><div class="muted">${esc(mun.macro_region ?? '')} · ${Number(mun.population ?? 0).toLocaleString('pt-BR')} hab.</div></div>
<div class="muted" style="text-align:right">Senadora Luizianne Lins<br/>${esc(new Date().toLocaleDateString('pt-BR'))}</div></header>
<div class="kpis">
<div class="kpi"><b>${Number(mun.votes_senado_2026 ?? 0).toLocaleString('pt-BR')}</b><span>Votos Senado 2026${mun.pct_senado_2026 ? ` · ${esc(mun.pct_senado_2026)}%` : ''}${mun.rank_senado_2026 ? ` · ${esc(mun.rank_senado_2026)}º` : ''}</span></div>
<div class="kpi"><b>${Number(mun.votes_deputada_2022 ?? 0).toLocaleString('pt-BR')}</b><span>Dep. Federal 2022</span></div>
<div class="kpi"><b>${esc(formatCompactBRL(Number(mun.prefeitura_emendas_pago ?? 0) + Number(mun.institutions_emendas_pago ?? 0)))}</b><span>Emendas pagas</span></div>
</div>
${section('Prefeitura', `<p><b>${esc(mun.mayor_name ?? 'Não cadastrado')}</b>${mun.mayor_party ? ` (${esc(mun.mayor_party)})` : ''}${mun.vice_mayor_name ? ` · Vice: ${esc(mun.vice_mayor_name)}` : ''}${internal && rel ? ` · <span class="muted">${esc(rel)}</span>` : ''}</p>${stk?.public_notes ? `<p class="muted">${esc(stk.public_notes)}</p>` : ''}`)}
${section('Instituições e lideranças', instHtml)}
${section('Últimos encontros no gabinete', presHtml)}
${section('Pedidos em andamento', demandsHtml)}
${section('Emendas e entregas', emendasHtml)}
${internalHtml}
<footer>${internal ? 'DOCUMENTO INTERNO — não compartilhar.' : 'Gabinete da Senadora Luizianne Lins · REDE-CE'}</footer>
</body></html>`);
  win.document.close();
}
