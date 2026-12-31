# Minecraft load time benchmark

---

<p align="center" style="font-size:160%;">
MC total load time:<br>
<b>195 sec</b>
<br>
<sup><sub>(3:15 min · 481 mods · FML 156.9s · UT 181.7s · VF 195.9s · TCon 32k tex)</sub></sup>
</p>

> ⚠️ ProbeZS took 1.6s (check dumpDZS=true in config/probezs.cfg)

<p align="center"><img alt="Recent Launch Trend" src="https://quickchart.io/chart.png?v=4&w=760&h=185&c={
  type: 'line',
  data: {
    labels: [
      '',
      '-18',
      '',
      '',
      '-15',
      '',
      '',
      '-12',
      '',
      '',
      '-9',
      '',
      '',
      '-6',
      '',
      '',
      '-3',
      '',
      '',
      'Now',
    ],
    datasets: [
      {
        data: [
          211.3,
          215.5,
          204.2,
          188.9,
          186.7,
          194.4,
          229.8,
          202.8,
          187.5,
          190.9,
          247.7,
          289.8,
          237.4,
          259.6,
          251.2,
          308.7,
          270.3,
          245.3,
          203.5,
          195.9,
        ],
        borderColor: '%232563eb',
        backgroundColor: 'rgba(37,99,235,0.22)',
        fill: true,
        tension: 0.35,
        borderWidth: 2,
        pointRadius: [
          2.5,
          2.5,
          2.5,
          2.5,
          2.5,
          2.5,
          2.5,
          2.5,
          2.5,
          2.5,
          2.5,
          2.5,
          2.5,
          2.5,
          2.5,
          2.5,
          2.5,
          2.5,
          2.5,
          6,
        ],
        pointBackgroundColor: [
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%232563eb',
        ],
        pointBorderColor: [
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%2394a3b8',
          '%232563eb',
        ],
      },
    ],
  },
  options: {
    layout: {
      padding: { right: 12 },
    },
    plugins: {
      legend: { display: false },
      title: {
        display: true,
        text: 'Last 20 launches (s) · median 213.4s',
        color: '%2394a3b8',
        font: { size: 11 },
      },
      annotation: {
        annotations: {
          med: {
            type: 'line',
            yMin: 213.4,
            yMax: 213.4,
            borderColor: 'rgba(148,163,184,0.75)',
            borderDash: [4, 4],
            borderWidth: 1,
          },
        },
      },
    },
    scales: {
      x: {
        ticks: {
          color: '%2394a3b8',
          font: { size: 10 },
          autoSkip: false,
        },
        grid: {
          color: 'rgba(128,128,128,0.22)',
        },
      },
      y: {
        suggestedMin: 160,
        suggestedMax: 340,
        ticks: {
          color: '%2394a3b8',
          font: { size: 11 },
        },
        grid: {
          color: 'rgba(128,128,128,0.22)',
        },
      },
    },
  },
}"/></p>

<br>

## Startup Lifecycle

Windows: **White window** @36s

