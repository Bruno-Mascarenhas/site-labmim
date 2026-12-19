/**
 * Fields beyond the self-evident ones (id, label, unit, colors, scaleMin/Max):
 * - relatedVariables: companions fetched only on a cell click, never per frame.
 * - chartCompanions: extra SERIES the time-series modal loads with the variable.
 * - hideBelow: values strictly below stay unpainted instead of taking the
 *   palette's first color.
 * - accumulation: the pipeline publishes one file per timestep, so windows
 *   longer than a step are summed in the frontend over the N steps ending at
 *   the selected time.
 * - specificInfo(value, allValues): allValues holds the variable plus its
 *   relatedVariables.
 */

const BEAUFORT_FORCE_LOWER_BOUNDS_M_S = [0.3, 1.6, 3.4, 5.5, 8.0, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7];
const BEAUFORT_FORCE_DESIGNATIONS = [
  "Calmaria",
  "Bafagem",
  "Aragem",
  "Fraco",
  "Moderado",
  "Fresco",
  "Muito Fresco",
  "Forte",
  "Muito Forte",
  "Duro",
  "Muito Duro",
  "Tempestuoso",
  "Furacão",
];

const RAIN_HOURLY_SCALE_STOPS_MM = [0.1, 0.5, 1, 2.5, 5, 10, 20, 30, 50];
const RAIN_WINDOW_TOTAL_NO_RAIN_BELOW_MM = 0.01;

const TURBINE_CUT_IN_SPEED_M_S = 3;
const TURBINE_RATED_SPEED_M_S = 12;
const TURBINE_CUT_OUT_SPEED_M_S = 25;

const DRY_AIR_GAS_CONSTANT_J_KG_K = 287.05;
const VIRTUAL_TEMPERATURE_MIXING_RATIO_FACTOR = 0.61;
const KELVIN_AT_ZERO_CELSIUS = 273.15;
const PASCALS_PER_HECTOPASCAL = 100;
const GRAMS_PER_KILOGRAM = 1000;

const HEAT_INDEX_PRETEST_MIN_F = 80;
const HEAT_INDEX_ADJUSTMENT_MIN_TEMPERATURE_F = 80;
const HEAT_INDEX_DRY_ADJUSTMENT_MAX_HUMIDITY_PERCENT = 13;
const HEAT_INDEX_DRY_ADJUSTMENT_MAX_TEMPERATURE_F = 112;
const HEAT_INDEX_DRY_ADJUSTMENT_CENTER_TEMPERATURE_F = 95;
const HEAT_INDEX_DRY_ADJUSTMENT_HALF_WIDTH_F = 17;
const HEAT_INDEX_DRY_ADJUSTMENT_HUMIDITY_PERCENT_PER_F = 4;
const HEAT_INDEX_HUMID_ADJUSTMENT_MIN_HUMIDITY_PERCENT = 85;
const HEAT_INDEX_HUMID_ADJUSTMENT_MAX_TEMPERATURE_F = 87;
const HEAT_INDEX_HUMID_ADJUSTMENT_HUMIDITY_PERCENT_PER_F = 10;
const HEAT_INDEX_HUMID_ADJUSTMENT_TEMPERATURE_SPAN_F = 5;

const KILOJOULES_PER_WATT_HOUR = 3.6;
const JOULES_PER_KILOJOULE = 1000;
const SECONDS_PER_MINUTE = 60;
const NOMINAL_STEP_SECONDS = 3600;
const STEP_IRRADIATION_SCALE_MAX_KJ_M2 = 4320;

const SOLAR_STEP_ENERGY_SERIES = {
  energyBasis: "step",
  chartLabel: "Produção Energética do Passo",
  csvLabel: "Produção no passo pela irradiação",
};
const SOLAR_INSTANT_ENERGY_SERIES = {
  energyBasis: "instant",
  chartLabel: "Produção Estimada (fluxo × 1h)",
  csvLabel: "Produção em 1h estimada pelo fluxo instantâneo",
};
const WIND_INSTANT_ENERGY_SERIES = {
  energyBasis: "instant",
  chartLabel: "Produção Estimada (potência × 1h)",
  csvLabel: "Produção em 1h estimada pela potência instantânea",
};

function formatStepDuration(seconds) {
  const wholeSeconds = Math.round(seconds);
  const minutes = Math.floor(wholeSeconds / SECONDS_PER_MINUTE);
  const rest = wholeSeconds % SECONDS_PER_MINUTE;
  return rest ? `${minutes} min ${rest} s` : `${minutes} min`;
}

function stepEnergyItem(energyKjM2, stepSeconds, icon, { prefix = "Energia", decimals = 1 } = {}) {
  return {
    label: stepSeconds ? `${prefix} em ${formatStepDuration(stepSeconds)}` : `${prefix} do Passo`,
    value: energyKjM2.toFixed(decimals),
    unit: "kJ/m²",
    icon,
  };
}

function stepMeanFluxWM2(energyKjM2, stepSeconds) {
  return (energyKjM2 * JOULES_PER_KILOJOULE) / stepSeconds;
}

function getParameter(variableType, paramName, defaultValue) {
  if (typeof app === "undefined" || !app || !app.getCustomParameter) {
    return defaultValue;
  }

  try {
    const customValue = app.getCustomParameter(variableType, paramName);
    if (customValue !== null && customValue !== undefined) {
      return customValue;
    }
  } catch (e) {
    console.warn(`Error getting parameter: ${e.message}`);
  }

  return defaultValue;
}

/**
 * The EFFECTIVE window behind the painted field, not the selected one: the
 * first steps of a run have no earlier steps to close the window with, so the
 * sum falls short and dividing it by the selected 3h would overstate intensity.
 */
function getAccumulationHours(variableType, defaultHours = 1) {
  if (typeof app === "undefined" || !app || !app.getAccumulatedSteps) {
    return defaultHours;
  }

  try {
    return app.getAccumulatedSteps(variableType) ?? defaultHours;
  } catch (e) {
    console.warn(`Error getting accumulation window: ${e.message}`);
    return defaultHours;
  }
}

/**
 * Blue-to-red across a gold centre, lightness monotonic on each arm. Replaces `jet`, whose
 * lightness rises and falls twice and so draws bands the field does not have.
 *
 * The centre sits ON this region's usual temperatures, so it is the one stop that must not
 * be pale: RdYlBu's `#ffffbf` composited to 3.6 OKLab units over the basemap and washed the
 * common case out. The gold here clears 8, and 25 degC gets no hard edge it has not earned.
 */
const THERMAL_COLORS = [
  "#10197e",
  "#084f95",
  "#1c7cb2",
  "#45a9cd",
  "#75d5e8",
  "#fdcd62",
  "#f0b87f",
  "#e9772a",
  "#c2452a",
  "#950d27",
  "#560d20",
];

