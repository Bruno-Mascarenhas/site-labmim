import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "playwright/test";

const siteRoot = path.resolve(process.env.SITE_TEST_ROOT ?? "site");
const origin = "http://research.test";
const observed = { n: 3, counts: [1, 2], density: [0.33333, 0.66667], stats: {}, below: 0, above: 0 };
const model = { n: 3, counts: [2, 1], density: [0.66667, 0.33333], stats: {}, below: 0, above: 0 };
const fixtures = {
  "/Monitoramento/monitoring.json": {
    format: "labmim-monitoring-v1",
    version: "fixture",
    window: { start: "2026-01-01T00:00:00", end: "2026-01-02T00:00:00" },
    charts: [
      {
        id: "temperatura",
        title: "Temperatura artificial",
        unit: "°C",
        kind: "line",
        series: [{ id: "t", label: "Temperatura", hue: "net", direction: "down" }],
        layers: {
          raw: {
            axis: { start: "2026-01-01T12:00:00", step_minutes: 5, count: 3 },
            series: { t: [22, 24, 23] },
          },
          hourly: null,
          wrf: null,
        },
        caveats: [],
      },
    ],
  },
  "/Climatologia/manifest.json": {
    version: "fixture",
    selector: ["observed_all", "wrf_all"],
    subsets: [
      { id: "observed_all", source: "station", label: "Observações" },
      { id: "wrf_all", source: "wrf", label: "WRF" },
    ],
    variables: [{ id: "air_temperature", label: "Temperatura artificial", file: "air_temperature.json" }],
  },
  "/Climatologia/air_temperature.json": {
    id: "air_temperature",
    label: "Temperatura artificial",
    unit: "°C",
    chart: "histogram",
    edges: [20, 21, 22],
    subsets: { observed_all: observed, wrf_all: model },
  },
  "/Ceu/ktkd.json": {
    schema: "labmim-ktkd-v1",
    version: "fixture",
    period: { n: 40 },
    density: {
      kt_edges: [0, 0.5, 1],
      kd_edges: [0, 0.5, 1],
      counts: [
        [0, 20],
        [20, 0],
      ],
      max_count: 20,
      n_outside: 0,
    },
    points_file: { name: "ktkd_sample.json", n: 2, population_n: 40, sampling: "stable-hash-v1" },
    models: [],
    caveats: [],
  },
  "/Ceu/ktkd_sample.json": {
    schema: "labmim-ktkd-sample-v1",
    version: "fixture",
    population_n: 40,
    sampling: "stable-hash-v1",
    points_format: ["kt", "kd", "condition"],
    points: [
      [0.2, 0.8, 1],
      [0.6, 0.4, 3],
    ],
  },
};

const researchFixtures = {
  "/Ceu/research/ktkd.json": {
    ...fixtures["/Ceu/ktkd.json"],
    points_file: { name: "ktkd_points.json", n: 40, population_n: 40, sampling: "complete" },
  },
  "/Ceu/research/ktkd_points.json": {
    schema: "labmim-ktkd-research-v1",
    version: "fixture",
    population_n: 40,
    sampling: "complete",
    points_format: ["kt", "kd", "t", "condition"],
    points: Array.from({ length: 40 }, (_, index) => [
      0.2 + index * 0.001,
      0.8 - index * 0.001,
      new Date(Date.UTC(2026, 0, 1, index)).toISOString().replace(".000Z", ""),
      1,
    ]),
  },
  "/Climatologia/research/manifest.json": {
    ...fixtures["/Climatologia/manifest.json"],
    selector: ["observed_all", "wrf_all", "wrf_djf"],
    subsets: [
      ...fixtures["/Climatologia/manifest.json"].subsets,
      { id: "wrf_djf", source: "wrf", label: "WRF — verão" },
    ],
  },
  "/Climatologia/research/air_temperature.json": {
    ...fixtures["/Climatologia/air_temperature.json"],
    subsets: { observed_all: observed, wrf_all: model, wrf_djf: model },
  },
};