<p align="center"><img alt="Startup Lifecycle" src="https://quickchart.io/chart.png?v=4&w=760&h=430&c={
  type: 'bar',
  data: {
    labels: [
      'Pre-FML Bootstrap (42s)',
      'Construction (19s)',
      'PreInit (47s)',
      'Registry: Blocks/Items (8.7s)',
      'Rendering Setup (27.3s)',
      'Registry: Recipes/CT (14s)',
      'Init (9s)',
      'IMC (1s)',
      'PostInit (15s)',
      'LoadComplete (10s)',
      'ModIdMapping %2B Finish (2.9s)',
      '∥ VF Texture search (96k) (6.4s)',
      '∥ VF Item baking (18k) (19s)',
      '∥ HEI Bg search (0.3s)',
    ],
    datasets: [
      {
        data: [
          [0, 42],
          [42, 61],
          [61, 108],
          [108, 116.7],
          [116.7, 144],
          [144, 158],
          [158, 167],
          [167, 168],
          [168, 183],
          [183, 193],
          [193, 195.9],
          [116.6, 123],
          [144, 163],
          [188.7, 189],
        ],
        backgroundColor: [
          '%237c3aed',
          '%232563eb',
          '%232563eb',
          '%23d97706',
          '%230d9488',
          '%23d97706',
          '%232563eb',
          '%232563eb',
          '%232563eb',
          '%232563eb',
          '%2364748b',
          '%23e11d48',
          '%23e11d48',
          '%23e11d48',
        ],
        borderRadius: 6,
        borderSkipped: false,
      },
    ],
  },
  options: {
    indexAxis: 'y',
    plugins: {
      legend: { display: false },
      title: {
        display: true,
        text: 'Main thread phases %26 ∥ background tracks (s)',
        color: '%2394a3b8',
        font: { size: 12 },
      },
      annotation: {
        annotations: {
          winLine0: {
            type: 'line',
            drawTime: 'beforeDatasetsDraw',
            xMin: 36,
            xMax: 36,
            borderColor: '%2338bdf8',
            borderWidth: 2,
            borderDash: [4, 3],
          },
          winLabel0: {
            type: 'line',
            drawTime: 'afterDatasetsDraw',
            xMin: 36,
            xMax: 36,
            borderColor: 'rgba(0,0,0,0)',
            borderWidth: 0,
            label: {
              display: true,
              content: 'White w‍indow (36s)',
              position: 'start',
              yAdjust: -102,
              backgroundColor: '%2338bdf8',
              color: '%23ffffff',
              font: { size: 9, weight: 'bold' },
              padding: 3,
            },
          },
        },
      },
    },
    scales: {
      x: {
        min: 0,
        max: 196,
        ticks: {
          color: '%2394a3b8',
          font: { size: 11 },
        },
        grid: {
          color: 'rgba(128,128,128,0.22)',
        },
      },
      y: {
        ticks: {
          autoSkip: false,
          color: '%2394a3b8',
          font: { size: 11 },
        },
        grid: {
          color: 'rgba(128,128,128,0.22)',
        },
      },
    },
  },
}"/></p>

<br>

## Mods Loading Time

<p align="center"><img alt="Mods Loading Time" src="https://quickchart.io/chart.png?v=2.9.4&w=760&h=640&c={
  type: 'outlabeledPie',
  data: {
    labels: [
      'Had Enough Items',
      '[JEI Plugins]',
      'CraftTweaker2',
      'Astral Sorcery',
      'Ender IO CEu',
      'Ender IO CEu · Bake',
      'Forestry',
      'Forestry · Bake',
      'Recurrent Complex Volts',
      'IndustrialCraft 2',
      'OpenComputers',
      'OpenComputers · Bake',
      'NuclearCraft',
      'Quark: RotN Edition',
      'AE2 Unofficial Extended…',
      'AE2 Unoffici… · Bake',
      'Shadowfacts\' Forgelin (…',
      'ContentTweaker',
      'Village Names',
      'ProbeZS',
      'Thermal Expansion',
      '10 Other (>1s)',
      '110 Fast (0.1–1s)',
      '345 Instant (%3C0.1s)',
    ],
    datasets: [
      {
        data: [
          7,
          2.5,
          5.4,
          5.1,
          2.6,
          1.5,
          1.8,
          1.4,
          2.6,
          2.5,
          2,
          0.4,
          2.3,
          2.3,
          1.3,
          0.6,
          1.7,
          1.7,
          1.6,
          1.6,
          1.6,
          12.5,
          34,
          9.1,
        ],
        backgroundColor: [
          '%235a362c',
          '%234d2e25',
          '%23219e49',
          '%235f2ccd',
          '%23175d6e',
          '%23144f5e',
          '%235f6421',
          '%2351551c',
          '%2349ba3e',
          '%235251a8',
          '%238f4630',
          '%237a3b29',
          '%236a813e',
          '%23989e21',
          '%235a2c45',
          '%234d253b',
          '%23ba803e',
          '%23426421',
          '%23308f68',
          '%238f304c',
          '%234d8f30',
          '%23334155',
          '%23475569',
          '%2364748b',
        ],
        borderColor: 'rgba(128,128,128,0.35)',
        borderWidth: 1,
      },
    ],
  },
  options: {
    rotation: -2.1362830044410597,
    zoomOutPercentage: 30,
    cutoutPercentage: 30,
    layout: {
      padding: {
        top: 28,
        bottom: 52,
        left: 32,
        right: 44,
      },
    },
    plugins: {
      legend: false,
      outlabels: {
        text: '%25l %25p',
        color: '%23ffffff',
        stretch: 6,
        padding: 2,
        lineWidth: 1,
        font: { minSize: 9, maxSize: 10 },
      },
      doughnutlabel: {
        labels: [
          {
            text: 'Mods',
            font: { size: 12 },
            color: 'rgba(148,163,184,0.85)',
          },
          {
            text: '104.9s',
            font: { size: 19, weight: 'bold' },
            color: '%2394a3b8',
          },
        ],
      },
    },
  },
}"/></p>