/**
 * A signed flux needs its neutral ON zero, and zero rarely sits mid-scale: sensible heat
 * runs -200..600, where a symmetric ramp would neutralise 200 W/m² and paint a real
 * downward flux like a real upward one. The bar spaces stops evenly, so they are
 * generated to land the neutral where zero actually falls.
 *
 * The neutral is a grey, not a white: at `fillOpacity` 0.45 white composites to 1.2 OKLab
 * units over the light basemap, so the sign change — the one feature the field exists to
 * show — was the least visible point on the map. Its lightness is the one that clears both
 * basemaps, the light tiles and the darkened ones under `.dark-theme`; a grey tuned to
 * either alone lands on top of the other. It clears 8 on both.
 */
function mixHex(from, to, t) {
  const channel = (offset) => {
    const a = parseInt(from.slice(offset, offset + 2), 16);
    const b = parseInt(to.slice(offset, offset + 2), 16);
    return Math.round(a + (b - a) * t)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

function sampleRamp(ramp, t) {
  const clamped = Math.min(1, Math.max(0, t));
  const position = clamped * (ramp.length - 1);
  const low = Math.floor(position);
  const high = Math.min(low + 1, ramp.length - 1);
  return mixHex(ramp[low], ramp[high], position - low);
}

const FLUX_NEUTRAL = "#b3b1ad";
const FLUX_NEGATIVE_RAMP = ["#012571", "#074b81", "#1f6e96", "#4890a7", FLUX_NEUTRAL];
const FLUX_POSITIVE_RAMP = [FLUX_NEUTRAL, "#c37155", "#be402b", "#a11e26", "#7d0224", "#53071f"];

/**
 * Stops are interpolated, so unless one lands exactly on zero the neutral is blended
 * away and the sign change stops being visible. Smallest count that lands it; nearest
 * fit when the ratio has none.
 */
function stepsLandingOnZero(zeroFraction, minSteps = 11, maxSteps = 41) {
  let best = minSteps;
  let bestError = Infinity;
  for (let steps = minSteps; steps <= maxSteps; steps += 1) {
    const exact = zeroFraction * (steps - 1);
    const error = Math.abs(exact - Math.round(exact));
    if (error < bestError - 1e-9) {
      best = steps;
      bestError = error;
      if (error < 1e-9) break;
    }
  }
  return best;
}

function fluxColorsAroundZero(scaleMin, scaleMax) {
  const span = scaleMax - scaleMin;
  const steps = stepsLandingOnZero(-scaleMin / span);
  const stops = [];
  for (let index = 0; index < steps; index += 1) {
    const value = scaleMin + (span * index) / (steps - 1);
    stops.push(
      value < 0
        ? sampleRamp(FLUX_NEGATIVE_RAMP, 1 - value / scaleMin)
        : sampleRamp(FLUX_POSITIVE_RAMP, value / scaleMax)
    );
  }
  return stops;
}

// Rain reads as water: it replaces the temperature ramp, which painted the heaviest
// rainfall in the red every other layer here uses for hot. Violet at the top is the
// rainfall convention, and is what keeps this from being one blue getting darker.
const RAIN_COLORS = ["#66e6f8", "#46cded", "#38b3dd", "#2d99cd", "#227fbe", "#1965b1", "#204b9f", "#243188", "#241570"];

/**
 * Three constraints hold for every ramp below.
 *
 * LIGHTNESS IS MONOTONIC — what separates these from a rainbow, and what keeps the map
 * readable in greyscale and under colour-blindness. Diverging ramps hold it per arm.
 *
 * THE LOW END IS LIGHT WITHOUT BEING PALE — the field paints at `fillOpacity` 0.45, which
 * leaves lightness a third of its range once composited over the basemap. A white low end
 * lands within 2 OKLab units of bare terrain, so the quietest values read as unpainted; a
 * dark one hazes the map, which is how viridis failed here for wind. Every ramp starts at
 * the palest its hue can be and still clear 6 units.
 *
 * CHROMA CARRIES THE SCALE — with lightness compressed, hue and saturation do most of the
 * separating, so the stops walk an OKLCH arc instead of resting on one hue.
 *
 * plasma, kept as-is for clearness: Smith & van der Walt (2015), matplotlib.
 */

// Shared by specific and relative humidity: they measure the same thing.
const MOISTURE_COLORS = [
  "#dbf363",
  "#99e36c",
  "#52ce7d",
  "#41b08f",
  "#31938c",
  "#237783",
  "#155d77",
  "#0f426a",
  "#07157d",
];

// Calm stays light, not blank; warm-at-high is the wind convention.
const WIND_COLORS = ["#fdd75c", "#f7b625", "#e7971f", "#d8770f", "#c95502", "#b23712", "#99151b", "#77091f", "#53081d"];

// Violet because no neighbouring field claims it; higher emission is the anomaly.
const EMISSIVITY_COLORS = [
  "#d5befa",
  "#cd9df6",
  "#c47fe2",
  "#b668c3",
  "#a651a5",
  "#963a88",
  "#84226b",
  "#6b184e",
  "#501035",
];

// Overcast dark, full sun bright — the ramp reads as the sky it describes.
const CLEARNESS_COLORS = [
  "#0d0887",
  "#4c02a1",
  "#7e03a8",
  "#a92395",
  "#cc4778",
  "#e66c5c",
  "#f89441",
  "#fdc328",
  "#f0f921",
];
// Shared by the four shortwave layers: comparing incoming against reflected only works
// if the same value wears the same colour in both.
const SHORTWAVE_COLORS = [
  "#fddc5a",
  "#f5bb26",
  "#e69b1a",
  "#d77903",
  "#c65800",
  "#b53100",
  "#990a16",
  "#720d1f",
  "#4e0b1a",
];

// Its own ramp so thermal emission is never read as sunlight at a glance: warm like
// shortwave, but the chroma tapers so it runs to brown rather than to red.
const LONGWAVE_COLORS = [
  "#fde15f",
  "#ecc440",
  "#d8a92c",
  "#c18f29",
  "#a97726",
  "#8e6123",
  "#744c1f",
  "#5a3919",
  "#412712",
];

/**
 * Sequential, NOT diverging: the field is PSFC over terrain, unreduced to sea level, so a
 * midpoint would separate altitudes rather than weather. Cool so it never competes with the
 * thermal reading, where blue-to-red means cold-hot.
 */
const PRESSURE_COLORS = [
  "#61f4f8",
  "#4edbd6",
  "#3cc2b5",
  "#31a996",
  "#269179",
  "#1d795d",
  "#156143",
  "#104a2c",
  "#0a3518",
];

const VARIABLE_CONTEXTS = {
  forecast: {
    optionGroupLabel: "Variáveis meteorológicas e radiativas",
    defaultVariable: "temperature",
    // Ordered by the energy balance, not by name: shortwave, longwave, the net
    // radiation that sums them (Rn = H + LE + G, hence right before hfx/lh),
    // then the two dimensionless sky diagnostics, which are not balance terms.
    variables: [
      "temperature",
      "skinTemperature",
      "rain",
      "humidity",
      "relativeHumidity",
      "pressure",
      "wind",
      "globalRadiation",
      "shortwaveIrradiation",
      "shortwaveUp",
      "netShortwave",
      "longwave",
      "longwaveUp",
      "netLongwave",
      "netRadiation",
      "hfx",
      "lh",
      "skyEmissivity",
      "clearnessIndex",
      "clearSkyIndex",
    ],
  },
  energy: {
    optionGroupLabel: "Potenciais energéticos",
    defaultVariable: "solar",
    variables: ["solar", "eolico", "windPowerDensity"],
  },
  "annual-means": {
    optionGroupLabel: "Médias por hora local",
    defaultVariable: "temperature",
    // timeAxis: "hour-of-day",
    variables: ["temperature", "relativeHumidity", "humidity", "pressure", "wind", "globalRadiation", "eolico"],
    features: {
      specificInfo: false,
      seriesModal: false,
      domainPreview: false,
      windVectors: false,
      stateClip: false,
      autoplay: false,
      domainFlyTo: false,
    },
  },
};

function unavailableInfo(title) {
  return {
    title,
    items: [
      {
        label: "Status",
        value: "⚠ Dados Indisponíveis",
        unit: "",
        icon: "fa-exclamation-triangle",
      },
    ],
  };
}

const DEGREES_PER_RADIAN = 180 / Math.PI;
const KT_SKY_CLASS_MIN_SOLAR_ELEVATION_DEG = 20;
const KT_SKY_CLASS_MIN_SOLAR_ELEVATION_RAD = KT_SKY_CLASS_MIN_SOLAR_ELEVATION_DEG / DEGREES_PER_RADIAN;
const CLEAR_SKY_INDEX_CLEAR_MIN = 0.95;
const CLEAR_SKY_INDEX_SCALE_STOPS = [0, 0.2, 0.4, 0.6, 0.8, 1];
const CLEAR_SKY_INDEX_OVERCAST_BELOW = 0.3;
const SKY_EMISSIVITY_DRY_BELOW = 0.8;
const SKY_EMISSIVITY_OVERCAST_OR_HUMID_ABOVE = 0.9;
const SURFACE_FLUX_PUBLISHED_RESOLUTION_W_M2 = 0.01;
const SURFACE_FLUX_ZERO_TOLERANCE_W_M2 = SURFACE_FLUX_PUBLISHED_RESOLUTION_W_M2 / 2;

function surfaceFluxDirectionItem(fluxWM2, upwardLabel, downwardLabel) {
  if (Math.abs(fluxWM2) < SURFACE_FLUX_ZERO_TOLERANCE_W_M2) {
    return { label: "Tipo", value: "Sem fluxo", icon: "fa-scale-balanced" };
  }
  return fluxWM2 > 0
    ? { label: "Tipo", value: upwardLabel, icon: "fa-arrow-up" }
    : { label: "Tipo", value: downwardLabel, icon: "fa-arrow-down" };
}

function clearnessSkyItem(kt, solarElevationRad, clearSkyIndex) {
  if (Number.isFinite(clearSkyIndex)) {
    return {
      label: "Céu",
      value:
        clearSkyIndex >= CLEAR_SKY_INDEX_CLEAR_MIN
          ? "Limpo"
          : clearSkyIndex < CLEAR_SKY_INDEX_OVERCAST_BELOW
            ? "Encoberto"
            : "Parcialmente nublado",
      icon: "fa-sun",
    };
  }
  if (!Number.isFinite(solarElevationRad)) {
    return { label: "Céu", value: "N/D", icon: "fa-sun" };
  }
  if (solarElevationRad < KT_SKY_CLASS_MIN_SOLAR_ELEVATION_RAD) {
    return {
      label: "Sol baixo",
      value: `${Math.floor(solarElevationRad * DEGREES_PER_RADIAN)}°`,
      unit: "de elevação; céu não classificado",
      icon: "fa-exclamation-triangle",
    };
  }
  return {
    label: "Céu",
    value: kt > 0.65 ? "Limpo" : kt <= 0.35 ? "Encoberto" : "Parcialmente nublado",
    icon: "fa-sun",
  };
}

const VARIABLES_CONFIG = {
  solar: {
    id: "SWDOWN",
    publishedSteps: "daylight-zero-night",
    relatedVariables: ["temperature", "shortwaveIrradiation"],
    chartCompanions: ["temperature", "shortwaveIrradiation"],
    label: "Radiação Solar",
    optionLabel: "Potencial Fotovoltaico",
    icon: "☀️",
    faIcon: "fa-sun",
    unit: "W/m²",
    sourceId: "SWDOWN",
    summary:
      "Radiação solar incidente na superfície. A produção fotovoltaica exibida é uma estimativa calculada no frontend.",
    scaleMin: 0,
    scaleMax: 1200,
    colors: SHORTWAVE_COLORS,
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined) {
        return unavailableInfo("Geração Fotovoltaica");
      }

      const airTemp = Number.isFinite(allValues.temperature?.value) ? allValues.temperature.value : 25;
      const panelEfficiency = getParameter("solar", "panelEfficiency", 18) / 100;
      const inversorEfficiency = getParameter("solar", "inversorEfficiency", 95) / 100;
      const ptc = getParameter("solar", "ptc", -0.38);
      const noct = getParameter("solar", "noct", 45);

      const nominalCellTemp = 25;
      const conversionEfficiency = (irradianceWM2) => {
        const cellTemp = airTemp + ((noct - 20) * irradianceWM2) / 800;
        return panelEfficiency * inversorEfficiency * (1 + (ptc * (cellTemp - nominalCellTemp)) / 100);
      };

      const irradiation = allValues.shortwaveIrradiation;
      const hasStepIrradiation = Number.isFinite(irradiation?.value);
      const incidentItem = hasStepIrradiation
        ? stepEnergyItem(irradiation.value, irradiation.stepSeconds, "fa-sun", {
            prefix: "Radiação Incidente",
            decimals: 2,
          })
        : {
            label: "Radiação Incidente Estimada (fluxo instantâneo × 1h)",
            value: (value * KILOJOULES_PER_WATT_HOUR).toFixed(2),
            unit: "kJ/m²",
            icon: "fa-sun",
          };
      const energyWhM2 = hasStepIrradiation
        ? (irradiation.value / KILOJOULES_PER_WATT_HOUR) *
          conversionEfficiency(stepMeanFluxWM2(irradiation.value, irradiation.stepSeconds ?? NOMINAL_STEP_SECONDS))
        : value * conversionEfficiency(value);

      return {
        title: "Geração Fotovoltaica",
        items: [
          incidentItem,
          {
            label: hasStepIrradiation
              ? "Produção Energética do Passo"
              : "Produção Energética Estimada (fluxo instantâneo × 1h)",
            value: energyWhM2.toFixed(2),
            unit: "Wh/m²",
            icon: "fa-solar-panel",
            energyValue: energyWhM2,
            ...(hasStepIrradiation ? SOLAR_STEP_ENERGY_SERIES : SOLAR_INSTANT_ENERGY_SERIES),
          },
        ],
      };
    },
  },

  eolico: {
    id: "POT_EOLICO_50M",
    relatedVariables: ["temperature", "pressure", "humidity"],
    chartCompanions: ["temperature", "pressure", "humidity"],
    id_100m: "POT_EOLICO_100M",
    id_150m: "POT_EOLICO_150M",
    label: "Velocidade do Vento",
    optionLabel: "Potencial Eólico",
    icon: "💨",
    faIcon: "fa-wind",
    unit: "m/s",
    sourceId: "POT_EOLICO_50M / POT_EOLICO_100M / POT_EOLICO_150M",
    summary:
      "Velocidade do vento interpolada para alturas de hub. A produção eólica é estimada no frontend a partir de parâmetros da turbina.",
    scaleMin: 0,
    scaleMax: 20,
    colors: WIND_COLORS,
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined || allValues.eolico?.ausente) {
        return unavailableInfo("Geração Eólica");
      }

      const airDensityKgM3 = moistAirDensityKgM3(
        allValues.pressure?.value,
        allValues.temperature?.value,
        allValues.humidity?.value
      );
      const rotorDiameter = getParameter("eolico", "rotorDiameter", 40);
      const Cp = getParameter("eolico", "Cp", getParameter("eolico", "powerCoefficient", 0.4));

      const rotorArea = Math.PI * Math.pow(rotorDiameter / 2, 2);
      const operatingRange = {
        label: "Faixa de Operação (turbina típica)",
        ...describeTurbineOperatingRange(value),
        icon: "fa-wind",
      };

      if (airDensityKgM3 === null) {
        return {
          title: "Geração Eólica",
          items: [
            operatingRange,
            { label: "Densidade do Ar", value: "N/D", unit: "", icon: "fa-scale-balanced" },
            { label: "Densidade de Potência", value: "N/D", unit: "", icon: "fa-fan" },
            { label: "Produção Energética Estimada (potência × 1h)", value: "N/D", unit: "", icon: "fa-wind" },
          ],
        };
      }

      const powerDensityWM2 = 0.5 * airDensityKgM3 * Math.pow(value, 3);
      const energyKWh = simplifiedTurbinePowerW(airDensityKgM3, rotorArea, Cp, value) / 1000;

      return {
        title: "Geração Eólica",
        items: [
          operatingRange,
          {
            label: "Densidade do Ar",
            value: airDensityKgM3.toFixed(3),
            unit: "kg/m³",
            icon: "fa-scale-balanced",
          },
          {
            label: "Densidade de Potência",
            value: powerDensityWM2.toFixed(0),
            unit: "W/m²",
            icon: "fa-fan",
          },
          {
            label: `Produção Energética Estimada (potência × 1h)`,
            value: energyKWh.toFixed(1),
            unit: "kWh",
            icon: "fa-wind",
            // Raw number for charts/CSV; `value` above is display-only.
            energyValue: energyKWh,
            ...WIND_INSTANT_ENERGY_SERIES,
          },
        ],
      };
    },
  },

  temperature: {
    id: "TEMP",
    // Feels-like only knows how to use RELATIVE humidity.
    relatedVariables: ["relativeHumidity", "wind"],
    label: "Temperatura (2m)",
    optionLabel: "Temperatura",
    icon: "🌡️",
    faIcon: "fa-thermometer",
    unit: "°C",
    sourceId: "TEMP",
    summary: "Temperatura do ar a 2 metros usada como referência meteorológica de superfície.",
    scaleMin: 10,
    scaleMax: 40,
    colors: THERMAL_COLORS,
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined || allValues.temperature?.ausente) {
        return unavailableInfo("Informações Térmicas");
      }

      const humidityValue = Number.isFinite(allValues.relativeHumidity?.value)
        ? allValues.relativeHumidity.value
        : null;
      const windValue = Number.isFinite(allValues.wind?.value) ? allValues.wind.value : 2;

      const feelsLike = humidityValue === null ? value : getTemperatureFeelsLike(value, humidityValue, windValue);

      return {
        title: "Informações Térmicas",
        items: [
          {
            label: "Sensação Térmica",
            value: feelsLike.toFixed(1),
            unit: "°C",
            icon: "fa-thermometer",
          },
          {
            label: "Classificação",
            value: value > 25 ? "Quente" : value < 15 ? "Frio" : "Moderado",
            icon: "fa-info-circle",
          },
        ],
      };
    },
  },

  skinTemperature: {
    id: "TSK",
    relatedVariables: ["temperature"],
    label: "Temperatura de Superfície",
    optionLabel: "Temperatura de Superfície",
    icon: "🌡️",
    faIcon: "fa-temperature-high",
    unit: "°C",
    sourceId: "TSK",
    summary: "Temperatura da superfície do modelo, útil para contraste com a temperatura do ar a 2 metros.",
    scaleMin: 10,
    scaleMax: 50,
    colors: THERMAL_COLORS,
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined || allValues.skinTemperature?.ausente) {
        return unavailableInfo("Temperatura de Superfície");
      }

      const airTemp = allValues.temperature?.value;
      const delta = airTemp === null || airTemp === undefined ? null : value - airTemp;

      return {
        title: "Temperatura de Superfície",
        items: [
          {
            label: "Temperatura da Pele",
            value: value.toFixed(1),
            unit: "°C",
            icon: "fa-temperature-high",
          },
          {
            label: "Diferença para 2m",
            value: delta === null ? "N/D" : delta.toFixed(1),
            unit: delta === null ? "" : "°C",
            icon: "fa-layer-group",
          },
          {
            label: "Condição",
            value: value > 32 ? "Superfície quente" : value < 18 ? "Superfície fria" : "Moderada",
            icon: "fa-info-circle",
          },
        ],
      };
    },
  },

  pressure: {
    id: "PRES",
    label: "Pressão Atmosférica",
    optionLabel: "Pressão Atmosférica",
    icon: "🎯",
    faIcon: "fa-cloud",
    unit: "hPa",
    sourceId: "PRES",
    summary: "Pressão atmosférica na superfície, exibida em hectopascal para leitura operacional.",
    // No scaleMin/scaleMax on purpose: the field is PSFC, over the terrain and
    // not reduced to sea level, so it drops to ~860 hPa on the Bahia plateau.
    // The scale comes from the per-domain `metadata.scale_values` the pipeline
    // publishes, constant across steps so the color bar does not wobble.
    colors: PRESSURE_COLORS,
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined || allValues.pressure?.ausente) {
        return unavailableInfo("Condições Atmosféricas");
      }

      // Nothing compares against 1013.25 hPa: that is sea level, so at a 1300 m
      // point the "departure" would be -130 hPa of altimetry and a high/low
      // classification would be a terrain detector.
      return {
        title: "Condições Atmosféricas",
        items: [
          {
            label: "Pressão na Superfície",
            value: value.toFixed(1),
            unit: "hPa",
            icon: "fa-cloud",
          },
          {
            label: "Referência",
            value: "Nível do terreno (PSFC)",
            // A ruler, not a mountain: the reference HEIGHT of the reading, and
            // no new glyph in the font subset (scripts/subset-fontawesome.md).
            icon: "fa-ruler-vertical",
          },
        ],
      };
    },
  },

  humidity: {
    id: "VAPOR",
    label: "Umidade Específica (2m)",
    optionLabel: "Umidade Específica",
    icon: "💧",
    faIcon: "fa-droplet",
    unit: "g/kg",
    sourceId: "VAPOR",
    summary: "Conteúdo de vapor d'água do ar próximo à superfície, expresso em g/kg (derivado de Q2 do WRF).",
    scaleMin: 0,
    scaleMax: 25,
    colors: MOISTURE_COLORS,
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined || allValues.humidity?.ausente) {
        return unavailableInfo("Condições de Umidade");
      }

      return {
        title: "Umidade Específica",
        items: [
          {
            label: "Classificação",
            value: value > 18 ? "Alta" : value < 8 ? "Baixa" : "Moderada",
            icon: "fa-droplet",
          },
          {
            label: "Umidade Específica",
            value: value.toFixed(2),
            unit: "g/kg",
            icon: "fa-water",
          },
          {
            label: "Uso Atmosférico",
            value: "Transporte de umidade",
            icon: "fa-cloud-sun",
          },
        ],
      };
    },
  },

  relativeHumidity: {
    id: "RH2",
    label: "Umidade Relativa (2m)",
    optionLabel: "Umidade Relativa",
    icon: "💧",
    faIcon: "fa-droplet",
    unit: "%",
    sourceId: "RH2",
    summary:
      "Percentual de saturação do ar próximo à superfície, estimado a partir de temperatura, pressão e vapor d'água.",
    scaleMin: 0,
    scaleMax: 100,
    colors: MOISTURE_COLORS,
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined || allValues.relativeHumidity?.ausente) {
        return unavailableInfo("Umidade Relativa");
      }

      return {
        title: "Umidade Relativa",
        items: [
          {
            label: "Classificação",
            value: value >= 80 ? "Úmida" : value <= 40 ? "Seca" : "Moderada",
            icon: "fa-droplet",
          },
          {
            label: "Umidade Relativa",
            value: value.toFixed(0),
            unit: "%",
            icon: "fa-water",
          },
          {
            label: "Conforto",
            value: value < 30 ? "Muito seco" : value > 85 ? "Muito úmido" : "Aceitável",
            icon: "fa-cloud-sun",
          },
        ],
      };
    },
  },

  rain: {
    id: "RAIN",
    stepTotal: true,
    label: "Precipitação",
    optionLabel: "Precipitação",
    icon: "🌧️",
    faIcon: "fa-cloud-rain",
    unit: "mm",
    sourceId: "RAIN",
    summary:
      "Precipitação acumulada no timestep do modelo, somada na janela escolhida (1h ou 3h). Células sem chuva (< 0,01 mm) não são pintadas.",
    scaleStops: RAIN_HOURLY_SCALE_STOPS_MM,
    // Below 0.01 mm WRF writes zeros over almost the whole grid.
    hideBelow: RAIN_WINDOW_TOTAL_NO_RAIN_BELOW_MM,
    accumulation: {
      title: "Acumulado:",
      defaultHours: 1,
      options: [
        {
          hours: 1,
          label: "1h",
          variableLabel: "Precipitação (1h)",
        },
        {
          hours: 3,
          label: "3h",
          variableLabel: "Precipitação acumulada (3h)",
        },
      ],
    },
    colors: RAIN_COLORS,
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined || allValues.rain?.ausente) {
        return unavailableInfo("Previsão de Precipitação");
      }

      // The intensity bands are hourly, but the painted value is a window total.
      const hours = getAccumulationHours("rain", 1);
      const hourlyRate = value / hours;

      return {
        title: "Previsão de Precipitação",
        items: [
          {
            label: "Intensidade",
            value:
              value < RAIN_WINDOW_TOTAL_NO_RAIN_BELOW_MM
                ? "Sem chuva"
                : hourlyRate < 2.5
                  ? "Leve"
                  : hourlyRate < 10
                    ? "Moderada"
                    : "Forte",
            icon: "fa-cloud-rain",
          },
          {
            label: `Volume Acumulado (${hours}h)`,
            value: value.toFixed(2),
            unit: "mm",
            icon: "fa-water",
          },
        ],
      };
    },
  },

  wind: {
    id: "WIND",
    label: "Velocidade do Vento (10m)",
    optionLabel: "Vento (10m)",
    icon: "🌬️",
    faIcon: "fa-wind",
    unit: "m/s",
    sourceId: "WIND",
    summary: "Velocidade do vento a 10 metros calculada a partir das componentes U10 e V10.",
    scaleMin: 0,
    scaleMax: 15,
    colors: WIND_COLORS,
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined || allValues.wind?.ausente) {
        return unavailableInfo("Informações do Vento");
      }

      return {
        title: "Informações do Vento",
        items: [
          {
            label: "Escala Beaufort",
            ...describeBeaufortForce(value),
            icon: "fa-wind",
          },
          {
            label: "Rajadas (est.)",
            value: (value * 1.3).toFixed(1),
            unit: "m/s",
            icon: "fa-wind",
          },
        ],
      };
    },
  },

  globalRadiation: {
    id: "SWDOWN",
    publishedSteps: "daylight-zero-night",
    relatedVariables: ["shortwaveIrradiation"],
    label: "Radiação Global",
    optionLabel: "Radiação Global",
    icon: "☀️",
    faIcon: "fa-sun",
    unit: "W/m²",
    sourceId: "SWDOWN",
    summary: "Radiação solar de onda curta incidente na superfície. Não inclui cálculo fotovoltaico nesta página.",
    scaleMin: 0,
    scaleMax: 1200,
    colors: SHORTWAVE_COLORS,
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined || allValues.globalRadiation?.ausente) {
        return unavailableInfo("Radiação Global");
      }

      const irradiation = allValues.shortwaveIrradiation;
      const stepSeconds = irradiation?.stepSeconds;
      const energyItem = Number.isFinite(irradiation?.value)
        ? stepEnergyItem(irradiation.value, stepSeconds, "fa-chart-area")
        : {
            label: "Acumulado Estimado (fluxo instantâneo × 1h)",
            value: (value * KILOJOULES_PER_WATT_HOUR).toFixed(1),
            unit: "kJ/m²",
            icon: "fa-chart-area",
          };

      return {
        title: "Radiação Global",
        items: [
          {
            label: "Fluxo Incidente",
            value: value.toFixed(0),
            unit: "W/m²",
            icon: "fa-sun",
          },
          energyItem,
          {
            label: "Condição",
            value: value >= 800 ? "Alta radiação" : value >= 300 ? "Radiação moderada" : "Baixa radiação",
            icon: "fa-circle-info",
          },
        ],
      };
    },
  },

  shortwaveIrradiation: {
    id: "SW_IRRAD",
    stepTotal: true,
    publishedSteps: "listed",
    panelNeedsStepMetadata: true,
    label: "Irradiação Solar do Passo",
    optionLabel: "Irradiação Solar (energia do passo)",
    icon: "☀️",
    faIcon: "fa-sun",
    unit: "kJ/m²",
    sourceId: "SW_IRRAD",
    summary:
      "Energia solar que chegou à superfície no passo que termina no horário, pela diferença do ACSWDNB acumulado pelo modelo. O passo nem sempre dura 1 h exata: o painel mostra a duração real.",
    scaleMin: 0,
    scaleMax: STEP_IRRADIATION_SCALE_MAX_KJ_M2,
    colors: SHORTWAVE_COLORS,
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined || allValues.shortwaveIrradiation?.ausente) {
        return unavailableInfo("Irradiação Solar do Passo");
      }

      const stepSeconds = allValues.shortwaveIrradiation?.stepSeconds;
      const items = [stepEnergyItem(value, stepSeconds, "fa-sun")];
      if (stepSeconds) {
        items.push({
          label: "Fluxo Médio no Passo",
          value: stepMeanFluxWM2(value, stepSeconds).toFixed(0),
          unit: "W/m²",
          icon: "fa-chart-area",
        });
      }
      return { title: "Irradiação Solar do Passo", items };
    },
  },

  longwave: {
    id: "GLW",
    label: "Radiação de Onda Longa",
    optionLabel: "Onda Longa Incidente",
    icon: "🌙",
    faIcon: "fa-moon",
    unit: "W/m²",
    sourceId: "GLW",
    summary: "Radiação de onda longa incidente na superfície, usada no balanço radiativo.",
    scaleMin: 250,
    scaleMax: 500,
    colors: LONGWAVE_COLORS,
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined || allValues.longwave?.ausente) {
        return unavailableInfo("Radiação de Onda Longa");
      }

      return {
        title: "Radiação de Onda Longa",
        items: [
          {
            label: "Fluxo Incidente",
            value: value.toFixed(0),
            unit: "W/m²",
            icon: "fa-moon",
          },
          {
            label: "Uso",
            value: "Balanço radiativo",
            icon: "fa-scale-balanced",
          },
        ],
      };
    },
  },

  // The upwelling fluxes are derived: LWUPB exists in no grid of the operational
  // run (RRTMG's bottom-of-atmosphere diagnostics are off), so the pipeline
  // rebuilds them from EMISS, TSK, ALBEDO and COSZEN.

  shortwaveUp: {
    id: "SWUP",
    publishedSteps: "daylight-zero-night",
    label: "Onda Curta Refletida",
    optionLabel: "Onda Curta Refletida",
    icon: "🪞",
    faIcon: "fa-arrow-up",
    unit: "W/m²",
    sourceId: "SWUP",
    summary: "Radiação solar refletida pela superfície (albedo x radiação incidente).",
    scaleMin: 0,
    scaleMax: 250,
    colors: SHORTWAVE_COLORS,
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined || allValues.shortwaveUp?.ausente) {
        return unavailableInfo("Onda Curta Refletida");
      }

      return {
        title: "Onda Curta Refletida",
        items: [
          {
            label: "Fluxo Refletido",
            value: value.toFixed(0),
            unit: "W/m²",
            icon: "fa-arrow-up",
          },
          {
            label: "Origem",
            value: "Albedo x onda curta incidente",
            icon: "fa-sun",
          },
        ],
      };
    },
  },

  netShortwave: {
    id: "SWNET",
    publishedSteps: "daylight-zero-night",
    label: "Onda Curta Líquida",
    optionLabel: "Onda Curta Líquida",
    icon: "☀️",
    faIcon: "fa-sun",
    unit: "W/m²",
    sourceId: "SWNET",
    summary: "Radiação solar efetivamente absorvida pela superfície.",
    scaleMin: 0,
    scaleMax: 900,
    colors: SHORTWAVE_COLORS,
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined || allValues.netShortwave?.ausente) {
        return unavailableInfo("Onda Curta Líquida");
      }

      return {
        title: "Onda Curta Líquida",
        items: [
          {
            label: "Fluxo Absorvido",
            value: value.toFixed(0),
            unit: "W/m²",
            icon: "fa-sun",
          },
          {
            label: "Convenção",
            value: "Positivo para baixo",
            icon: "fa-arrow-down",
          },
        ],
      };
    },
  },

  longwaveUp: {
    id: "LWUP",
    label: "Onda Longa Emitida",
    optionLabel: "Onda Longa Emitida",
    icon: "🌡️",
    faIcon: "fa-arrow-up",
    unit: "W/m²",
    sourceId: "LWUP",
    summary: "Onda longa que deixa a superfície: emissão de corpo cinza mais a fração do céu refletida.",
    scaleMin: 300,
    scaleMax: 650,
    colors: LONGWAVE_COLORS,
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined || allValues.longwaveUp?.ausente) {
        return unavailableInfo("Onda Longa Emitida");
      }

      return {
        title: "Onda Longa Emitida",
        items: [
          {
            label: "Fluxo Emergente",
            value: value.toFixed(0),
            unit: "W/m²",
            icon: "fa-arrow-up",
          },
          {
            label: "Origem",
            value: "ε·σ·T⁴ + (1−ε)·incidente",
            icon: "fa-flask",
          },
          {
            label: "Superfície",
            value: value > 500 ? "Muito aquecida" : value < 400 ? "Mais fria" : "Intermediária",
            icon: "fa-temperature-high",
          },
        ],
      };
    },
  },

  netLongwave: {
    id: "LWNET",
    label: "Onda Longa Líquida",
    optionLabel: "Onda Longa Líquida",
    icon: "🌙",
    faIcon: "fa-moon",
    unit: "W/m²",
    sourceId: "LWNET",
    summary: "Saldo de onda longa na superfície; quase sempre negativo, pois a superfície perde mais do que recebe.",
    scaleMin: -200,
    scaleMax: 25,
    colors: fluxColorsAroundZero(-200, 25),
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined || allValues.netLongwave?.ausente) {
        return unavailableInfo("Onda Longa Líquida");
      }

      return {
        title: "Onda Longa Líquida",
        items: [
          {
            label: "Saldo",
            value: value.toFixed(0),
            unit: "W/m²",
            icon: "fa-moon",
          },
          {
            label: "Balanço",
            value: value < 0 ? "Perda radiativa" : "Ganho radiativo",
            icon: "fa-scale-balanced",
          },
        ],
      };
    },
  },

  netRadiation: {
    id: "RNET",
    label: "Saldo de Radiação",
    optionLabel: "Saldo de Radiação",
    icon: "⚖️",
    faIcon: "fa-scale-balanced",
    unit: "W/m²",
    sourceId: "RNET",
    summary:
      "Saldo de radiação de todas as ondas: a energia disponível para os fluxos de calor sensível, latente e no solo.",
    scaleMin: -150,
    scaleMax: 800,
    colors: fluxColorsAroundZero(-150, 800),
    relatedVariables: ["hfx", "lh"],
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined || allValues.netRadiation?.ausente) {
        return unavailableInfo("Saldo de Radiação");
      }

      const items = [
        {
          label: "Saldo",
          value: value.toFixed(0),
          unit: "W/m²",
          icon: "fa-scale-balanced",
        },
        {
          label: "Balanço",
          value: value < 0 ? "Perda radiativa" : "Ganho radiativo",
          icon: "fa-scale-balanced",
        },
      ];

      // Rn = H + LE + G: with H and LE shown, the soil/storage share is readable.
      const sensible = allValues.hfx?.value;
      const latent = allValues.lh?.value;
      if (typeof sensible === "number" && typeof latent === "number" && Math.abs(value) > 1) {
        items.push({
          label: "Repartição",
          value: `H ${sensible.toFixed(0)} · LE ${latent.toFixed(0)}`,
          unit: "W/m²",
          icon: "fa-fire",
        });
      }

      return { title: "Saldo de Radiação", items };
    },
  },

  skyEmissivity: {
    id: "EPS_SKY",
    label: "Emissividade do Céu",
    optionLabel: "Emissividade do Céu",
    icon: "☁️",
    faIcon: "fa-cloud",
    unit: "",
    sourceId: "EPS_SKY",
    summary: "Emissividade efetiva do céu; sobe com a umidade e com a nebulosidade.",
    scaleMin: 0.6,
    scaleMax: 1,
    colors: EMISSIVITY_COLORS,
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined || allValues.skyEmissivity?.ausente) {
        return unavailableInfo("Emissividade do Céu");
      }

      return {
        title: "Emissividade do Céu",
        items: [
          {
            label: "Emissividade",
            value: value.toFixed(2),
            unit: "",
            icon: "fa-cloud",
          },
          {
            label: "Céu",
            value:
              value > SKY_EMISSIVITY_OVERCAST_OR_HUMID_ABOVE
                ? "Encoberto/úmido"
                : value < SKY_EMISSIVITY_DRY_BELOW
                  ? "Seco"
                  : "Intermediário",
            icon: "fa-cloud-sun",
          },
        ],
      };
    },
  },

  clearnessIndex: {
    id: "KT",
    publishedSteps: "daylight",
    relatedVariables: ["clearSkyIndex"],
    label: "Índice de Transparência",
    optionLabel: "Índice de Transparência (kt)",
    icon: "🌤️",
    faIcon: "fa-cloud-sun",
    unit: "",
    sourceId: "KT",
    summary:
      "Fração da radiação no topo da atmosfera que chega à superfície. Publicado apenas com o sol acima de 10° de elevação.",
    scaleMin: 0,
    scaleMax: 0.85,
    colors: CLEARNESS_COLORS,
    specificInfo: (value, allValues = {}, { solarElevationRad = null } = {}) => {
      if (value === null || value === undefined || allValues.clearnessIndex?.ausente) {
        return unavailableInfo("Índice de Transparência");
      }

      const clearSkyIndex = allValues.clearSkyIndex?.value;
      const items = [
        {
          label: "kt",
          value: value.toFixed(2),
          unit: "",
          icon: "fa-cloud-sun",
        },
      ];
      if (Number.isFinite(clearSkyIndex)) {
        items.push({
          label: "k*",
          value: clearSkyIndex.toFixed(2),
          unit: "",
          icon: "fa-cloud-sun",
        });
      }
      items.push(clearnessSkyItem(value, solarElevationRad, clearSkyIndex));

      return { title: "Índice de Transparência", items };
    },
  },

  clearSkyIndex: {
    id: "KSTAR",
    publishedSteps: "listed",
    label: "Índice de Céu Claro",
    optionLabel: "Índice de Céu Claro (k*)",
    icon: "🌤️",
    faIcon: "fa-cloud-sun",
    unit: "",
    sourceId: "KSTAR",
    summary:
      "Radiação global do modelo dividida pela de céu claro da mesma chamada de radiação: vale 1 sem nuvem com o sol alto ou baixo. Publicado apenas com o sol acima de 10° de elevação. Num domínio externo, fica sem valor sobre a área coberta por um domínio mais fino.",
    scaleMin: 0,
    scaleMax: 1,
    scaleStops: CLEAR_SKY_INDEX_SCALE_STOPS,
    colors: CLEARNESS_COLORS,
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined || allValues.clearSkyIndex?.ausente) {
        return unavailableInfo("Índice de Céu Claro");
      }

      return {
        title: "Índice de Céu Claro",
        items: [
          {
            label: "k*",
            value: value.toFixed(2),
            unit: "",
            icon: "fa-cloud-sun",
          },
        ],
      };
    },
  },

  hfx: {
    id: "HFX",
    label: "Calor Sensível",
    optionLabel: "Calor Sensível",
    icon: "🔥",
    faIcon: "fa-fire",
    unit: "W/m²",
    sourceId: "HFX",
    summary: "Fluxo turbulento de calor sensível entre superfície e atmosfera.",
    scaleMin: -200,
    scaleMax: 600,
    colors: fluxColorsAroundZero(-200, 600),
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined || allValues.hfx?.ausente) {
        return unavailableInfo("Fluxo de Calor Sensível");
      }

      return {
        title: "Fluxo de Calor Sensível",
        items: [
          {
            label: "Intensidade",
            value: Math.abs(value).toFixed(0),
            unit: "W/m²",
            icon: "fa-fire",
          },
          surfaceFluxDirectionItem(value, "Aquecimento", "Resfriamento"),
          {
            label: "Magnitude",
            value: Math.abs(value) > 300 ? "Forte" : Math.abs(value) > 100 ? "Moderada" : "Fraca",
            icon: "fa-thermometer",
          },
        ],
      };
    },
  },

  lh: {
    id: "LH",
    label: "Calor Latente",
    optionLabel: "Calor Latente",
    icon: "💧",
    faIcon: "fa-water",
    unit: "W/m²",
    sourceId: "LH",
    summary: "Fluxo turbulento de calor latente associado a evaporação e condensação.",
    scaleMin: -100,
    scaleMax: 700,
    colors: fluxColorsAroundZero(-100, 700),
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined || allValues.lh?.ausente) {
        return unavailableInfo("Fluxo de Calor Latente");
      }

      return {
        title: "Fluxo de Calor Latente",
        items: [
          {
            label: "Intensidade",
            value: Math.abs(value).toFixed(0),
            unit: "W/m²",
            icon: "fa-cloud",
          },
          surfaceFluxDirectionItem(value, "Evaporação", "Condensação (orvalho)"),
          {
            label: "Magnitude",
            value: Math.abs(value) > 300 ? "Forte" : Math.abs(value) > 100 ? "Moderada" : "Fraca",
            icon: "fa-water",
          },
        ],
      };
    },
  },

  windPowerDensity: {
    id: "WIND_POWER_DENSITY_10M",
    relatedVariables: ["wind"],
    label: "Densidade de Potência Eólica (10m)",
    optionLabel: "Densidade Eólica 10m",
    icon: "💨",
    faIcon: "fa-fan",
    unit: "W/m²",
    sourceId: "WIND_POWER_DENSITY_10M",
    summary: "Densidade de potência disponível no vento a 10 metros. Não é geração real de turbina.",
    scaleMin: 0,
    scaleMax: 600,
    colors: WIND_COLORS,
    specificInfo: (value, allValues = {}) => {
      if (value === null || value === undefined || allValues.windPowerDensity?.ausente) {
        return unavailableInfo("Densidade de Potência Eólica");
      }

      const windValue = allValues.wind?.value;

      return {
        title: "Densidade de Potência Eólica",
        items: [
          {
            label: "Potência Disponível",
            value: value.toFixed(0),
            unit: "W/m²",
            icon: "fa-fan",
          },
          {
            label: "Altura",
            value: "10",
            unit: "m",
            icon: "fa-ruler-vertical",
          },
          {
            label: "Vento 10m",
            value: windValue === null || windValue === undefined ? "N/D" : windValue.toFixed(1),
            unit: windValue === null || windValue === undefined ? "" : "m/s",
            icon: "fa-wind",
          },
        ],
      };
    },
  },
};