async function openPage(page, name, overrides = {}, pageOrigin = origin) {
  const pageFixtures = { ...fixtures, ...overrides };
  const requested = [];
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    requested.push(url.pathname);
    if (url.origin !== pageOrigin) return route.abort();
    if (url.pathname.startsWith("/Ceu/") && /\.(jpg|png)$/.test(url.pathname)) {
      return route.fulfill({ path: path.join(siteRoot, "assets/vendor/leaflet/images/marker-icon.png") });
    }
    const fixture = pageFixtures[url.pathname];
    if (fixture) return route.fulfill({ json: fixture });
    if (/^\/(Monitoramento|Climatologia|Ceu|JSON|GeoJSON)\//.test(url.pathname)) return route.fulfill({ status: 404 });
    const file = path.resolve(siteRoot, `.${url.pathname}`);
    if (!file.startsWith(`${siteRoot}${path.sep}`)) return route.abort();
    await route.fulfill({ path: file });
  });
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.goto(`${pageOrigin}/${name}`);
  return requested;
}

function samplePoints(page) {
  return page.getByRole("button", { name: "Pontos (amostra)", exact: true });
}

test("monitoramento mantém ampliação sem oferecer CSV mesmo após trocar o período", async ({ page }) => {
  await openPage(page, "monitoring.html");
  const card = page.locator("#monitor-card-temperatura");
  await expect(card.locator("canvas")).toBeVisible();
  await expect(card.getByRole("button", { name: /CSV/ })).toHaveCount(0);
  await page.getByRole("button", { name: "24 horas", exact: true }).click();
  await expect(card.getByRole("button", { name: /CSV/ })).toHaveCount(0);
  await card.getByRole("button", { name: /Ampliar/ }).click();
  await expect(page.locator("dialog canvas")).toBeVisible();
});

test("Kt × Kd mantém a amostra interativa sem oferecer CSV", async ({ page }) => {
  await openPage(page, "ceu.html");
  await expect(page.locator("#ceuAmpliar")).toBeEnabled();
  await expect(page.getByRole("button", { name: /CSV/ })).toHaveCount(0);
  await samplePoints(page).click();
  await samplePoints(page).click();
  await expect(page.getByRole("button", { name: /CSV/ })).toHaveCount(0);
  await page.locator("#ceuAmpliar").click();
  await expect(page.locator("dialog canvas")).toBeVisible();
});

test("Kt × Kd distingue o tamanho da amostra do registro completo", async ({ page }) => {
  await openPage(page, "ceu.html");

  await expect(page.locator("#ceuPontosNota")).toContainText("amostra de 2 das 40 horas");
});

test("histórico carrega sem solicitar o cartão do modelo", async ({ page }) => {
  const requested = await openPage(page, "ceu.html");
  await expect(page.locator("#ceuCanvas")).toBeVisible();

  expect(requested).not.toContain("/Ceu/model.json");
});

test("estimativa da imagem usa os dados do quadro sem depender do cartão do modelo", async ({ page }) => {
  await openPage(page, "ceu.html", {
    "/Ceu/frame.json": {
      version: "fixture",
      captured_at: "2026-01-01T12:00:00",
      status: { scored: true },
      image: { file: "allsky.jpg" },
      prediction: { dhi_w_m2: 40, kindex: 0.75, sky: { condition: 4 } },
    },
  });

  await expect(page.locator("#ceuModelos")).toHaveText(/Só imagem.*Irradiância difusa.*40,0.*W\/m².*IV.*claro.*0,750/);
});

test("imagem sem previsão disponível não exibe estimativas de modelo", async ({ page }) => {
  await openPage(page, "ceu.html", {
    "/Ceu/frame.json": {
      version: "fixture",
      captured_at: "2026-01-01T12:00:00",
      status: { scored: false },
      image: { file: "allsky.jpg" },
    },
  });
  await page.locator("#ceuMediaBruto img").waitFor({ state: "visible" });

  await expect(page.locator("#ceuModelos")).toBeHidden();
});

function twoModelFrame({ sensor = {} } = {}) {
  const imageOnly = { dhi_w_m2: 66.2, kindex: 0.993, sky: { condition: 4 } };
  return {
    version: "fixture",
    captured_at: "2026-01-01T12:00:00",
    status: { scored: true },
    image: { file: "allsky.jpg" },
    prediction: imageOnly,
    models: [
      {
        id: "image_only",
        inputs: ["image"],
        available: true,
        prediction: imageOnly,
        maps: {
          features: { file: "features_image_only.png", sha256_12: "featuresimg" },
          sensitivity: {
            file: "sensitivity_image_only.png",
            sha256_12: "sensitivity1",
            target: "dhi",
            full_strength_change: 6.05,
            shared_scale: true,
          },
        },
      },
      {
        id: "image_ghi",
        inputs: ["image", "ghi"],
        available: true,
        prediction: { dhi_w_m2: 68, kindex: null, sky: null },
        measured: { ghi_w_m2: 519.8 },
        maps: {
          features: { file: "features_image_ghi.png", sha256_12: "featuresghi1" },
          sensitivity: { file: "sensitivity_image_ghi.png", sha256_12: "sensitivity2", target: "dhi" },
        },
        ...sensor,
      },
    ],
  };
}

