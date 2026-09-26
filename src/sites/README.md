# Guia de publicações

Cada pasta `src/sites/<id>/` é um módulo editorial independente. O build encontra automaticamente toda pasta que contenha `site.js`; não existe uma lista de IDs para atualizar.

O resultado continua sendo um site estático. Node valida e monta os arquivos antes do deploy, mas o servidor entrega apenas HTML, CSS, JavaScript e assets.

> **Primeira contribuição?** Este arquivo é a receita de edição. O processo em volta dela está em
> [`CONTRIBUTING.md`](../../CONTRIBUTING.md) e, detalhado, em
> [Como contribuir no site-labmim](../../docs/onboarding-architecture/assets/guia-contribuicao-site.pdf)
> (issue → branch → alteração → testes → pull request → revisão → merge na `main`). O modelo mental da
> arquitetura está em
> [Onboarding da plataforma estática multi-publicação](../../docs/onboarding-architecture/assets/onboarding-plataforma-estatica-labmim-leal.pdf),
> uma referência visual; consulte os documentos Markdown para as regras atuais.

## Fronteiras

| Se algo descreve...                     | Coloque em...                           |
| --------------------------------------- | --------------------------------------- |
| Marca, instituição, origem ou redirect  | `src/sites/<id>/identity.js`            |
| Quais páginas existem, SEO ou navegação | `src/sites/<id>/pages.js`               |
| Texto/HTML exclusivo                    | `src/sites/<id>/pages/` ou `fragments/` |
| Logos e imagens da publicação           | `src/sites/<id>/assets/`                |
| Paleta da publicação                    | `src/sites/<id>/theme.css`              |
| Estrutura ou conteúdo comum             | `src/template/`                         |
| Estado, contorno ou viewport            | `src/territories/`                      |
| Caminhos, timeline ou domínios WRF      | `src/datasets/`                         |

Evite condicionais por ID no template, renderer ou JavaScript do navegador. Uma diferença editorial pertence à publicação; uma capacidade reutilizável deve entrar no contrato comum.

## Criar Uma Publicação

Use `ufba/` ou `ufes/` como referência e crie:

```text
src/sites/exemplo/
├── site.js
├── identity.js
├── pages.js
├── theme.css
├── assets/             # opcional: img/, publicado sob site/assets/
├── pages/
├── styles/             # opcional: CSS de página exclusivo
└── fragments/          # opcional
```

O ID deve usar minúsculas, números ou hífen e ser igual ao nome da pasta. A origem deve ser única e não terminar com `/`. Exatamente uma publicação do repositório deve ter `isDefault: true`.

### 1. Identidade

`identity.js` concentra marca, instituição, origem, logos e redirects.

Coloque as imagens da publicação em `src/sites/<id>/assets/` — a fonte da verdade fica no módulo. O build publica essa árvore sob `site/assets/` com o mesmo layout, então `src/sites/exemplo/assets/img/logo.png` vira `assets/img/logo.png`, que é exatamente o caminho a escrever no `identity.js`. Não pode publicar sob `assets/css`, `assets/js`, `assets/vendor`, `assets/data` ou `assets/graphs` (namespaces do build e do pipeline). Todo caminho publicado precisa de uma única fonte: se duas publicações fornecerem `assets/img/logo.png`, o build falha pedindo que uma seja renomeada. Os `logos`/`ogImage`/afiliações do `identity.js` são validados contra o próprio módulo, então declarar o arquivo de outra publicação como marca própria falha.

`site/assets/img/` é uma saída versionada do build — como `site/*.html`. Você **edita** os originais no módulo e roda o build, que republica a união de todas as publicações lá (idêntica em todo `--site`, então sem churn ao trocar). Não edite `site/assets/img/` à mão; `git add` junto com o resto de `site/` após buildar.

`npm run build:all` monta cada bundle levando só o que aquela publicação referencia (por HTML **e** por `url()` do CSS), mais os logos declarados e o contorno do seu território; um passe de integridade falha o build se um bundle referenciar algo que não embarca. Uma publicação que exibe a marca de outra como parceira funciona — o arquivo entra por ser referenciado na página — mas passa a depender do módulo vizinho continuar no repositório; trazer a própria cópia (com outro nome) deixa a publicação autossuficiente.