function describeBeaufortForce(speedMs) {
  if (!Number.isFinite(speedMs) || speedMs < 0) return { value: "N/D", unit: "" };
  const force = BEAUFORT_FORCE_LOWER_BOUNDS_M_S.filter((lowerBound) => speedMs >= lowerBound).length;
  return { value: BEAUFORT_FORCE_DESIGNATIONS[force], unit: `força ${force}` };
}

function simplifiedTurbinePowerW(airDensityKgM3, rotorAreaM2, powerCoefficient, speedMs) {
  if (speedMs < TURBINE_CUT_IN_SPEED_M_S || speedMs > TURBINE_CUT_OUT_SPEED_M_S) return 0;
  const poweredSpeedMs = Math.min(speedMs, TURBINE_RATED_SPEED_M_S);
  return 0.5 * airDensityKgM3 * rotorAreaM2 * powerCoefficient * Math.pow(poweredSpeedMs, 3);
}

function describeTurbineOperatingRange(speedMs) {
  if (!Number.isFinite(speedMs) || speedMs < 0) return { value: "N/D", unit: "" };
  if (speedMs < TURBINE_CUT_IN_SPEED_M_S) {
    return { value: "Abaixo da partida", unit: `< ${TURBINE_CUT_IN_SPEED_M_S} m/s` };
  }
  if (speedMs < TURBINE_RATED_SPEED_M_S) {
    return { value: "Carga parcial", unit: `${TURBINE_CUT_IN_SPEED_M_S} a ${TURBINE_RATED_SPEED_M_S} m/s` };
  }
  if (speedMs <= TURBINE_CUT_OUT_SPEED_M_S) {
    return { value: "Potência nominal", unit: `${TURBINE_RATED_SPEED_M_S} a ${TURBINE_CUT_OUT_SPEED_M_S} m/s` };
  }
  return { value: "Acima do corte", unit: `> ${TURBINE_CUT_OUT_SPEED_M_S} m/s` };
}

