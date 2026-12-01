# Lacunas, pendências e próximos passos

Situação em 2026-12-01. Fases do PRD §10.

## Fase 1 — núcleo (entregue)

Pendências menores:
- **Destinos indiretos** (origem/destino como acidente geográfico, PRD §3.1): ainda não gerados.
- **Desafios pré-validados de fallback**: o gerador nunca publica desafio impossível e, quando o filtro
  regional não permite, oferece ampliar a região (A22). Não há ainda um arquivo de desafios pré-validados.
- **Mapa de domínio** (opcional no MVP): não implementado.
- Componentes de nome genérico (“fragmento n”) em alguns enclaves pequenos (ex.: enclaves azerbaijanos na
  Armênia): funcionam no motor, mas sem nome próprio no catálogo.
- O feedback opcional de adjacência marca trechos sem fronteira; não mostra distância ótima parcial.

## Fase 2 — conhecimento e aprendizado (iniciada)

- 202 perguntas publicadas (43 física, 104 geopolítica, 55 história) e 1 rascunho (q-geopol-0418, mísseis
  chineses na ZEE japonesa em 2022: falta segunda fonte). Meta do PRD: 300–600 verificadas.
- Lote 2 (2026-12-01): cinco recortes regionais pesquisados em paralelo, com foco em 2022–2026. O limite diário
  de buscas se esgotou no fim; temas que ficaram de fora por falta de fonte aberta: bloqueio do Catar (2017),
  dissolução do PKK, memorando Turquia–Líbia, corredor IMEC, receitas de Suez, Republika Srpska em 2025,
  corredor marítimo ucraniano, Linha Limite Norte (Coreias), Siachen, Gwadar/Chabahar.
- Algumas perguntas históricas estáveis usam a Wikipédia junto de outra fonte (Britannica, Reuters, AP, BBC e
  páginas da ONU bloqueiam a leitura automática).
- **Itens a revisar** (validade de 30 dias para `volatile`, 365 para `periodic`, contados da `review_date`):
  Taiwan e aliados (vence em 30/12/2026), Ormuz e a guerra de 2026, OTSC/Armênia, Essequibo na CIJ, AES,
  Transnístria, OTAN no Báltico, Eagle S e Nord Stream (processos), UNISFA/Abyei, Conselho do Ártico, diáspora
  venezuelana, AUKUS/Quad, Ilhas Salomão, CIJ África do Sul × Israel, Litani, Golfo de Sidra, guerra EUA–Israel–Irã.
  Perguntas vencidas saem da seleção automaticamente; precisam de nova verificação para voltar.
- Saara Ocidental: não há fonte oficial brasileira aberta sobre a posição do Brasil após o fim da MINURSO
  (31/10/2026); o jogo mantém o território como especial, sem atribuí-lo a ninguém.
- Golã: a decisão cita a Resolução 497 do CSNU; anexar a fonte primária (documento da ONU) em `policy-facts`.
- Catálogo herdado do Natural Earth tem duplicatas (dois “Paraná”, dois “Congo”, dois “Gates Ocidentais”):
  tratadas com `accepted_alternatives` e desambiguação “registro n”. Fundir por Wikidata exigiria migrar IDs.
- Sites bloqueados para verificação automática (Britannica, UNESCO, Crisis Group, Itamaraty): várias perguntas
  usam fontes institucionais alternativas.

## Fase 3 — marítimo e integração (iniciada em 2026-12-01)

Entregue:
- **Travessia marítima** com grafo curado (`data/policy/sea-graph.json`), restrições (proibir/exigir estreito,
  canal ou mar), validação sem atalhos hierárquicos (A11), dicas, mapa de correção e testes com seeds fixas.
- **Expedição integrada**: travessia terrestre ou marítima + 4–8 perguntas do corredor, com composição de pesos
  exibida antes do início.

Pendente:
- Expedição sem retomada: sair no meio perde a expedição (a travessia e as respostas ficam registradas).
- Mais rotas lineares: costas (Golfo da Guiné detalhado, Pacífico sul-americano, Mar Negro), **rios**
  (Danúbio, Mekong, Níger — exigem regra explícita para rios fronteiriços), corredores físicos e o **corredor
  marítimo linear** (sequência fixa de mares com faixa sobre eixo navegável).
- Rota que cruze o antimeridiano: a divisão de linhas já existe (`splitAntimeridian`), mas não há rota linear
  publicada que a exercite (A34 coberto só por código, não por conteúdo).
- Pontos de divisa do grafo marítimo são aproximados (servem só ao filtro de plausibilidade); refinar com
  Marine Regions se o filtro rejeitar desafios bons.

## Técnicas

- Testes de interface ponta a ponta automatizados (hoje há `scripts/smoke.mjs`, manual, com Chrome local).
- Medir desempenho no celular (meta: autocomplete < 200 ms, geração < 1 s) — no computador a geração leva
  poucos milissegundos e a suíte de 1.000 desafios roda em < 1 s.
- Sincronização entre aparelhos: fora do MVP (use exportar/importar backup).
