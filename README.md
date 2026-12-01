# GeoTraverse

Jogo pessoal de geografia avançada, geopolítica e história contemporânea, em português do Brasil.
PWA (instalável no celular), sem contas, sem backend e sem LLM durante o jogo. O progresso fica no aparelho.

Especificação: `PRD_GeoTraverse_v2.md` (fora do repositório). Esta versão entrega as **Fases 1 e 2** e o
**núcleo da Fase 3** (travessia marítima e expedição integrada; ver `docs/LACUNAS.md`).

## O que já funciona

- **Travessia terrestre** procedural com restrições efetivas e validadas (proibições, passagens obrigatórias
  ordenadas ou não, pertencimento a organizações, sub-regiões M49). O caminho mínimo é calculado sobre um grafo
  de **componentes territoriais** (exclaves e enclaves não se teletransportam).
- **Travessia marítima** sobre um grafo curado de oceanos, mares, golfos, estreitos e canais (IHO S-23), com
  restrições efetivas (sem Suez, passando por Malaca…) e filtro de plausibilidade geográfica.
- **Expedição integrada**: uma travessia (terrestre ou marítima) e 4–8 perguntas do mesmo corredor, com nota
  ponderada por categoria.
- **Rotas costeiras lineares** com validação por etapa e **faixa progressiva** sobre o litoral real
  (3 rotas validadas: costa atlântica da África, sul/leste do Mediterrâneo, Península Arábica).
- **Perguntas** de geografia física, geopolítica e história: 202 publicadas, todas com fontes consultadas, com foco
  em contexto geopolítico atual (2022–2026) e nas raízes históricas dos conflitos.
- **Globo interativo** (MapLibre) com alternância para mapa plano, três níveis de assistência visual,
  destaque progressivo das seleções, mapa de correção e solução ótima.
- **Combobox** tolerante a grafia (aliases, nomes históricos com escopo, erros de digitação), sem autosseleção.
- **Revisão espaçada** por conceito, revisão imediata, dificuldade adaptativa por tema × região, tela de progresso.
- **Backup** JSON (exportar/importar com proteção contra arquivo inválido) e funcionamento offline.

## Comandos

```bash
npm install            # dependências
npm run dev            # servidor local em http://localhost:5173
npm test               # testes automatizados (motor, dados reais, backup)
npm run build          # build de produção em dist/
npm run data           # regenera os dados de public/data a partir do Natural Earth (ver docs/DADOS.md)
npm run validate:content   # valida perguntas, entidades curadas e conjuntos
node scripts/build-content.mjs   # empacota o conteúdo publicado em public/data/content.json
npm run deploy         # testa localmente e envia a main ao GitHub (que publica sozinho)
node scripts/responsive.mjs <url> <pasta>   # fotografa todas as telas em 10 tamanhos (celular, dobrável, desktop) e acusa transbordamento
DOBRA=1 node scripts/responsive.mjs <url> <pasta>   # inclui a simulação de dobrar/desdobrar e do modo meio dobrado
```

Publicação automática: a cada push na `main`, o GitHub Actions (`.github/workflows/deploy.yml`) roda os testes,
valida o conteúdo, compila e publica em https://pedroaverbach.github.io/geotraverse/. Se algum teste falhar,
nada é publicado e o site anterior continua no ar. Acompanhe com `gh run watch`.

## Estrutura

```
data/policy/        política cartográfica, nomes pt-BR, macrorregiões, correções de nomes
data/policy/sea-graph.json  grafo marítimo curado (zonas, passagens, ligações)
data/routes/        definições das rotas lineares
data/content/       perguntas, entidades curadas e conjuntos (fonte editorial)
scripts/            montador de dados (grafo, rotas, catálogo), validador, empacotador
public/data/        dados gerados que o app carrega (grafo, geometrias, catálogo, conteúdo)
src/engine/         motor de jogo puro (sem interface): grafo, busca, gerador, validação, pontuação, SRS
src/map/            globo/mapa (MapLibre), derivado do estado do jogo
src/store/          IndexedDB, backup, progresso, configurações
src/ui/             telas React
tests/              testes Vitest (sintéticos, fronteiras reais, 1.000 desafios com seeds fixas, backup)
docs/               arquitetura, política cartográfica, decisões, lacunas, dados, formato do conteúdo
```

## Dados e licenças

Geometrias e fronteiras: Natural Earth 1:10m (domínio público), ponto de vista do Brasil.
Perguntas: fontes citadas em cada item. Fontes tipográficas: Archivo e Spectral (SIL Open Font License).
MapLibre GL JS: licença BSD-3.
