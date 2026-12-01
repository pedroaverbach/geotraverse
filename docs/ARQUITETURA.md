# Arquitetura

## Princípio

Motor de jogo, conteúdo, interface e persistência são separados. O motor (`src/engine`) é TypeScript puro,
determinístico e testável sem navegador. A interface só lê o estado e chama o motor. Nada depende de rede
durante a partida.

```
 data-raw/ (Natural Earth, baixado)      data/ (política, rotas, conteúdo editorial)
            │                                         │
            └──────── scripts/build-data.mjs ─────────┤
                       build-land / build-routes /     │
                       build-catalog                   │
                                │            scripts/build-content.mjs
                                ▼                      ▼
                    public/data/*.json  ◄──────── content.json
                                │
                 src/data/loader.ts (fetch local + cache do service worker)
                                │
     ┌──────────────── src/engine ────────────────┐      src/store (IndexedDB)
     │ landGraph · landSearch · landValidate       │      tentativas · conceitos ·
     │ landGenerator · linear · questions ·        │◄────► trilhas de nível · exposições ·
     │ quizSelect · search · scoring · srs ·       │      configurações · backup
     │ difficulty · regions · rng                  │
     └──────────────────────┬──────────────────────┘
                            ▼
                 src/ui (React)  +  src/map/GameMap (MapLibre)
```

## Grafo terrestre

- **Nó = componente territorial conectado** (cluster): polígonos de uma mesma jurisdição que se tocam, ou
  ligados por regra explícita da política. Ex.: `RUS#0` (Rússia principal) e `RUS#7` (Kaliningrado).
- **Aresta = fronteira**: arco de limite compartilhado com comprimento > 0, detectado na topologia exata
  (TopoJSON sem quantização) dos polígonos 1:10m. Contatos de um único ponto não geram aresta.
- Custo unitário por aresta (mudança de jurisdição). BFS em espaço de estados
  `(componente, índice da exigência ordenada, máscara das exigências livres)` — exigências fazem parte do
  estado; não há concatenação de caminhos mínimos.
- Validação do percurso do jogador: programação dinâmica sobre camadas de estados; aceita se existir
  **alguma** cadeia de componentes fisicamente conectados que satisfaça todas as regras.
- Arquivo: `public/data/land-graph.json` (versão `land-ne511-bra-p<política>`).

## Gerador de travessias

1. Sorteia origem/destino na região e na faixa de `d0` do nível (seed reproduzível).
2. Propõe restrições: proibir gargalos do caminho ótimo atual, exigir desvio de 1–3 fronteiras,
   proibir membros de uma organização, exigir sub-região M49 (só território principal).
3. Calcula `d1` exato, poda restrições irrelevantes (remover não muda `d1`) e exige `d1 − d0 ≥ 2`
   (preferência) ou `≥ 1` (após 70% das tentativas). Nunca publica desafio impossível.
4. Diversidade: evita assinaturas e pares origem–destino recentes.
5. Falha → motivo explícito (`region_too_restrictive`); a interface oferece ampliar a região.

## Rotas lineares

Extraídas dos **arcos de costa** (arcos usados por um só polígono) da mesma topologia, encadeados ao longo
do contorno do continente entre duas junções de fronteira. Fozes e bocas de laguna de até 6 km são fechadas
por linha reta (testando que a linha atravessa água, não terra). Etapa = trecho contínuo de uma jurisdição.
A faixa exibida é a geometria real do trecho, simplificada (RDP, ~0,9 km).

## Mapa

MapLibre GL JS 6 com projeção `globe` ↔ `mercator` no mesmo mapa. Fontes GeoJSON locais (TopoJSON
convertido no cliente): países por componente (`j` jurisdição, `c` componente, `u` subunidade), terra
dissolvida, grandes lagos. Sem rótulos (sem glyphs): nomes aparecem só no painel e após a correção.
Destaques são filtros derivados do estado do jogo; a faixa é uma fonte de linhas reconstruída a cada
mudança. O worker do MapLibre é servido de `public/vendor` (offline).

## Persistência

IndexedDB `geotraverse` v1: `kv` (configurações, partida em andamento), `attempts` (todas as tentativas,
com versão do grafo/pergunta), `concepts` (estado SRS), `tracks` (nível por tema × região), `exposures`.
Migrações versionadas em `src/store/db.ts`; tentativas nunca são apagadas por atualização de dados.
Backup: JSON com todas as coleções; importação em transação única, abortada se algo falhar.

## Esquema de conteúdo

Ver `docs/CONTEUDO.md`. Tipos em `src/engine/types.ts`.