const sensorWaiting = {
  available: false,
  prediction: null,
  reason_pt: "a leitura da estação para este horário ainda não chegou",
  maps: { features: null, sensitivity: null },
};

test("os dois modelos aparecem com o nome de cada um", async ({ page }) => {
  await openPage(page, "ceu.html", { "/Ceu/frame.json": twoModelFrame() });

  await expect(page.locator("#ceuModelos .sky-model-name")).toHaveText(["Só imagem", "Imagem + sensores"]);
});

test("cada modelo diz o que lê", async ({ page }) => {
  await openPage(page, "ceu.html", { "/Ceu/frame.json": twoModelFrame() });

  await expect(page.locator('[data-model="image_ghi"] .sky-model-inputs li')).toHaveText([
    "Foto do céu",
    "Radiação global medida",
  ]);
});

test("o modelo com sensores mostra a global que leu", async ({ page }) => {
  await openPage(page, "ceu.html", { "/Ceu/frame.json": twoModelFrame() });

  await expect(page.locator('[data-model="image_ghi"]')).toContainText(/Global medida na estação\s*520 W\/m²/);
});

test("o modelo com sensores sem leitura da estação diz por que não estima", async ({ page }) => {
  await openPage(page, "ceu.html", { "/Ceu/frame.json": twoModelFrame({ sensor: sensorWaiting }) });

  await expect(page.locator('[data-model="image_ghi"] .sky-model-pending')).toHaveText(
    "A leitura da estação para este horário ainda não chegou."
  );
});

test("a camada Padrões sobrepõe à foto o mapa do modelo só imagem", async ({ page }) => {
  await openPage(page, "ceu.html", { "/Ceu/frame.json": twoModelFrame() });

  await page.locator('#ceuVisorCamada [data-choice="features"]').click();

  await expect(page.locator("#ceuMediaBruto .sky-frame-overlay")).toHaveAttribute("src", /features_image_only\.png/);
});

test("escolher o modelo com sensores troca o mapa sobreposto", async ({ page }) => {
  await openPage(page, "ceu.html", { "/Ceu/frame.json": twoModelFrame() });
  await page.locator('#ceuVisorCamada [data-choice="features"]').click();

  await page.locator('#ceuVisorModelo [data-choice="image_ghi"]').click();

  await expect(page.locator("#ceuMediaBruto .sky-frame-overlay")).toHaveAttribute("src", /features_image_ghi\.png/);
});

test("a camada com mistura em 100% continua por cima da foto", async ({ page }) => {
  await openPage(page, "ceu.html", { "/Ceu/frame.json": twoModelFrame() });
  await page.locator('#ceuVisorCamada [data-choice="features"]').click();

  await page.locator("#ceuOpacidade").fill("100");
  await expect(page.locator("#ceuMediaBruto .sky-frame-overlay")).toHaveCSS("opacity", "1");

  const topmost = await page.locator("#ceuMediaBruto").evaluate((media) => {
    media.scrollIntoView({ block: "center", behavior: "instant" });
    const box = media.getBoundingClientRect();
    return document.elementsFromPoint(box.x + box.width / 2, box.y + box.height / 2)[0].className;
  });
  expect(topmost).toContain("sky-frame-overlay");
});

test("a camada Influência mostra a escala comum aos dois modelos", async ({ page }) => {
  await openPage(page, "ceu.html", { "/Ceu/frame.json": twoModelFrame() });

  await page.locator('#ceuVisorCamada [data-choice="sensitivity"]').click();

  await expect(page.locator("#ceuEscalaMaximo")).toHaveText("6,1 W/m²");
});

test("o modelo sem mapa fica indisponível no seletor do visor", async ({ page }) => {
  await openPage(page, "ceu.html", { "/Ceu/frame.json": twoModelFrame({ sensor: sensorWaiting }) });

  await page.locator('#ceuVisorCamada [data-choice="features"]').click();

  await expect(page.locator('#ceuVisorModelo [data-choice="image_ghi"]')).toBeDisabled();
});