<br>

## Loader Steps

JEI/HEI excluded since their load time scales with overall item count.

<p align="center"><img alt="Loader Steps Heatmap" src="https://quickchart.io/chart.png?v=4&w=760&h=395&c={
  type: 'matrix',
  data: {
    datasets: [
      {
        data: [
          { x: 'Construct', y: 'CraftTweaker2', v: 0.1 },
          { x: 'PreInit', y: 'CraftTweaker2', v: 1.6 },
          { x: 'Init', y: 'CraftTweaker2', v: 0 },
          { x: 'IMC', y: 'CraftTweaker2', v: 0 },
          { x: 'PostInit', y: 'CraftTweaker2', v: 3.6 },
          { x: 'Other', y: 'CraftTweaker2', v: 0 },
          { x: 'Construct', y: 'Astral Sorcery', v: 0.1 },
          { x: 'PreInit', y: 'Astral Sorcery', v: 4.3 },
          { x: 'Init', y: 'Astral Sorcery', v: 0.4 },
          { x: 'IMC', y: 'Astral Sorcery', v: 0 },
          { x: 'PostInit', y: 'Astral Sorcery', v: 0.3 },
          { x: 'Other', y: 'Astral Sorcery', v: 0 },
          { x: 'Construct', y: 'Ender IO CEu', v: 0.5 },
          { x: 'PreInit', y: 'Ender IO CEu', v: 1 },
          { x: 'Init', y: 'Ender IO CEu', v: 0.1 },
          { x: 'IMC', y: 'Ender IO CEu', v: 1 },
          { x: 'PostInit', y: 'Ender IO CEu', v: 0 },
          { x: 'Other', y: 'Ender IO CEu', v: 1.5 },
          { x: 'Construct', y: 'Forestry', v: 0.2 },
          { x: 'PreInit', y: 'Forestry', v: 1 },
          { x: 'Init', y: 'Forestry', v: 0.2 },
          { x: 'IMC', y: 'Forestry', v: 0 },
          { x: 'PostInit', y: 'Forestry', v: 0.3 },
          { x: 'Other', y: 'Forestry', v: 1.4 },
          {
            x: 'Construct',
            y: 'Recurrent Complex Vol…',
            v: 0.1,
          },
          {
            x: 'PreInit',
            y: 'Recurrent Complex Vol…',
            v: 0.1,
          },
          {
            x: 'Init',
            y: 'Recurrent Complex Vol…',
            v: 0.2,
          },
          {
            x: 'IMC',
            y: 'Recurrent Complex Vol…',
            v: 0,
          },
          {
            x: 'PostInit',
            y: 'Recurrent Complex Vol…',
            v: 2.2,
          },
          {
            x: 'Other',
            y: 'Recurrent Complex Vol…',
            v: 0,
          },
          { x: 'Construct', y: 'IndustrialCraft 2', v: 0.3 },
          { x: 'PreInit', y: 'IndustrialCraft 2', v: 1.8 },
          { x: 'Init', y: 'IndustrialCraft 2', v: 0.3 },
          { x: 'IMC', y: 'IndustrialCraft 2', v: 0 },
          { x: 'PostInit', y: 'IndustrialCraft 2', v: 0.1 },
          { x: 'Other', y: 'IndustrialCraft 2', v: 0 },
          { x: 'Construct', y: 'OpenComputers', v: 0.1 },
          { x: 'PreInit', y: 'OpenComputers', v: 0.8 },
          { x: 'Init', y: 'OpenComputers', v: 1 },
          { x: 'IMC', y: 'OpenComputers', v: 0 },
          { x: 'PostInit', y: 'OpenComputers', v: 0 },
          { x: 'Other', y: 'OpenComputers', v: 0.4 },
          { x: 'Construct', y: 'NuclearCraft', v: 0 },
          { x: 'PreInit', y: 'NuclearCraft', v: 1.5 },
          { x: 'Init', y: 'NuclearCraft', v: 0.1 },
          { x: 'IMC', y: 'NuclearCraft', v: 0 },
          { x: 'PostInit', y: 'NuclearCraft', v: 0.7 },
          { x: 'Other', y: 'NuclearCraft', v: 0 },
          {
            x: 'Construct',
            y: 'Quark: RotN Edition',
            v: 0,
          },
          {
            x: 'PreInit',
            y: 'Quark: RotN Edition',
            v: 2.1,
          },
          {
            x: 'Init',
            y: 'Quark: RotN Edition',
            v: 0,
          },
          {
            x: 'IMC',
            y: 'Quark: RotN Edition',
            v: 0,
          },
          {
            x: 'PostInit',
            y: 'Quark: RotN Edition',
            v: 0.1,
          },
          {
            x: 'Other',
            y: 'Quark: RotN Edition',
            v: 0,
          },
          {
            x: 'Construct',
            y: 'AE2 Unofficial Extend…',
            v: 0.1,
          },
          {
            x: 'PreInit',
            y: 'AE2 Unofficial Extend…',
            v: 0.9,
          },
          {
            x: 'Init',
            y: 'AE2 Unofficial Extend…',
            v: 0.1,
          },
          {
            x: 'IMC',
            y: 'AE2 Unofficial Extend…',
            v: 0,
          },
          {
            x: 'PostInit',
            y: 'AE2 Unofficial Extend…',
            v: 0.2,
          },
          {
            x: 'Other',
            y: 'AE2 Unofficial Extend…',
            v: 0.6,
          },
        ],
        backgroundColor(c) {
          const v = c.dataset.data[c.dataIndex].v;
          if (v %3C= 0) return 'rgba(128,128,128,0.12)';
          if (v %3C 0.2) return 'rgba(59,130,246,0.22)';
          const t = Math.min(1, v / 4.3);
          if (t %3C 0.35) return 'rgba(29,78,216,' %2B (0.68 %2B t * 0.85).toFixed(2) %2B ')';
          if (t %3C 0.7) return 'rgba(180,83,9,' %2B (0.78 %2B t * 0.25).toFixed(2) %2B ')';
          return 'rgba(185,28,28,' %2B (0.86 %2B t * 0.14).toFixed(2) %2B ')';
        },
        borderColor: 'rgba(128,128,128,0.22)',
        borderWidth: 1,
        width(c) {
          const a = c.chart.chartArea;
          return a ? a.width / 6 - 2 : 40;
        },
        height(c) {
          const a = c.chart.chartArea;
          return a ? a.height / 10 - 2 : 22;
        },
      },
    ],
  },
  options: {
    plugins: {
      legend: { display: false },
      title: {
        display: true,
        text: 'Top 10 Mods × FML Phases (seconds · hotter = slower)',
        color: '%2394a3b8',
        font: { size: 11 },
      },
      datalabels: {
        display: true,
        color: '%23ffffff',
        font: { size: 10, weight: 'bold' },
        formatter(d) {
          return d.v >= 0.2 ? d.v.toFixed(1) : '';
        },
      },
    },
    scales: {
      x: {
        type: 'category',
        labels: [
          'Construct',
          'PreInit',
          'Init',
          'IMC',
          'PostInit',
          'Other',
        ],
        offset: true,
        ticks: { autoSkip: false, color: '%2394a3b8', font: { size: 11 } },
        grid: { display: false },
      },
      y: {
        type: 'category',
        labels: [
          'AE2 Unofficial Extend…',
          'Quark: RotN Edition',
          'NuclearCraft',
          'OpenComputers',
          'IndustrialCraft 2',
          'Recurrent Complex Vol…',
          'Forestry',
          'Ender IO CEu',
          'Astral Sorcery',
          'CraftTweaker2',
        ],
        offset: true,
        ticks: { autoSkip: false, color: '%2394a3b8', font: { size: 11 } },
        grid: { display: false },
      },
    },
  },
}"/></p>