```js
"use strict";

module.exports = {
  schemaVersion: 1,
  id: "exemplo",
  isDefault: false,
  origin: "https://exemplo.edu.br",
  brand: {
    name: "LAB",
    fullName: "Laboratório Exemplo",
    copyrightName: "LAB",
    ogImage: "assets/img/logo-exemplo.png",
    logos: {
      nav: { src: "assets/img/logo-exemplo.png", width: 180, height: 80 },
      footer: { src: "assets/img/logo-exemplo.png", width: 180, height: 80 },
      sidebar: { src: "assets/img/logo-exemplo.png", width: 520, height: 230 },
    },
    affiliations: [],
  },
  institution: { name: "Universidade Exemplo", acronym: "UE" },
  location: { cityName: "Cidade" },
  theme: "theme.css",
  redirects: [{ from: "/previsao.html", to: "/mapas_interativos.html", status: 301 }],
};
```

Uma afiliação aceita `kind: "image"` com `src`, dimensões e `webp` opcional, ou `kind: "text"` com `institution`. Ambas exigem `name` e `href`.

O destino de cada redirect deve ser uma página declarada na própria publicação. Para redirecionar a uma âncora, use `hash: "secao"` sem `#`.

### 2. Território

Reutilize um módulo existente quando o estado for o mesmo. Para um estado novo, adicione o contorno em `site/assets/data/br_<uf>.json` e crie `src/territories/<uf>.js`.

O contorno fica em `site/assets/data/` — e não dentro da publicação — porque um território é reutilizável: duas publicações no mesmo estado compartilham o mesmo arquivo. Ainda assim, cada bundle leva apenas o contorno do seu próprio território.

```js
"use strict";

module.exports = {
  id: "pe",
  kind: "state",
  code: "PE",
  name: "Pernambuco",
  regionPhrase: "região de Pernambuco e entorno",
  terrainExample: "o Planalto da Borborema",
  boundaryAsset: "assets/data/br_pe.json",
  viewport: {
    center: [-8.3, -37.8],
    zoom: 6,
    fitBoundary: true,
    fitMaxZoom: 7,
  },
};
```

O contorno deve ser um `FeatureCollection` com `Polygon` ou `MultiPolygon` válido e a sigla do estado nas propriedades. O build valida a geometria e calcula seus limites.

### 3. Dataset

Crie ou reutilize `src/datasets/<produto>.js`. Esse módulo descreve o contrato dos dados consumidos. Os caminhos abaixo são fictícios e servem somente para dados próprios ou fixtures artificiais; não são instruções de coleta em produção.

```js
"use strict";

module.exports = {
  id: "exemplo-wrf",
  attribution: "LAB-UE",
  paths: {
    manifest: "dados-exemplo/manifest.json",
    values: "dados-exemplo/valores",
    grids: "dados-exemplo/grades",
    // Opcional: a janela móvel de 7 dias reescrita a cada hora pelo deploy.
    // Exigida pela variante interativa da página de monitoramento
    // (`templateSource("pages/monitoring-live.html")`).
    monitoring: "dados-exemplo/monitoramento",
    // Opcional: os PNGs da estação. Default `assets/graphs` — o único caminho
    // de dataset que legitimamente vive sob o `assets/` do build.
    graphs: "assets/graficos-exemplo",
    // Opcional: distribuições observadas pré-calculadas da página de
    // climatologia. Como as saídas do WRF, é dado operacional — fica fora do
    // git e chega pelo deploy. Oferecer a página exige declarar este caminho; o
    // caminho sem a página não é recusado.
    climatology: "dados-exemplo/climatologia",
    // Opcional: a imagem da câmera all-sky, o mapa de sensibilidade da rede
    // sobre ela e o payload do gráfico Kt × Kd da página de condição do céu.
    // Também é dado operacional, fora do git e entregue no deploy. Oferecer a
    // página exige declarar este caminho; o caminho sem a página não é recusado.
    sky: "dados-exemplo/ceu",
    // Opcional: as médias por hora local do WRF, com manifesto e grades
    // próprios. Oferecer a página de médias anuais exige declarar este caminho.
    annualMeans: "dados-exemplo/medias-anuais",
  },
  timeline: {
    defaultMaxLayer: 72,
    initialIndex: 7,
    stepHours: 1,
    utcOffsetHours: -3,
  },
  defaultDomain: "D01",
  domains: [
    {
      id: "D01",
      label: "PE/NE",
      longLabel: "Pernambuco/Nordeste",
      center: [-8.3, -37.8],
      zoom: 5.5,
      resolution: "27 km",
      description: "Escala sinótica e regional.",
      cumulusParameterized: true,
    },
  ],
};
```

