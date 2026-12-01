# Política cartográfica (v1.0.0, 2026-11-30)

Fonte executável: `data/policy/land-policy.json`. Este texto explica as escolhas; qualquer mudança no JSON
muda a versão do grafo e deve ser registrada em `docs/DECISOES.md`.

## Base

Natural Earth 5.1.1, Admin 0 Countries 1:10m, **ponto de vista do Brasil** (`ne_10m_admin_0_countries_bra`),
domínio público. Escolha do usuário: seguir a posição oficial brasileira de reconhecimento.

## Jurisdições

- Jurisdição = Estado soberano segundo o dataset BRA. Dependências (Gibraltar, Groenlândia, Hong Kong,
  Macau, Porto Rico, bases britânicas em Chipre…) pertencem à jurisdição soberana e aparecem no catálogo
  como entidades próprias para busca.
- **Kosovo** → Sérvia. O dataset BRA marca o Kosovo como “Unrecognized”; o Brasil não reconhece sua
  independência (fontes em `data/content/sets/policy-facts.json`).
- **Palestina** → Estado próprio (`PSE`), com dois componentes descontínuos (Cisjordânia e Gaza), sem ligação
  terrestre entre eles. O Brasil reconhece o Estado da Palestina desde 2010 (fontes no mesmo arquivo).
- **Somalilândia** → Somália; **Chipre do Norte** → Chipre; **Siachen** → Índia; **Baikonur** →
  Cazaquistão: já incorporados pelo próprio dataset BRA.
- **Saara Ocidental** (`ESH`) → território especial transitável, sem atribuição a Marrocos nem à RASD.
- **Colinas de Golã** → contam como território sírio (o dataset BRA deixa a área vazia). Coerente com a
  Resolução 497 (1981) do CSNU. Efeito: Israel e Síria são vizinhos.
- **Abyei** e **trecho não demarcado do Campo de Gelo Patagônico Sul** → zonas sem jurisdição, desenhadas
  mas não transitáveis. Sudão–Sudão do Sul e Argentina–Chile continuam vizinhos.
- **Bir Tawil**, **Antártida**, **Spratly**, **Scarborough** → fora do grafo.

## Fronteiras

- Só fronteiras terrestres. Limites em rios e lagos contam (o limite é contínuo): ex. RD Congo–Tanzânia
  pelo Lago Tanganica.
- Contato em um único ponto não conta. Exceção documentada: **Zâmbia–Botsuana** em Kazungula
  (~150 m no Zambeze, representado como ponto na escala 1:10m) — incluída como fronteira.
- Sem ligações marítimas, ferries, pontes ou túneis sobre o mar **entre países** (Canal da Mancha, Øresund,
  Johor–Singapura, King Fahd–Bahrein não existem no jogo).
- **Travessia interna transcontinental** (regra do usuário): quando um mesmo país ocupa os dois lados de uma
  divisa continental estreita, a travessia interna é permitida — Turquia (Bósforo/Dardanelos). O Egito já é
  contínuo no dataset (Suez não é recortado).
- Rios internos recortados pelo dataset não partem o país: Canadá (Rio São Lourenço) recebeu ligação interna.

## Componentes territoriais relevantes (exemplos)

Kaliningrado, Naquichevão, Cabinda, Oecusse, Musandam, Madha/Nahwa, Ceuta, Melilla, Llívia, Gibraltar,
Guiana Francesa, São Martinho (partes francesa e neerlandesa), Irlanda do Norte, Alasca, Point Roberts,
Dubrovnik, Flandres Zelandesa, Usedom (parte alemã), Istmo da Curlândia (parte lituana), enclaves do Vale de
Fergana (Sokh, Shakhimardan, Vorukh), Artsvashen, Temburong, Terra do Fogo (partes chilena e argentina),
Sebatik, ilhas Likoma e Chizumulu, Ormídia e Xylotymbou, Laguna Harbor Head.