<br>

## Boot Time Flow & Engine Breakdown

<p align="center"><img alt="Boot Time Flow (Sankey)" src="https://quickchart.io/chart.png?v=4&w=760&h=460&c={
  type: 'sankey',
  data: {
    datasets: [
      {
        data: [
          { from: 'Boot 196s', to: 'Mods 105s', flow: 105 },
          { from: 'Boot 196s', to: 'Engine 91s', flow: 91 },
          { from: 'Mods 105s', to: 'Top mods (49s)', flow: 49 },
          { from: 'Mods 105s', to: 'Other >1s (13s)', flow: 13 },
          { from: 'Mods 105s', to: 'Fast/Instant (43s)', flow: 43 },
          {
            from: 'Engine 91s',
            to: 'CT ZenScript (12.2s)',
            flow: 12,
          },
          {
            from: 'Engine 91s',
            to: 'Dynamic model setup (11.7s)',
            flow: 12,
          },
          {
            from: 'Engine 91s',
            to: 'Cleanroom discovery (9.3s)',
            flow: 9,
          },
          {
            from: 'Engine 91s',
            to: 'VF sprite preload (4.2s)',
            flow: 4,
          },
          {
            from: 'Engine 91s',
            to: 'Other engine (53.7s)',
            flow: 54,
          },
        ],
        colorFrom: '%232563eb',
        colorTo: '%230d9488',
        colorMode: 'gradient',
        color: '%23f8fafc',
      },
    ],
  },
  options: {
    layout: {
      padding: {
        top: 8,
        bottom: 26,
        left: 8,
        right: 8,
      },
    },
    nodeLabels: {
      color: '%23f8fafc',
      backgroundColor: 'rgba(15,23,42,0.82)',
      borderRadius: 4,
      padding: 2,
      font: { size: 9, weight: 'bold' },
    },
    plugins: {
      legend: { display: false },
      title: {
        display: true,
        text: 'Where 196s goes · Atlas 8192×8192 (256 MB VRAM)',
        color: '%2394a3b8',
        font: { size: 11 },
      },
    },
  },
}"/></p>