test("um quadro publicado sem mapa de padrões não oferece essa camada", async ({ page }) => {
  await openPage(page, "ceu.html", {
    "/Ceu/frame.json": {
      version: "fixture",
      captured_at: "2026-01-01T12:00:00",
      status: { scored: true },
      image: { file: "allsky.jpg" },
      prediction: { dhi_w_m2: 40, kindex: 0.75, sky: { condition: 4 } },
      attribution: { file: "attribution.png", sha256_12: "attribution1" },
    },
  });

  await expect(page.locator("#ceuVisorCamada button")).toHaveText(["Foto", "Influência"]);
});

for (const { scale, label } of [
  { scale: "raw", label: "irradiância difusa horizontal prevista (escala crua)" },
  { scale: "corrected", label: "irradiância difusa horizontal prevista" },
]) {
  test(`histórico recente identifica a escala ${scale} sem consultar o cartão do modelo`, async ({ page }) => {
    await openPage(page, "ceu.html", {
      "/Ceu/timeline.json": {
        version: "fixture",
        label_scale: scale,
        axis: { start: "2026-01-01T12:00:00", step_minutes: 5 },
        series: { dhi_w_m2: [40, 42, 45], measured_dhi_w_m2: [41, 43, 46] },
      },
    });

    await expect(page.locator("#ceuLinhaLegenda li").first()).toHaveText(label);
  });
}

for (const { position, label } of [
  { position: 0, label: "irradiância difusa horizontal prevista, só imagem" },
  { position: 1, label: "irradiância difusa horizontal prevista, imagem + sensores" },
]) {
  test(`histórico recente nomeia a curva ${label.split(", ")[1]}`, async ({ page }) => {
    await openPage(page, "ceu.html", {
      "/Ceu/timeline.json": {
        version: "fixture",
        label_scale: "corrected",
        axis: { start: "2026-01-01T12:00:00", step_minutes: 5 },
        series: { dhi_w_m2: [40, 42, 45], sensor_dhi_w_m2: [41, 44, 47] },
      },
    });

    await expect(page.locator("#ceuLinhaLegenda li").nth(position)).toHaveText(label);
  });
}

test("Kt × Kd aceita cinco mil pontos quando representam um quarto do registro", async ({ page }) => {
  await openPage(page, "ceu.html", {
    "/Ceu/ktkd.json": {
      ...fixtures["/Ceu/ktkd.json"],
      period: { n: 20000 },
      points_file: { name: "ktkd_sample.json", n: 5000, population_n: 20000, sampling: "stable-hash-v1" },
    },
    "/Ceu/ktkd_sample.json": {
      ...fixtures["/Ceu/ktkd_sample.json"],
      population_n: 20000,
      points: Array.from({ length: 5000 }, () => [0.2, 0.8, 1]),
    },
  });

  await samplePoints(page).click();

  await expect(page.locator("#ceuStatus")).toContainText("A linha horizontal marca Kd = 0,5");
  await expect(page.locator("#ceuPontosNota")).toContainText("amostra de 5.000 das 20.000 horas");
});

for (const { title, population, pointsFile } of [
  {
    title: "recusa amostras acima de cinco mil pontos",
    population: 24000,
    pointsFile: { name: "ktkd_sample.json", n: 5001, population_n: 24000, sampling: "stable-hash-v1" },
  },
  {
    title: "recusa amostras acima de um quarto do registro",
    population: 40,
    pointsFile: { name: "ktkd_sample.json", n: 11, population_n: 40, sampling: "stable-hash-v1" },
  },
  {
    title: "mantém a densidade sem buscar o antigo arquivo completo",
    population: 40,
    pointsFile: { name: "ktkd_points.json", n: 40 },
  },
]) {
  test(`Kt × Kd ${title}`, async ({ page }) => {
    const requested = await openPage(page, "ceu.html", {
      "/Ceu/ktkd.json": { ...fixtures["/Ceu/ktkd.json"], period: { n: population }, points_file: pointsFile },
    });

    await expect(page.locator("#ceuAmpliar")).toBeEnabled();
    await expect(samplePoints(page)).toHaveCount(0);
    expect(requested).not.toContain(`/Ceu/${pointsFile.name}`);
  });
}

test("Kt × Kd carrega somente a amostra ao ativar os pontos", async ({ page }) => {
  await openPage(page, "ceu.html");
  const response = page.waitForResponse(`${origin}/Ceu/ktkd_sample.json`);

  await samplePoints(page).click();

  expect((await response).ok()).toBe(true);
});

