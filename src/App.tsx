import { useEffect, useState } from 'react';
import { loadGameData, type GameData } from './data/loader';
import type { LandChallenge } from './engine/types';
import type { SeaChallenge } from './engine/seaGame';
import { useSettings } from './store/settings';
import { About } from './ui/About';
import { Ctx, type Screen } from './ui/context';
import { Home } from './ui/Home';
import { LandGame } from './ui/LandGame';
import { LinearGame } from './ui/LinearGame';
import { Progress } from './ui/Progress';
import { QuizGame } from './ui/QuizGame';
import { Review } from './ui/Review';
import { SettingsScreen } from './ui/Settings';
import { SeaGame } from './ui/SeaGame';
import { ExpeditionGame } from './ui/ExpeditionGame';

export default function App() {
  const [data, setData] = useState<GameData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { settings, update, loaded } = useSettings();
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [replay, setReplay] = useState<LandChallenge | null>(null);
  const [replaySea, setReplaySea] = useState<SeaChallenge | null>(null);
  const [nonce, setNonce] = useState(0);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches);

  useEffect(() => {
    loadGameData().then(setData).catch((e) => setErr((e as Error).message));
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const fn = () => setSystemDark(mq.matches);
    mq?.addEventListener('change', fn);
    return () => mq?.removeEventListener('change', fn);
  }, []);

  const go = (s: Screen) => {
    if (s.name !== 'land') setReplay(null);
    if (s.name !== 'sea') setReplaySea(null);
    setScreen(s);
    setNonce((n) => n + 1);
    window.scrollTo(0, 0);
  };

  if (err) return <main className="page"><p className="banner warn">Não foi possível carregar os dados do jogo: {err}. Se estiver sem conexão, abra o app uma vez com internet para guardar os dados no aparelho.</p></main>;
  if (!data || !loaded) return <main className="page"><p className="muted" role="status">Carregando atlas…</p></main>;

  const theme = settings.theme === 'auto' ? (systemDark ? 'dark' : 'light') : settings.theme;
  return (
    <Ctx.Provider value={{ data, settings, update, go, theme }}>
      {screen.name === 'home' && <Home />}
      {screen.name === 'land' && <LandGame key={nonce} resume={screen.resume} replay={replay ?? undefined} />}
      {screen.name === 'sea' && <SeaGame key={nonce} resume={screen.resume} replay={replaySea ?? undefined} />}
      {screen.name === 'expedition' && <ExpeditionGame key={nonce} />}
      {screen.name === 'linear' && <LinearGame key={nonce} routeId={screen.routeId} resume={screen.resume} />}
      {screen.name === 'quiz' && <QuizGame key={nonce} mode={screen.mode} />}
      {screen.name === 'review' && <Review onReplay={(c) => { setReplay(c); setScreen({ name: 'land' }); setNonce((n) => n + 1); }} onReplaySea={(c) => { setReplaySea(c); setScreen({ name: 'sea' }); setNonce((n) => n + 1); }} />}
      {screen.name === 'progress' && <Progress />}
      {screen.name === 'settings' && <SettingsScreen />}
      {screen.name === 'about' && <About />}
    </Ctx.Provider>
  );
}