<br>

## TOP JEI Registered Plugins

152 plugins · Total 8.7s · Plugins 2.5s wall / 4.8s CPU [1.97x parallel] · Registry 1.2s · Categories 0.5s · +140 more (1.18s)

<p align="center"><img alt="TOP JEI Registered Plugins" src="https://quickchart.io/chart.png?v=4&w=820&h=363&c={
  type: 'bar',
  data: {
    labels: [
      'jeresources.jei.JEIConfig (0.76s)',
      'mezz.jei.plugins.vanilla.VanillaPlugin (0.75s)',
      'com.buuz135.industrial.jei.JEICustomPlugin (0.51s)',
      'com.rwtema.extrautils2.crafting.jei.XUJEIPlugin (0.37s)',
      'crazypants.enderio.machines.integration.jei.MachinesPlugin (0.31s)',
      'ic2.jeiIntegration.SubModule (0.24s)',
      'knightminer.tcomplement.plugin.jei.JEIPlugin (0.18s)',
      'cofh.thermalexpansion.plugins.jei.JEIPluginTE (0.17s)',
      'crazypants.enderio.base.integration.jei.JeiPlugin (0.13s)',
      'roidrole.thaumicinfo.HEIPlugin (0.10s)',
      'ninjabrain.gendustryjei.GendustryJEIPlugin (0.08s)',
      'mezz.jei.plugins.jei.JEIInternalPlugin (0.06s)',
    ],
    datasets: [
      {
        type: 'bar',
        data: [0.76, 0.75, 0.51, 0.37, 0.31, 0.24, 0.18, 0.17, 0.13, 0.1, 0.08, 0.06],
        backgroundColor: '%230284c7',
        barThickness: 2,
      },
      {
        type: 'line',
        data: [0.76, 0.75, 0.51, 0.37, 0.31, 0.24, 0.18, 0.17, 0.13, 0.1, 0.08, 0.06],
        showLine: false,
        pointRadius: 5,
        pointBackgroundColor: '%2338bdf8',
        pointBorderColor: '%230284c7',
        pointBorderWidth: 1.5,
      },
    ],
  },
  options: {
    indexAxis: 'y',
    layout: {
      padding: { right: 16 },
    },
    plugins: {
      legend: { display: false },
      title: {
        display: true,
        text: 'Plugin registration time (s · full class names)',
        color: '%2394a3b8',
        font: { size: 11 },
      },
    },
    scales: {
      x: {
        beginAtZero: true,
        grace: '4%25',
        ticks: {
          color: '%2394a3b8',
          font: { size: 11 },
        },
        grid: {
          color: 'rgba(128,128,128,0.22)',
        },
      },
      y: {
        ticks: {
          autoSkip: false,
          color: '%2394a3b8',
          font: { size: 10 },
        },
        grid: { display: false },
      },
    },
  },
}"/></p>

