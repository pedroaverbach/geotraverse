# Lacunas, pendências e próximos passos

Situação em 2026-11-30. Fases do PRD §10.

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

- 72 perguntas publicadas (26 física, 23 geopolítica, 23 história). Meta do PRD: 300–600 verificadas.
- **Itens voláteis a revisar** (validade de 30 dias para `volatile`, 365 para `periodic`): Ormuz (contexto de
  2026), Taiwan (aliados), OTSC/Armênia, fronteira Turquia–Armênia, Essequibo na CIJ, AES/CEDEAO.
  Perguntas vencidas saem da seleção automaticamente; precisam de nova verificação para voltar.
- Golã: a decisão cita a Resolução 497 do CSNU; anexar a fonte primária (documento da ONU) em `policy-facts`.
- Catálogo herdado do Natural Earth tem duplicatas (dois “Paraná”, dois “Congo”, dois “Gates Ocidentais”):
  tratadas com `accepted_alternatives` e desambiguação “registro n”. Fundir por Wikidata exigiria migrar IDs.
- Sites bloqueados para verificação automática (Britannica, UNESCO, Crisis Group, Itamaraty): várias perguntas
  usam fontes institucionais alternativas.

## Fase 3 — marítimo e integração (não iniciada)

- **Travessia marítima**: precisa de grafo marítimo curado (IHO S-23 / Marine Regions), com estreitos e canais
  como nós ou arestas rotuladas, e testes de atalhos hierárquicos (A11).
- **Expedição integrada**: travessia + 4–8 perguntas do mesmo corredor; depende de mais perguntas por região.
- Mais rotas lineares: costas (Golfo da Guiné detalhado, Pacífico sul-americano, Mar Negro), **rios**
  (Danúbio, Mekong, Níger — exigem regra explícita para rios fronteiriços) e corredores físicos.
- Rota que cruze o antimeridiano: a divisão de linhas já existe (`splitAntimeridian`), mas não há rota real
  publicada que a exercite (A34 coberto só por código, não por conteúdo).

## Técnicas

- Testes de interface ponta a ponta automatizados (hoje há `scripts/smoke.mjs`, manual, com Chrome local).
- Medir desempenho no celular (meta: autocomplete < 200 ms, geração < 1 s) — no computador a geração leva
  poucos milissegundos e a suíte de 1.000 desafios roda em < 1 s.
- Sincronização entre aparelhos: fora do MVP (use exportar/importar backup).
