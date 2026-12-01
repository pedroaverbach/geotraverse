# Dados: origem, licença e como regenerar

| Conjunto | Origem | Licença | Uso |
|---|---|---|---|
| Admin 0 Countries 1:10m, worldview BRA | naturalearthdata.com (5.1.1) | domínio público | grafo, render, rotas costeiras |
| Admin 0 Countries 1:10m (padrão) | idem | domínio público | só para recortar os vazios da visão BRA (Golã, Abyei, Patagônia) |
| Rivers + lake centerlines, Lakes, Geography regions, Marine polys, Elevation points 1:10m | idem | domínio público | catálogo físico e mapas das perguntas |
| Conteúdo editorial | `data/content/` | fontes citadas por item | perguntas, entidades curadas, conjuntos |

## Regenerar

```bash
mkdir -p data-raw && cd data-raw
for f in cultural/ne_10m_admin_0_countries_bra cultural/ne_10m_admin_0_countries \
  physical/ne_10m_rivers_lake_centerlines physical/ne_10m_lakes physical/ne_10m_geography_regions_polys \
  physical/ne_10m_geography_marine_polys physical/ne_10m_geography_regions_elevation_points; do
  n=$(basename $f); curl -sSfLO "https://naciscdn.org/naturalearth/10m/$f.zip"; mkdir -p $n; unzip -oq $n.zip -d $n; done
cd .. && npm run data && npm run validate:content && node scripts/build-content.mjs && npm test
```

Mudanças na política (`data/policy/*.json`) mudam a versão do grafo. Tentativas antigas guardam a versão usada;
a revisão de travessias antigas fica desabilitada quando a versão do grafo muda.

## Tamanhos (gerados)

`land-graph.json` ~94 KB · `base.topo.json` ~360 KB · `catalog.json` ~1,8 MB · `physical.topo.json` ~1,5 MB
(carregado só nas perguntas com mapa) · `linear-routes.json` ~53 KB.