<br>

## Top Silent Stalls

Top freezes: **10s** @11s (Cleanroom mod discovery) · **5s** @135s (VF sprite preload) · **3s** @130s (TCon texture gen) · **3s** @187s (CleanMix: Added class metadata fo…)

<p align="center"><img alt="Silent Stall Spikes" src="https://quickchart.io/chart.png?v=4&w=760&h=240&c={
  type: 'bar',
  data: {
    datasets: [
      {
        data: [
          { x: 11, y: 10 },
          { x: 135, y: 5 },
          { x: 130, y: 3 },
          { x: 187, y: 3 },
          { x: 17, y: 2 },
          { x: 23, y: 2 },
          { x: 48, y: 2 },
          { x: 82, y: 2 },
          { x: 125, y: 2 },
          { x: 127, y: 2 },
        ],
        backgroundColor: [
          '%23dc2626',
          '%23ea580c',
          '%23d97706',
          '%23d97706',
          '%23d97706',
          '%23d97706',
          '%23d97706',
          '%23d97706',
          '%23d97706',
          '%23d97706',
        ],
        barThickness: 5,
      },
    ],
  },
  options: {
    plugins: {
      legend: { display: false },
      title: {
        display: true,
        text: 'Silent stalls across boot timeline (1s precision)',
        color: '%2394a3b8',
        font: { size: 11 },
      },
    },
    scales: {
      x: {
        type: 'linear',
        offset: false,
        min: 0,
        max: 196,
        ticks: {
          color: '%2394a3b8',
          font: { size: 11 },
        },
        grid: {
          color: 'rgba(128,128,128,0.22)',
        },
        title: { display: true, text: 'Boot uptime (s)', color: '%2394a3b8' },
      },
      y: {
        beginAtZero: true,
        ticks: {
          color: '%2394a3b8',
          font: { size: 11 },
        },
        grid: {
          color: 'rgba(128,128,128,0.22)',
        },
        title: { display: true, text: 'Pause (s)', color: '%2394a3b8' },
      },
    },
  },
}"/></p>

<br>

> 💡 **Optional (<1.5s overhead):** Want GC/Heap graph & millisecond freeze timing? Run `npx mc-benchmark --enable-extra-logs`, launch Minecraft once, then re-run `mc-benchmark`. Revert anytime with `--disable-extra-logs`.