function moistAirDensityKgM3(surfacePressureHpa, temperatureC, vaporMixingRatioGKg) {
  if (![surfacePressureHpa, temperatureC, vaporMixingRatioGKg].every(Number.isFinite)) return null;
  const vaporMixingRatioKgKg = vaporMixingRatioGKg / GRAMS_PER_KILOGRAM;
  const virtualTemperatureK =
    (temperatureC + KELVIN_AT_ZERO_CELSIUS) * (1 + VIRTUAL_TEMPERATURE_MIXING_RATIO_FACTOR * vaporMixingRatioKgKg);
  return (surfacePressureHpa * PASCALS_PER_HECTOPASCAL) / (DRY_AIR_GAS_CONSTANT_J_KG_K * virtualTemperatureK);
}

function heatIndexHumidityAdjustmentF(temperatureF, humidityPercent) {
  const isDryAndHot =
    humidityPercent < HEAT_INDEX_DRY_ADJUSTMENT_MAX_HUMIDITY_PERCENT &&
    temperatureF >= HEAT_INDEX_ADJUSTMENT_MIN_TEMPERATURE_F &&
    temperatureF <= HEAT_INDEX_DRY_ADJUSTMENT_MAX_TEMPERATURE_F;
  if (isDryAndHot) {
    const distanceFromCenterF = Math.abs(temperatureF - HEAT_INDEX_DRY_ADJUSTMENT_CENTER_TEMPERATURE_F);
    return (
      -(
        (HEAT_INDEX_DRY_ADJUSTMENT_MAX_HUMIDITY_PERCENT - humidityPercent) /
        HEAT_INDEX_DRY_ADJUSTMENT_HUMIDITY_PERCENT_PER_F
      ) *
      Math.sqrt((HEAT_INDEX_DRY_ADJUSTMENT_HALF_WIDTH_F - distanceFromCenterF) / HEAT_INDEX_DRY_ADJUSTMENT_HALF_WIDTH_F)
    );
  }

  const isHumidAndWarm =
    humidityPercent > HEAT_INDEX_HUMID_ADJUSTMENT_MIN_HUMIDITY_PERCENT &&
    temperatureF >= HEAT_INDEX_ADJUSTMENT_MIN_TEMPERATURE_F &&
    temperatureF <= HEAT_INDEX_HUMID_ADJUSTMENT_MAX_TEMPERATURE_F;
  if (isHumidAndWarm) {
    return (
      ((humidityPercent - HEAT_INDEX_HUMID_ADJUSTMENT_MIN_HUMIDITY_PERCENT) /
        HEAT_INDEX_HUMID_ADJUSTMENT_HUMIDITY_PERCENT_PER_F) *
      ((HEAT_INDEX_HUMID_ADJUSTMENT_MAX_TEMPERATURE_F - temperatureF) / HEAT_INDEX_HUMID_ADJUSTMENT_TEMPERATURE_SPAN_F)
    );
  }

  return 0;
}

