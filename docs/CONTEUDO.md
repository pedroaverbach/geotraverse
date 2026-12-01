# Formato do conteúdo editorial (perguntas, entidades curadas, conjuntos)

Todo conteúdo fica em `data/content/` (fonte editável) e é validado por `npm run validate:content`.
Somente itens com `editorial_status: "published"` **e** pelo menos uma fonte consultada entram no jogo.

## Regras editoriais (resumo do PRD §3.5–3.6, §7)

- Português do Brasil. Explicação de 2–5 frases, factual, sem infantilização.
- Resposta inequívoca ou lista explícita de respostas aceitas (`accepted_alternatives`).
- Distinguir fato documentado, alegação, reconhecimento internacional, controle de facto e reivindicação.
- Não transformar controvérsia de interpretação em trivia de resposta única.
- Toda pergunta publicada precisa de ≥ 1 fonte que sustente **diretamente** resposta e explicação, efetivamente consultada (URL aberta), com data de acesso. IA não é fonte. Não copiar trechos longos.
- Volatilidade: `stable` (não expira), `periodic` (revisar em 365 dias), `volatile` (revisar em 30 dias). Itens `periodic`/`volatile` exigem `reference_date`.
- Datas exatas isoladas não são o foco; datas servem para cronologia e causalidade.
- Bandeiras, moedas e capitais não são trivia de rotina.

## Pergunta (`data/content/questions/*.json` → `{ "questions": [...] }`)

| Campo | Tipo | Observação |
|---|---|---|
| `id` | string | `q-phys-0001`, `q-geopol-0001`, `q-hist-0001` — imutável |
| `version` | number | começa em 1 |
| `mode` | `physical_geography` \| `geopolitics` \| `history` | |
| `format` | `text` \| `map_locate` | `map_locate`: o mapa destaca `map.highlight_entity_ids` e o jogador identifica |
| `prompt` | string | enunciado completo, com a granularidade exigida |
| `answer_type` | `single_entity` \| `entity_set` \| `ordered_sequence` \| `year` | |
| `answer_categories` | string[] | tipos de entidade pesquisáveis no combobox (ver tipos abaixo) |
| `correct_entity_ids` | string[] | single: 1 ID; set: todos os IDs; ordered: IDs na ordem |
| `accepted_alternatives` | string[][] | opcional: outras respostas completas aceitas |
| `correct_number` / `number_tolerance` | number | só para `year` |
| `map` | objeto \| null | `{ "highlight_entity_ids": [...], "focus_bbox": [oeste, sul, leste, norte] }` |
| `explanation` | string | 2–5 frases |
| `context` | string | opcional: contexto estratégico/histórico |
| `hints` | [string, string] | dica contextual, dica mais específica (não entregar a resposta) |
| `primary_concept_id` | string | normalmente o ID da entidade-resposta ou `concept:<slug>` |
| `secondary_concept_ids` | string[] | conceitos efetivamente testados |
| `difficulty` | 1–4 | 3 = avançado (padrão do jogador) |
| `region_ids` | string[] | `region:europa`, `region:africa`, `region:oriente-medio`, `region:asia`, `region:americas`, `region:oceania`, `region:mundo` |
| `entity_ids` | string[] | entidades associadas |
| `sources` | objeto[] | `{ title, organization, url, published?, accessed, supports }` |
| `reference_date` | `AAAA-MM-DD` | data a que o fato se refere (obrigatória se não `stable`) |
| `review_date` | `AAAA-MM-DD` | data da última verificação |
| `editorial_status` | `draft` \| `published` \| `archived` | |
| `volatility` | `stable` \| `periodic` \| `volatile` | |
| `verification_note` | string | como foi verificado (quais páginas, o que confirmaram) |

## Entidade curada (`data/content/entities/*.json` → `{ "entities": [...] }`)

Para o que o Natural Earth não cobre: conflitos, eventos, tratados, organizações, grupos étnicos,
recursos, corredores, cidades, canais artificiais, estreitos ausentes etc.

```json
{
  "id": "conflict:nagorno-karabakh",
  "type": "conflict",
  "name": "Conflito de Nagorno-Karabakh",
  "aliases": ["Guerra de Nagorno-Karabakh", "Artsakh"],
  "region_ids": ["region:oriente-medio"],
  "valid_from": "1988", "valid_to": "2023",
  "description": "uma frase neutra",
  "geometry_ref": { "layer": "point", "coordinates": [46.75, 39.8], "precision": "ponto aproximado" },
  "sources": [{ "title": "...", "organization": "...", "url": "...", "accessed": "2026-11-30" }]
}
```

**Distratores obrigatórios:** para cada tipo curado usado como resposta, cadastrar várias entidades plausíveis do
mesmo tipo (≥ 3× o número de respostas daquele tipo), para que a lista do combobox não entregue a solução.

## Tipos de entidade

Gerados do Natural Earth: `country`, `territory`, `dependency`, `territorial_component`, `river`, `canal`, `lake`,
`reservoir`, `mountain_range`, `peak`, `desert`, `plateau`, `peninsula`, `island`, `archipelago`, `basin`, `plain`,
`delta`, `valley`, `wetland`, `lowland`, `isthmus`, `gorge`, `tundra`, `foothills`, `depression`, `geoarea`, `coast`,
`ocean`, `sea`, `gulf`, `bay`, `strait`, `channel`, `sound`, `fjord`, `lagoon`, `reef`, `inlet`, `water_body`, `estuary`, `pass`.

Curados: `conflict`, `event`, `treaty`, `organization`, `ethnic_group`, `resource`, `corridor`, `city`,
`disputed_territory`, `geopolitical_region`, `person` (usar com parcimônia), além de `strait`/`canal`/`gulf` ausentes do NE.

Para buscar IDs existentes: `node scripts/find-entity.mjs "estreito de gibraltar"` (aceita tipo: `--type strait`).

## Conjuntos (`data/content/sets/*.json`)

Listas de pertencimento usadas em restrições de travessia (ex.: membros da OTAN), com data de referência e fontes.