test("Kt × Kd rejeita uma amostra de outra versão preservando a densidade", async ({ page }) => {
  await openPage(page, "ceu.html", {
    "/Ceu/ktkd_sample.json": { ...fixtures["/Ceu/ktkd_sample.json"], version: "previous" },
  });

  await samplePoints(page).click();

  await expect(page.locator("#ceuStatus")).toContainText("outra versão");
  await expect(page.locator("#ceuAmpliar")).toBeEnabled();
});

test("Kt × Kd rejeita observações com datas dentro da amostra pública", async ({ page }) => {
  await openPage(page, "ceu.html", {
    "/Ceu/ktkd_sample.json": {
      ...fixtures["/Ceu/ktkd_sample.json"],
      points_format: ["kt", "kd", "t", "condition"],
      points: [
        [0.2, 0.8, "2026-01-01T12:00:00", 1],
        [0.6, 0.4, "2026-01-01T13:00:00", 3],
      ],
    },
  });

  await samplePoints(page).click();

  await expect(page.locator("#ceuStatus")).toContainText("não contém pontos compatíveis");
});

test("pesquisa local desenha todos os pontos sem acionar a amostra pública", async ({ page }) => {
  const requested = await openPage(page, "ceu.html?research=1", researchFixtures, "http://127.0.0.1");

  await expect(page.locator("#ceuCanvas")).toBeVisible();
  await expect(page.locator("#ceuPontosNota")).toContainText("todas as 40 horas");
  await expect(page.getByRole("button", { name: "Pontos (completos)", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await expect(page.locator("#ceuAmpliar")).toBeEnabled();
  expect(requested).toContain("/Ceu/research/ktkd_points.json");
  expect(requested).not.toContain("/Ceu/ktkd_sample.json");
});

test("pesquisa local não substitui dados completos ausentes pela amostra", async ({ page }) => {
  await openPage(
    page,
    "ceu.html?research=1",
    { ...researchFixtures, "/Ceu/research/ktkd_points.json": null },
    "http://127.0.0.1"
  );

  await expect(page.locator("#ceuStatus")).toContainText("não pôde ser baixado");
  await expect(samplePoints(page)).toHaveCount(0);
});

test("parâmetro de pesquisa no site remoto mantém a visualização pública", async ({ page }) => {
  const requested = await openPage(page, "ceu.html?research=1", researchFixtures);

  await expect(page.locator("#ceuPontosNota")).toContainText("amostra de 2 das 40 horas");
  expect(requested.some((pathname) => pathname.includes("/research/"))).toBe(false);
});

test("climatologia local oferece os recortes sazonais completos", async ({ page }) => {
  await openPage(page, "climatologia.html?research=1", researchFixtures, "http://127.0.0.1");

  await page.getByRole("button", { name: "WRF — verão", exact: true }).click();

  await expect(page.locator("#climaTitulo")).toContainText("WRF — verão");
  await expect(page.locator("#climaPeriodo")).toContainText("Pesquisa local: todos os recortes");
});

test("parâmetro de pesquisa não abre os recortes privados na climatologia remota", async ({ page }) => {
  await openPage(page, "climatologia.html?research=1", researchFixtures);

  await expect(page.locator("#climaTitulo")).toContainText("Observações");
  await expect(page.getByRole("button", { name: "WRF — verão", exact: true })).toHaveCount(0);
});

test("climatologia permite CSV somente do recorte WRF", async ({ page }) => {
  await openPage(page, "climatologia.html");
  await expect(page.locator("#climaTitulo")).toContainText("Observações");
  await expect(page.locator("#climaExport")).toBeDisabled();
  await page.getByRole("button", { name: "WRF", exact: true }).click();
  await expect(page.locator("#climaExport")).toBeEnabled();
  const downloadEvent = page.waitForEvent("download");
  await page.locator("#climaExport").click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe("climatologia_air_temperature_wrf_all.csv");
  const downloaded = await download.path();
  if (!downloaded) throw new Error("CSV não foi gravado");
  expect(await readFile(downloaded, "utf8")).toContain("20 – 21;2;0,66667");
  await page.getByRole("button", { name: "Observações", exact: true }).click();
  await expect(page.locator("#climaExport")).toBeDisabled();
});

test("reativar o botão na página não exporta observações da climatologia", async ({ page }) => {
  await openPage(page, "climatologia.html");
  await expect(page.locator("#climaTitulo")).toContainText("Observações");
  await page.evaluate(() => {
    URL.createObjectURL = () => {
      throw new Error("Exportação de observações foi acionada");
    };
    const button = document.querySelector("#climaExport");
    if (!button) throw new Error("Botão CSV ausente");
    button.disabled = false;
    button.click();
  });
});

test("climatologia não solicita arquivos fora do diretório de dados", async ({ page }) => {
  // Arrange
  const manifest = fixtures["/Climatologia/manifest.json"];
  const variable = { ...manifest.variables[0], file: "../Monitoramento/monitoring.json" };

  // Act
  const requested = await openPage(page, "climatologia.html", {
    "/Climatologia/manifest.json": { ...manifest, variables: [variable] },
  });
  await page
    .locator("#climaStatus")
    .filter({ hasText: /não puderam ser lidos/ })
    .waitFor({ timeout: 3000 });

  // Assert
  expect(requested).not.toContain("/Monitoramento/monitoring.json");
});

test("foto do céu ignora caminhos fora do diretório de imagens", async ({ page }) => {
  // Arrange
  const frame = twoModelFrame();
  frame.image.file = "../assets/vendor/leaflet/images/marker-icon.png";

  // Act
  await openPage(page, "ceu.html", { "/Ceu/frame.json": frame });

  // Assert
  await expect(page.locator(".sky-frame-photo")).toHaveAttribute("src", /^Ceu\/allsky\.jpg\?/);
});

test("céu omite camada cujo arquivo aponta para um subdiretório", async ({ page }) => {
  // Arrange
  const frame = twoModelFrame({ sensor: sensorWaiting });
  frame.models[0].maps.features.file = "research/features.png";

  // Act
  await openPage(page, "ceu.html", { "/Ceu/frame.json": frame });
  await page.locator(".sky-frame-photo").waitFor();

  // Assert
  await expect(page.locator('#ceuVisorCamada [data-choice="features"]')).toHaveCount(0);
});

test("editor solar descarta parâmetros não numéricos do armazenamento local", async ({ page }) => {
  // Arrange
  await page.addInitScript(() => {
    localStorage.setItem("meteoMapCustomParameters", JSON.stringify({ solar_panelEfficiency: "18 por cento" }));
  });
  const grid = { format: "grid-edges-v1", shape: [1, 1], lon_edges: [-40, -37], lat_edges: [-14, -11] };

  // Act
  await openPage(page, "potenciais_energeticos.html", {
    "/JSON/manifest.json": { version: "fixture", index_min: 7, index_max: 7 },
    "/GeoJSON/D01.grid.json": grid,
    "/JSON/D01_SWDOWN_007.json": { values: [500] },
  });
  await page.locator("#map").press("Enter");

  // Assert
  await expect(page.locator(".parameter-solar-panelEfficiency")).toHaveValue("");
});

test("resumo do mapa não busca dados em outro diretório indicado pelo manifesto", async ({ page }) => {
  // Arrange
  const features = {
    domain_summary: { format: "domain-summary-v1", template: "Ceu/{domain}_{variable}.summary.json" },
  };

  // Act
  const requested = await openPage(page, "potenciais_energeticos.html", {
    "/JSON/manifest.json": { version: "fixture", index_max: 7, features },
    "/JSON/D01_SWDOWN_007.json": { values: [500] },
  });
  const toggle = page.locator("#variableOverviewToggle");
  if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
  await page
    .locator("#variablePreviewStats .variable-preview-stat")
    .first()
    .waitFor({ state: "attached", timeout: 4000 });

  // Assert
  expect(requested).not.toContain("/Ceu/D01_SWDOWN.summary.json");
});

test("mapa ignora a camada de isóbaras quando o identificador contém caminho", async ({ page }) => {
  // Arrange
  const features = { isobar_overlay: { variable: "dados/ISOBARS", draw_over: ["TEMP"] } };

  // Act
  const firstFrame = page.waitForResponse("**/JSON/D01_TEMP_007.json?v=fixture");
  await openPage(page, "mapas_interativos.html", {
    "/JSON/manifest.json": { version: "fixture", index_max: 7, features },
    "/JSON/D01_TEMP_007.json": { values: [25] },
  });
  await firstFrame;

  // Assert
  await expect(page.locator("#isobarLayerToggle")).toBeHidden();
});
