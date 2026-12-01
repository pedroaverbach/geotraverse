# Registro de decisões

| Data | Decisão | Quem | Motivo / efeito |
|---|---|---|---|
| 2026-11-30 | Fronteiras pela **visão oficial do Brasil** (Natural Earth worldview BRA) | usuário | Política explícita e justificável; Kosovo conta como Sérvia etc. |
| 2026-11-30 | **Travessia interna em país transcontinental** permitida (Turquia, Egito) | usuário | “Se um país está dos dois lados, você atravessa.” Interpretado como divisa continental estreita dentro de um mesmo país. Espanha–Ceuta (14 km de mar aberto) **não** se liga. |
| 2026-11-30 | Lote inicial de perguntas **pesquisado e verificado** por agentes, sem revisão do jogador | usuário | Evita que o jogador veja as respostas. 72 publicadas. |
| 2026-11-30 | Publicar no **GitHub Pages** (repositório público) | usuário | Acesso pelo celular e instalação como PWA. Commits com e-mail “noreply” do GitHub para não expor o e-mail pessoal. |
| 2026-11-30 | Stack: TypeScript, React 19, Vite 8, MapLibre 6 (globo), idb, Vitest | Claude | PRD §9; MapLibre testado com globo, filtros e linhas. |
| 2026-11-30 | Grafo por componentes a partir da topologia exata 1:10m | Claude | Fronteiras reais auditadas por testes; exclaves sem teletransporte. |
| 2026-11-30 | Golã → Síria; Abyei e Campo de Gelo Patagônico → zonas sem jurisdição | Claude | O dataset BRA deixa vazios; sem atribuição o mapa teria buracos e Israel–Síria perderia a fronteira. |
| 2026-11-30 | Zâmbia–Botsuana (Kazungula) como fronteira | Claude | Trecho de ~150 m reconhecido; o 1:10m o reduz a um ponto. |
| 2026-11-30 | Ligação interna no Rio São Lourenço (Canadá) | Claude | Rio interno recortado pelo dataset não pode partir o país. |
| 2026-11-30 | Membros suspensos de organizações continuam membros nos conjuntos | agente de verificação | Suspensão atinge participação, não a condição de membro. |
| 2026-11-30 | Exigência de sub-região conta só o território principal | Claude | Evita “passar pela Europa Ocidental” pela Guiana Francesa. |
| 2026-11-30 | Fozes/lagunas ≤ 6 km fechadas nas rotas costeiras | Claude | Sem isso a costa entrava em lagunas (ex.: falsa sequência Gana–Costa do Marfim–Gana). |
| 2026-11-30 | Travessia marítima e expedição integrada visíveis no menu como “em preparação” | Claude | Fase 3 do PRD; não publicar grafo marítimo sem curadoria. |
| 2026-11-30 | Dicas de travessia: 1) custo ótimo; 2) um país de toda solução ótima (ou de uma) | Claude | Dicas contextuais sem entregar o percurso. Distância ótima não é mostrada por padrão (só como dica). |
| 2026-12-01 | Publicação automática pelo GitHub Actions a cada envio à `main` | usuário | O jogador liberou a permissão `workflow`; se um teste falhar, nada é publicado. |
| 2026-12-01 | Layout adaptável a celular e dobrável (tela de fora, de dentro, meio dobrado) | usuário | O jogador usa um Android dobrável; o título vazava da tela de ~360 px. Auditoria em `scripts/responsive.mjs`. |
| 2026-12-01 | **Palpites descartados contam**: cada país tentado e tirado custa 5 pontos (travessia e perguntas) | usuário | “Se colocar um país errado, pode tirá-lo, mas o chute conta.” Mesmo valor da tentativa errada na rota costeira. Tirar e recolocar o mesmo país não conta; inválida continua 0. |
| 2026-12-01 | **Mapa de resposta** nas perguntas cujas respostas têm desenho (44 de 59 de texto) | usuário | O mapa pinta cada escolha; na correção mostra acerto (magenta), falta (azul tracejado) e erro (laranja). Antes de responder mostra só o contexto citado no enunciado, com enquadramento folgado para não denunciar a resposta. Tratados, organizações e eventos seguem só em texto. |
| 2026-12-01 | **Travessia marítima** com grafo curado (`data/policy/sea-graph.json`, 106 nós: 67 zonas e 39 passagens, mais 54 mares menores como detalhe): oceanos por bacia, mares, golfos, estreitos e canais | Claude | PRD §3.3. Taxonomia IHO S-23 (1953) sem Oceano Austral; estreitos/canais como etapas obrigatórias; mares menores como detalhe opcional. Detalhes em POLITICA-CARTOGRAFICA.md. |
| 2026-12-01 | Desafios marítimos só com caminho mínimo geograficamente plausível | Claude | Contar transições faria a volta pela África parecer “mais curta” que Suez. O filtro por pontos de divisa descarta esses casos sem alegar distância náutica. |
| 2026-12-01 | **Expedição integrada**: travessia (terra ou mar) + 4–8 perguntas do mesmo corredor, ordem terreno → história → presente | Claude | PRD §3.7. Corredor = origem, destino, solução ótima e restrições (+ Estados costeiros nos mares); perguntas escolhidas antes de começar. Pesos 25/25/30/20 redistribuídos e exibidos antes do início. |
| 2026-12-01 | Nomes pt-BR: Mar do Caribe, Mar da Arábia, Mar da Groenlândia, Pacífico Norte/Sul; Suez e Panamá como canais | Claude | O Natural Earth trazia formas de Portugal e classificava os canais como rios. IDs não mudam. |
| 2026-12-01 | **Lote 2 de perguntas** (130 novas, foco 2022–2026) pesquisado por recorte regional | usuário | Pedido: “conhecimentos importantes para entender os contextos geopolíticos atuais e eventos históricos recentes”. Fatos recentes formulados como fatos datados (estáveis); estado atual como `periodic`. Fatos de grande peso (guerra EUA–Israel–Irã de 2026, sentença da CIJ sobre Mianmar, fim da MINURSO) conferidos em fontes independentes antes de publicar. |
| 2026-12-01 | Expedição só usa perguntas ligadas de verdade à rota | Claude | Mar da rota, país-resposta ou dois países citados; ligação só por país exige a mesma macrorregião da origem/destino. Território ultramarino no caminho (Guiana Francesa) não traz o país inteiro. |