`timeline.defaultMaxLayer` é o `index_max` da rodada publicada, com o índice 0 na inicialização, e o horizonte que as páginas declaram é `defaultMaxLayer × stepHours`, conferido pelo `build:check` contra o [manifesto](../../Architecture.md#manifest-de-dados-e-ciclo-de-vida-da-rodada) só na publicação padrão.

`defaultDomain` deve existir em `domains`. Os IDs são parte dos nomes dos arquivos operacionais e não devem ser usados apenas como labels de interface.

Um `paths` que aponte para um diretório de dados novo precisa ganhar a própria regra no `.gitignore`. As regras de hoje nomeiam um a um os seis diretórios existentes (`JSON`, `GeoJSON`, `Climatologia`, `Monitoramento`, `Ceu` e `MediasAnuais`) e ignoram cada um por diretório, `site/<dir>/*` com a exceção `!site/<dir>/.keep`, porque além de JSON chegam ali `.series.bin`, imagens do céu e os temporários `.{nome}.tmp-{pid}` do pipeline. Por isso um diretório novo **não** é ignorado por herança — e dado operacional do laboratório nunca entra no git. As mecânicas estão em [Organização De Pastas](../../Architecture.md#organização-de-pastas).

Campos opcionais do dataset: `generator` (nome da CLI que produz os dados), `model` (o namelist WRF descrito na documentação do WebGIS) e `observations`, que alimenta a página de monitoramento:

```js
observations: {
  charts: [{ id: "temperatura", title: "Temperatura", src: "assets/graphs/temperatura.png" }],
},
```

`skyCameraCredit` é um texto HTML opcional com a origem e o agradecimento pelas imagens da câmera. O slot `{{SKY_CAMERA_CREDIT}}` o exibe junto das imagens na página Céu; publicações sem esse crédito deixam o slot vazio.

`runNotes`, também opcional, guarda o texto que só vale para a rodada publicada pelo dataset: data da rodada, números medidos, comparação com a estação. Cada chave preenche um slot `{{RUN_NOTE_*}}` dos templates compartilhados, registrado em `RUN_NOTE_SLOTS` (`scripts/site-builder/renderer.js`). O valor é HTML inserido sem escape. Um dataset que não declara a chave publica o slot vazio, então o texto em volta do slot precisa continuar correto sem a nota. O `build:check` recusa a nota que não aparece em nenhuma página da própria publicação e a que aparece na publicação de outro dataset: texto pinado a uma rodada não entra direto em `src/template/`.

A rota `monitoring` tem duas implementações e o build cobra a fonte de dados de cada uma. A estática (`pages/monitoring.html`, a fonte padrão de `page("monitoring")`) desenha os PNGs de `observations`, abre cada um num modal do Bootstrap e é **recusada** sem `observations.charts` e sem o `bootstrap.bundle.min.js` em `vendorScripts`. A interativa (`source: templateSource("pages/monitoring-live.html")`, que é a de ufba) lê `paths.monitoring` e é recusada sem esse caminho. Ou declare a fonte que a variante escolhida exige, ou não ofereça a página. Do mesmo modo, a página `climatology` exige `paths.climatology`: o build recusa a página sem o caminho, porque ela sozinha só produziria um 404 no console. O caminho sem a página é aceito. O mesmo vale para `sky` e `paths.sky` e para `annual-means` e `paths.annualMeans`: cada um desses tipos declara em `page-types.js` o caminho que exige, em `requiresDatasetPath`. Os PNGs são reescritos no lugar pela estação de cada laboratório e ficam fora dos bundles: associe-os no deploy, como os diretórios de `dataset.paths`.

### 4. Páginas

O catálogo em `src/template/page-types.js` contém os tipos `home`, `monitoring`, `sky`, `team`, `climatology`, `forecast`, `energy` e `annual-means`. O `annual-means` (`medias_anuais.html`) é o WebGIS das médias anuais do WRF por hora local, com contexto de mapa próprio e dados em `paths.annualMeans`; a UFES o publica com `indexable: false` enquanto ele roda sobre dados de teste. `page()` preenche arquivo, layout e fonte comum quando disponíveis. `home` e `team` exigem conteúdo próprio da publicação.

```js
"use strict";

const { page, siteSource } = require("../../template/page-types");

module.exports = [
  page("home", {
    source: siteSource("pages/index.html"),
    seo: {
      h1: "LAB — Laboratório Exemplo",
      title: "LAB — Laboratório Exemplo · UE",
      description: "Pesquisa e previsão meteorológica da Universidade Exemplo.",
    },
  }),
  page("forecast", {
    seo: {
      title: "LAB — Mapas Interativos WRF · UE",
      description: "Previsões meteorológicas interativas para Pernambuco.",
    },
  }),
];
```

O array é a fonte da verdade para HTMLs, navbar, rodapé e sitemap dessa publicação. Para ocultar uma página do menu sem removê-la, passe `nav: false`. Para personalizar uma entrada, informe `nav: { label, icon, order, elementId }`; ordem e IDs precisam ser únicos.

Um fragmento exclusivo pode ser anexado a uma página comum:

```js
page("monitoring", {
  append: [siteSource("fragments/funding.html")],
  seo: {
    title: "LAB — Monitoramento Ambiental · UE",
    description: "Monitoramento ambiental da última semana registrada pela estação.",
  },
});
```

### 5. Tema E Composição

Copie um `theme.css` existente e substitua todos os tokens de identidade, inclusive os accents do modo escuro. Esse arquivo aceita somente um bloco `:root` com custom properties do contrato em `scripts/site-builder/theme-contract.js`; estilos estruturais pertencem ao CSS compartilhado. O build publica apenas o tema selecionado como `site/assets/css/site-theme.css`; não coloque seletores condicionais por publicação no CSS comum.

O contrato tem duas metades. Os tokens **obrigatórios** toda publicação declara. Os **opcionais** cada publicação declara se quiser: quem não declara herda o fallback embutido no CSS compartilhado, então adotar uma cor própria não obriga as outras publicações a mudar nada. É por aí que se ajusta a rampa de superfície do WebGIS e as cores dos gráficos, sem tocar em `maps.css`.

Duas armadilhas conhecidas: os tokens de gráfico são lidos em runtime por `assets/js/charts-manager.js`, não por CSS; e o modo escuro tem especificidade maior que `:root`, então para re-skinar um gráfico nos dois modos é preciso declarar o par claro **e** escuro (por exemplo `--chart-legend-color` e `--chart-legend-dark-color`).

`--primary-color` e `--secondary-color` são aliases estruturais de `--brand-primary` e `--brand-secondary`, portanto não devem ser repetidos no tema. As cores com companheiro `*-rgb` usam hexadecimal simples e o guard confirma que os canais correspondem. `npm run lint:themes` valida todos os temas, procura acoplamento por publicação no CSS comum e protege a ordem da cascata.

`site.js` apenas compõe os módulos:

```js
"use strict";

const identity = require("./identity");
const pages = require("./pages");
const dataset = require("../../datasets/exemplo-wrf");
const territory = require("../../territories/pe");

module.exports = { ...identity, territory, dataset, pages };
```

### 6. Validar

```bash
npm run sites:list
npm run build -- --site=exemplo
npm run format                   # o format:check do CI cobre src/**/*.{css,js,html}
npm run lint:themes
git add src/sites/exemplo site   # o build:check recusa saída gerada não versionada (inclui site/assets/img)
make ci                          # o que o GitHub Actions roda
```

`sites:list` confirma a descoberta. O build individual grava em `site/`; `build:check` percorre todas as publicações, valida o HTML e os dois subsets vendor de cada uma, e restaura a padrão em `site/` ao final. `make ci` é o conjunto completo — `build:check`, `build:all`, `format:check`, os cinco linters, `lint:html`, `lint:links` (este reconstrói e rastreia todas as publicações) e `npm run check:audit`. O CI executa também `npm run test:server`; `npm test` verifica as interações no navegador somente localmente.

O `git add` não é detalhe: `build:check` recusa saída gerada não versionada e compara `site/` com um build limpo da publicação padrão. Commite `site/` junto com a publicação nova.

### Bootstrap e Font Awesome são subsets compartilhados

O CSS do Bootstrap é purgado e a fonte do Font Awesome é um subset — os dois cobrem exatamente o que as publicações existentes usam. Uma página nova com uma classe Bootstrap ou um ícone inédito exige regenerar:

```bash
npm run purge:bootstrap                  # classe Bootstrap nova
# ícone novo: siga scripts/subset-fontawesome.md (precisa de Python + fonttools + brotli) e depois npm run subset:icons-css
```

Regenerar o Bootstrap purgado reescreve um arquivo carimbado por hash de conteúdo — então o `?v=` muda e o HTML commitado de **todas** as publicações muda junto. Regenerar o subset do Font Awesome reescreve `fa-solid-900.woff2` e `subset-glyphs.json`, servidos sem `?v=`, e `fa.subset.min.css`, que também tem hash de conteúdo — o HTML de todas as publicações muda do mesmo jeito. É esperado; commite tudo no mesmo passo. Se preferir evitar, reutilize as classes e os ícones já presentes: `npm run build:check` acusa cada ausência com o nome exato.

## Criar Uma Página Compartilhada

Salve o conteúdo sem `<html>`, `<head>`, navbar ou footer em `src/template/pages/<nome>.html`. Depois declare a página nas publicações que devem oferecê-la:

```js
const { customPage, templateSource, siteSource } = require("../../template/page-types");

customPage({
  id: "about-project",
  file: "projeto.html",
  layout: "institutional",
  source: templateSource("pages/projeto.html"),
  styles: [siteSource("styles/projeto.css")],
  seo: {
    h1: "Sobre o projeto",
    title: "Sobre o projeto · LAB",
    description: "Objetivos, metodologia e resultados do projeto.",
  },
  nav: {
    label: "Projeto",
    icon: "fa-circle-info",
    order: 60,
    elementId: "nav-projeto",
  },
});
```

Use `siteSource("pages/projeto.html")` no lugar de `templateSource()` quando a página for exclusiva ou tiver redação diferente. Se o mesmo formato estrutural passar a ser usado por muitas publicações, adicione um tipo ao catálogo `PAGE_TYPES`; para uma rota isolada, prefira `customPage()`.

`styles` é opcional. Use `siteSource("styles/arquivo.css")` para CSS pertencente apenas à publicação, `templateSource("styles/arquivo.css")` para uma fonte compartilhada, ou um caminho existente sob `site/assets/css/` para um módulo estático comum. Fontes de `src/` são copiadas para `assets/css/generated/` somente quando a página selecionada as usa; assim, CSS da UFES não vaza para o bundle UFBA. Componentes reutilizáveis continuam em `components.css`. O renderer insere esses arquivos antes de `theme.css`, preservando os overrides de light/dark mode. O layout `webgis` já declara o Leaflet e o `maps.css` por conta própria, então uma `customPage()` com esse layout não nasce sem o CSS de mapa.

`scripts` e `vendorScripts` declaram o JavaScript exclusivo da página. Ao contrário de `styles`, os dois aceitam **apenas caminhos já publicados** sob `site/assets/js/` e `site/assets/vendor/`: `site/assets/js/` é fonte versionada, não saída do build, então não há o que copiar para um diretório gerado. O build carimba `?v=<hash de conteúdo>` nos próprios e deixa o vendor em paz, então um `?v=` escrito à mão é aceito só no vendor. As tags saem com `defer`, os vendorizados antes dos próprios, e o slot `{{pageScripts}}` fica **depois** de `{{> scripts}}` no layout — scripts `defer` executam na ordem do documento, e é isso que garante os vendorizados da página, como o Chart.js, e o `references.js` definidos quando o módulo da página roda. Uma página que declara scripts sob um layout sem o slot é **recusada** no build em vez de ir ao ar com os controles mortos.

```js
page("climatology", {
  vendorScripts: ["assets/vendor/chartjs/chart.min.js?v=3.9.1"],
  scripts: ["assets/js/climatologia.js"],
  seo: { title: "…", description: "…" },
});
```

## Saídas

- `site/`: saída compatível e implantável de uma publicação por vez. Os HTMLs são substituídos conforme `pages.js`; dados operacionais já presentes não são apagados.
- `dist/<id>/`: bundles criados por `npm run build:all`. Contêm o frontend estático de cada publicação, mas omitem o manifest e os diretórios operacionais configurados em `dataset.paths` para não duplicar rodadas WRF grandes.

Antes do deploy, associe ao bundle os dados e gráficos operacionais produzidos para a publicação. O build escolhe o frontend; ele não transforma nem transfere dados meteorológicos.

## Limites de publicação científica

A amostra pública de Kt × Kd tem até 5.000 pontos e no máximo 25% do conjunto.
As estatísticas agregadas continuam completas. O Monitoramento preserva a resolução
de 5 minutos e a interação dos gráficos; Céu e Monitoramento não oferecem CSV
de observações. A geração completa para artigos usa o acervo local autorizado do
pesquisador. Procedimentos internos de aquisição e acesso não são documentados
neste repositório.
