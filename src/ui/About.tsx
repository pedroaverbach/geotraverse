import policy from '../../data/policy/land-policy.json';
import { isPlayable } from '../engine/questions';
import { TopBar } from './common';
import { useApp } from './context';

export function About() {
  const { data } = useApp();
  const g = data.graph;
  const now = new Date();
  const published = data.questions.filter((q) => isPlayable(q, now));
  const byMode = (m: string) => published.filter((q) => q.mode === m).length;
  return (
    <div className="app">
      <TopBar title="Dados e política cartográfica" />
      <main className="page stack prose">
        <section className="card" style={{ padding: '1rem' }}>
          <h2 className="eyebrow">Política de fronteiras {policy.policyVersion}</h2>
          <p>Base: {policy.dataset.name}, versão {policy.dataset.version}, escala {policy.dataset.scale}. {policy.dataset.license}. Ponto de vista adotado: <b>visão oficial do Brasil</b>.</p>
          <ul>{policy.rules.map((r, i) => <li key={i}>{r}</li>)}</ul>
          <h3 className="eyebrow">Ajustes ao dataset</h3>
          <ul>
            {Object.entries(policy.unitJurisdictionOverrides).map(([k, v]) => <li key={k}><b>{k}</b>: {v.reason}</li>)}
            {policy.gapFills.map((gf) => <li key={gf.id}><b>{gf.label}</b>: {gf.reason}</li>)}
            {policy.internalLinks.map((l) => <li key={l.id}><b>{l.label}</b>: {l.reason}</li>)}
            {policy.manualEdges.map((e) => <li key={e.label}><b>{e.label}</b>: {e.reason}</li>)}
            {Object.entries(policy.excludedUnits).map(([k, v]) => <li key={k}>{v}</li>)}
          </ul>
          <p className="small muted">Grafo {g.version}: {g.data.jurisdictions.length} jurisdições, {g.data.clusters.length} componentes territoriais e {g.data.edges.length} fronteiras.</p>
        </section>
        <section className="card" style={{ padding: '1rem' }}>
          <h2 className="eyebrow">Banco de conteúdo</h2>
          <p>Perguntas publicadas e verificadas: {published.length} (geografia física {byMode('physical_geography')}, geopolítica {byMode('geopolitics')}, história {byMode('history')}). Cada pergunta tem ao menos uma fonte consultada, com data de acesso. Itens voláteis saem da seleção quando a revisão vence (30 dias para fatos voláteis e 365 para os de revisão periódica).</p>
          <p>Rotas costeiras: {data.routes.length}, extraídas do litoral dos polígonos do Natural Earth. Fozes e bocas de laguna de até 6 km são fechadas por linha reta, e ilhas não contam.</p>
          <p>Catálogo de busca: {data.entities.length} entidades. Os acidentes físicos vêm do Natural Earth; conflitos, tratados e organizações foram curados com fontes.</p>
        </section>
        <section className="card" style={{ padding: '1rem' }}>
          <h2 className="eyebrow">Privacidade</h2>
          <p>Sem contas, sem telemetria e sem chamadas a serviços externos durante o jogo. O progresso fica no armazenamento local deste aparelho. Os links de fonte abrem sites externos só quando você clica.</p>
        </section>
      </main>
    </div>
  );
}
