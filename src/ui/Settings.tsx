import { useRef, useState } from 'react';
import type { Level } from '../engine/types';
import { exportBackup, importBackup, resetAll } from '../store/backup';
import type { Assistance, ModeKey } from '../store/db';
import { TopBar } from './common';
import { MODE_LABEL, useApp } from './context';

export function SettingsScreen() {
  const { settings, update } = useApp();
  const [msg, setMsg] = useState<{ kind: 'ok' | 'warn'; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const doExport = async () => {
    const b = await exportBackup();
    const blob = new Blob([JSON.stringify(b, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `geotraverse-backup-${b.exportedAt.slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    setMsg({ kind: 'ok', text: `Backup exportado: ${b.data.attempts.length} tentativas, ${b.data.concepts.length} conceitos.` });
  };
  const doImport = async (f: File) => {
    let raw: unknown;
    try {
      raw = JSON.parse(await f.text());
    } catch {
      setMsg({ kind: 'warn', text: 'O arquivo não é um JSON válido. Nada foi alterado.' });
      return;
    }
    const r = await importBackup(raw);
    if (r.ok) {
      setMsg({ kind: 'ok', text: `Backup importado: ${r.counts.attempts} tentativas, ${r.counts.concepts} conceitos. Recarregando…` });
      setTimeout(() => location.reload(), 1200);
    } else setMsg({ kind: 'warn', text: `${r.error} Nada foi alterado.` });
  };

  const modes: ModeKey[] = ['land', 'linear', 'physical_geography', 'geopolitics', 'history'];
  return (
    <div className="app">
      <TopBar title="Configurações e backup" />
      <main className="page stack">
        {msg && <p className={`banner${msg.kind === 'warn' ? ' warn' : ''}`} role="status">{msg.text}</p>}
        <section className="card filters">
          <label className="field">Assistência visual padrão
            <select value={settings.assistance} onChange={(e) => update({ assistance: e.target.value as Assistance })}>
              <option value="assisted">Assistido — contornos políticos nítidos</option>
              <option value="semi">Semiassistido — contornos discretos</option>
              <option value="hard">Difícil — sem fronteiras não selecionadas</option>
            </select>
          </label>
          <label className="field">Projeção inicial
            <select value={settings.projection} onChange={(e) => update({ projection: e.target.value as 'globe' | 'flat' })}>
              <option value="globe">Globo</option>
              <option value="flat">Mapa plano</option>
            </select>
          </label>
          <label className="field">Tema
            <select value={settings.theme} onChange={(e) => update({ theme: e.target.value as 'auto' | 'light' | 'dark' })}>
              <option value="auto">Seguir o sistema</option>
              <option value="light">Claro</option>
              <option value="dark">Escuro</option>
            </select>
          </label>
          <label className="field">Perguntas por rodada
            <input type="number" min={3} max={30} value={settings.questionsPerRound} onChange={(e) => update({ questionsPerRound: Math.max(3, Math.min(30, Number(e.target.value) || 8)) })} />
          </label>
          <label className="field row" style={{ alignItems: 'center' }}>
            <input type="checkbox" checked={settings.preferText} onChange={(e) => update({ preferText: e.target.checked })} style={{ width: 'auto', minHeight: 0 }} />
            Preferir modo textual nas perguntas com mapa opcional
          </label>
        </section>
        <p className="small muted">A assistência visual é independente do nível de dificuldade e não desconta pontos. O jogo registra o nível de assistência de cada partida para comparar resultados em condições equivalentes. A escolha feita durante a partida fica valendo para as seguintes.</p>

        <section className="card" style={{ padding: '1rem' }}>
          <h2 style={{ fontSize: '1.05rem' }}>Nível por tema</h2>
          <table className="matrix"><tbody>
            {modes.map((m) => (
              <tr key={m}>
                <td>{MODE_LABEL[m]}</td>
                <td>
                  <select value={settings.levelOverride[m] ?? 'auto'} onChange={(e) => update({ levelOverride: { ...settings.levelOverride, [m]: e.target.value === 'auto' ? null : (Number(e.target.value) as Level) } })}>
                    <option value="auto">Automático</option>
                    {[1, 2, 3, 4].map((l) => <option key={l} value={l}>{l}</option>)}
                  </select>
                </td>
              </tr>
            ))}
          </tbody></table>
        </section>

        <section className="card stack" style={{ padding: '1rem' }}>
          <h2 style={{ fontSize: '1.05rem' }}>Backup do progresso</h2>
          <p className="small muted">Seu progresso fica só neste aparelho. O backup leva tentativas, domínio por conceito, níveis e configurações. Para usar outro aparelho, exporte aqui e importe lá. A importação substitui o progresso atual; se o arquivo for inválido, nada muda.</p>
          <div className="row">
            <button type="button" className="btn btn-primary" onClick={() => void doExport()}>Exportar backup (JSON)</button>
            <button type="button" className="btn" onClick={() => fileRef.current?.click()}>Importar backup…</button>
            <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void doImport(f); e.target.value = ''; }} />
          </div>
        </section>

        <section className="card stack" style={{ padding: '1rem' }}>
          <h2 style={{ fontSize: '1.05rem' }}>Reiniciar progresso</h2>
          <p className="small muted">Apaga definitivamente tentativas, conceitos, níveis e configurações deste aparelho. Exporte um backup antes se quiser guardar. Para confirmar, digite APAGAR.</p>
          <div className="row">
            <input type="text" value={confirmReset} onChange={(e) => setConfirmReset(e.target.value)} aria-label="Digite APAGAR para confirmar" style={{ maxWidth: 200 }} />
            <button type="button" className="btn" disabled={confirmReset !== 'APAGAR'} onClick={() => void resetAll().then(() => location.reload())}>Apagar todo o progresso</button>
          </div>
        </section>
      </main>
    </div>
  );
}