function getTemperatureFeelsLike(temperatureC, humidity, windSpeedMs) {
  const T = (temperatureC * 9) / 5 + 32;
  const RH = humidity;

  const simpleHI_F = 0.5 * (T + 61 + (T - 68) * 1.2 + RH * 0.094);

  if ((simpleHI_F + T) / 2 >= HEAT_INDEX_PRETEST_MIN_F) {
    const HI_F =
      -42.379 +
      2.04901523 * T +
      10.14333127 * RH -
      0.22475541 * T * RH -
      0.00683783 * T * T -
      0.05481717 * RH * RH +
      0.00122874 * T * T * RH +
      0.00085282 * T * RH * RH -
      0.00000199 * T * T * RH * RH;

    return ((HI_F + heatIndexHumidityAdjustmentF(T, RH) - 32) * 5) / 9;
  }

  if (temperatureC <= 10 && windSpeedMs >= 1.34) {
    // The wind-chill regression is stated in km/h.
    const windKmh = windSpeedMs * 3.6;

    return (
      13.12 + 0.6215 * temperatureC - 11.37 * Math.pow(windKmh, 0.16) + 0.3965 * temperatureC * Math.pow(windKmh, 0.16)
    );
  }

  return temperatureC;
}

const PUBLISHED_STEPS_VALUES = new Set(["all", "daylight", "daylight-zero-night", "listed"]);

function publishedStepsOf(config) {
  return config.publishedSteps ?? "all";
}

function assertValidPublishedSteps(configs) {
  for (const [type, config] of Object.entries(configs)) {
    const publishedSteps = publishedStepsOf(config);
    if (!PUBLISHED_STEPS_VALUES.has(publishedSteps)) {
      throw new Error(`Unknown publishedSteps "${publishedSteps}" in ${type}`);
    }
  }
}

assertValidPublishedSteps(VARIABLES_CONFIG);

window.VARIABLES_CONFIG = VARIABLES_CONFIG;
window.VARIABLE_CONTEXTS = VARIABLE_CONTEXTS;