## Regras de jogo derivadas

- A sequência do jogador é aceita se existir pelo menos uma cadeia de componentes fisicamente conectados.
- Conjuntos de organizações contam o país inteiro (ex.: a França, inclusive a Guiana Francesa, é UE/OTAN).
  Membros suspensos continuam membros (ex.: Guiné-Bissau na CPLP).
- Exigência de sub-região M49 conta só o **território principal** dos países da sub-região.

## Rotas costeiras

Somente litoral continental; ilhas não contam. Fozes e bocas de laguna de até 6 km são fechadas por linha
reta (como as linhas de fecho do direito do mar). Etapas consecutivas da mesma jurisdição se fundem. Uma
jurisdição que reaparece depois de outra conta de novo (Senegal–Gâmbia–Senegal; Angola–RD Congo–Angola).

## Travessia marítima (grafo `mar-1.0.0`, 2026-12-01)

Fonte executável: `data/policy/sea-graph.json`. Grafo separado do terrestre (PRD §3.3).

- **Taxonomia fixa**: zonas = oceanos por bacia (Atlântico Norte e Sul, Pacífico Norte e Sul, com divisa no
  equador; Índico; Ártico), mares e golfos; conectores = estreitos e canais. Limites conceituais da IHO S-23
  (1953), em que Atlântico, Índico e Pacífico chegam à Antártida — o **Oceano Austral fica fora** do grafo.
  Geometria e nomes: Natural Earth 1:10m (áreas marinhas), com nomes corrigidos para o pt-BR (Mar do Caribe,
  Mar da Arábia, Pacífico Norte/Sul).
- **Estreitos e canais são etapas obrigatórias** quando atravessados (Gibraltar, Suez, Bósforo, Dardanelos, Kerch,
  Bab-el-Mandeb, Tiran, Ormuz, Malaca, Sunda, Lombok, Macáçar, Taiwan, Luzon, Coreia, Tsugaru, La Pérouse,
  Bering, Torres, Bass, Cook, Drake, Magalhães, Mancha, Kiel, Öresund, Grande Belt, Flórida, Iucatã, Belle Isle,
  Hudson, Davis, Dinamarca, Nares, Passagem do Noroeste, Kara, Vilkitsky, Dmitry Laptev).
- **Mares menores dentro de uma zona** (Mar Jônico, Tirreno, Alborão no Mediterrâneo; Mar de Creta no Egeu;
  Canal de Moçambique no Índico; Golfo de Suez no Mar Vermelho etc.) são **detalhamento opcional**: aceitos e
  contados como a zona-mãe, sem custo.
- **Sem atalhos hierárquicos** (A11): duas zonas só se ligam se a fronteira entre elas é navegável na
  taxonomia. Ex.: o Golfo de Áden toca o Mar da Arábia, não o Índico; o Mar de Andamão toca o Golfo de Bengala e
  Malaca, não o Índico.
- **Fora do grafo**: passagens com barreira física permanente de poucos metros de profundidade (Estreito de Palk,
  com a Ponte de Adão; Nevelskoy/Estreito da Tartária entre Sacalina e o continente); canais fluviais internos.
- **Modo geográfico**: não considera gelo, calado, bloqueios, pirataria nem tráfego (PRD §3.3). A Rota do Mar do
  Norte e a Passagem do Noroeste valem como ligações geográficas.
- **Custo** = número de transições entre nós do grafo; não é distância náutica.
- **Plausibilidade dos desafios**: cada ligação tem pontos de divisa aproximados. O gerador só publica um
  desafio se todos os caminhos de custo mínimo (com e sem as restrições) ficarem no máximo 30% acima do menor
  comprimento aproximado possível — assim nunca publica um “ótimo” que contorna a África para ir da Europa à
  China. Passagens obrigatórias não podem alongar o percurso em mais de 40%. Esses comprimentos servem só ao
  filtro e não aparecem no jogo.
