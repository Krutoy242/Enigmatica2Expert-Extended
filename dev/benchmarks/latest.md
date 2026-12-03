## Minecraft load time benchmark

---

<p align="center" style="font-size:160%;">
MC total load time:<br>
292 sec
<br>
<sup><sub>(
4:52 min
)</sub></sup>
</p>

<br>
<!--
Note for image scripts:
  - Newlines are ignored
  - This characters cant be used: +<"%#
-->
<p align="center">
<img alt="Loading Timeline" src="https://quickchart.io/chart.png?w=400&h=60&c={
  type: 'horizontalBar',
  data: {
    datasets: [
        {label: 'Mixins\n', data: [48.00]},
        {label: 'Construction\n', data: [46.00]},
        {label: 'PreInit\n', data: [145.00]},
        {label: 'Init\n', data: [51.00]},
    ]
  },
  options: {
    layout: { padding: { top: 10 } },
    scales: {
      xAxes: [{display: false, stacked: true}],
      yAxes: [{display: false, stacked: true}],
    },
    elements: {rectangle: {borderWidth: 2}},
    legend: {display: false},
    plugins: {datalabels: {
      color: 'white',
      font: {
        family: 'Consolas',
      },
      formatter: (value, context) =>
        [context.dataset.label, value, 's'].join('')
    }},
    annotation: {
      clip: false,
      annotations: [{
          type: 'line',
          scaleID: 'x-axis-0',
          value: 48,
          borderColor: 'black',
          label: {
            content: 'Window appear',
            fontSize: 8,
            enabled: true,
            xPadding: 8, yPadding: 2,
            yAdjust: -20
          },
        }
      ]
    },
  }
}"/>
</p>

<br>

# Mods Loading Time

<p align="center">
<img alt="Mods Loading Time" src="https://quickchart.io/chart.png?w=400&h=300&c={
  type: 'outlabeledPie',
  options: {
    rotation: Math.PI,
    cutoutPercentage: 25,
    plugins: {
      legend: !1,
      outlabels: {
        stretch: 5,
        padding: 1,
        text: (v,i)=>[
          v.labels[v.dataIndex],' ',
          (v.percent*1000|0)/10,
          String.fromCharCode(37)].join('')
      }
    }
  },
  data: {...
`
5161a8  7.56s CraftTweaker2;
6a3eba  5.97s Ender IO CEu;
5A359E  1.51s [VF ModelBake];
8f304e  5.66s Astral Sorcery;
213664  4.69s Forestry;
1C2E55  1.19s [VF ModelBake];
a651a8  4.13s IndustrialCraft 2;
3e8160  4.04s The Twilight Forest;
cd922c  4.03s NuclearCraft;
813e81  4.06s OpenComputers;
176e6e  3.59s Recurrent Complex Volts;
436e17  4.23s Had Enough Items;
395E14  8.29s [JEI Plugins];
3e68ba  2.85s AE2 Unofficial Extended Life;
35589E  0.70s [VF ModelBake];
7c813e  2.76s Thaumcraft;
308f7e  2.69s Quark: RotN Edition;
308f53  2.69s Village Names;
8c2ccd  2.71s Immersive Engineering;
6e5e17  2.68s Tinkers' Antique;
444444 38.46s 23 Other mods;
333333 52.44s 158 'Fast' mods (1.0s - 0.1s);
222222  8.61s 307 'Instant' mods (%3C 0.1s)
`
    .split(';').reduce((a, l) => {
      l.match(/(\w{6}) *(\d*\.\d*) ?s (.*)/s)
      .slice(1).map((a, i) => [[String.fromCharCode(35),a].join(''), a,
        a.length > 15 ? a.split(/(?%3C=.{9})\s(?=\S{5})/).join('\n') : a
      ][i])
      .forEach((s, i) =>
        [a.datasets[0].backgroundColor, a.datasets[0].data, a.labels][i].push(s)
      );
      return a
    }, {
      labels: [],
      datasets: [{
        backgroundColor: [],
        data: [],
        borderColor: 'rgba(22,22,22,0.3)',
        borderWidth: 1
      }]
    })
  }
}"/>
</p>

<br>

# Loader steps

Show how much time each mod takes on each game load phase.

JEI/HEI not included, since its load time based on other mods and overal item count.

<p align="center">
<img alt="Loader Steps" src="https://quickchart.io/chart.png?w=400&h=450&c={
  options: {
    scales: {
      xAxes: [{stacked: true}],
      yAxes: [{stacked: true}],
    },
    plugins: {
      datalabels: {
        anchor: 'end',
        align: 'top',
        color: 'white',
        backgroundColor: 'rgba(46, 140, 171, 0.6)',
        borderColor: 'rgba(41, 168, 194, 1.0)',
        borderWidth: 0.5,
        borderRadius: 3,
        padding: 0,
        font: {size:10},
        formatter: (v,ctx) =>
          ctx.datasetIndex!=ctx.chart.data.datasets.length-1 ? null
            : [((ctx.chart.data.datasets.reduce((a,b)=>a- -b.data[ctx.dataIndex],0)*10)|0)/10,'s'].join('')
      },
      colorschemes: {
        scheme: 'office.Damask6'
      }
    }
  },
  type: 'bar',
  data: {...(() => {
    let a = { labels: [], datasets: [] };
`
0: Construction;
1: Loading Resources;
2: PreInitialization;
3: Initialization;
4: InterModComms;
5: LoadComplete;
6: ModIdMapping;
7: Other
`
    .split(';')
      .map(l => l.match(/\d: (.*)/).slice(1))
      .forEach(([name]) => a.datasets.push({ label: name, data: [] }));
`
                                  0      1      2      3      4      5      6      7;
CraftTweaker2                 | 0.16| 0.00| 3.00| 4.36| 0.00| 0.04| 0.00| 0.00;
Ender IO CEu                  | 0.75| 0.01| 2.20| 0.17| 1.33| 0.00| 0.02| 1.51;
Astral Sorcery                | 0.14| 0.00| 4.52| 0.99| 0.00| 0.00| 0.00| 0.00;
Forestry                      | 0.45| 0.01| 2.16| 0.89| 0.00| 0.00| 0.00| 1.19;
IndustrialCraft 2             | 0.52| 0.01| 2.92| 0.69| 0.00| 0.00| 0.00| 0.00;
The Twilight Forest           | 2.18| 0.01| 1.66| 0.20| 0.00| 0.00| 0.00| 0.00;
NuclearCraft                  | 0.05| 0.01| 3.04| 0.90| 0.00| 0.00| 0.03| 0.00;
OpenComputers                 | 0.14| 0.01| 1.37| 1.58| 0.08| 0.00| 0.00| 0.44;
Recurrent Complex Volts       | 0.26| 0.00| 0.35| 2.98| 0.00| 0.00| 0.00| 0.00;
AE2 Unofficial Extended Life  | 0.07| 0.01| 1.47| 0.60| 0.01| 0.00| 0.00| 0.70;
[Mod Average]                 | 0.08| 0.00| 0.16| 0.08| 0.00| 0.01| 0.00| 0.01
`
    .split(';').slice(1)
      .map(l => l.split('|').map(s => s.trim()))
      .forEach(([name, ...arr], i) => {
        a.labels.push(name);
        arr.forEach((v, j) => a.datasets[j].data[i] = v)
      }); return a
  })()}
}"/>
</p>

<br>

# TOP JEI Registered Plugis

<p align="center">
<img alt="TOP JEI Registered Plugis" src="https://quickchart.io/chart.png?w=500&h=200&c={
  options: {
    elements: { rectangle: { borderWidth: 1 } },
    legend: false,
    scales: {
      yAxes: [{ ticks: { fontSize: 9, fontFamily: 'Verdana' }}],
    },
  },
  type: 'horizontalBar',
    data: {...(() => {
      let a = {
        labels: [], datasets: [{
          backgroundColor: 'rgba(0, 99, 132, 0.5)',
          borderColor: 'rgb(0, 99, 132)',
          data: []
        }]
      };
`
 1.09: jeresources.jei.JEIConfig;
 0.82: mezz.jei.plugins.vanilla.VanillaPlugin;
 0.75: ic2.jeiIntegration.SubModule;
 0.72: com.rwtema.extrautils2.crafting.jei.XUJEIPlugin;
 0.56: com.buuz135.industrial.jei.JEICustomPlugin;
 0.52: crazypants.enderio.machines.integration.jei.MachinesPlugin;
 0.37: knightminer.tcomplement.plugin.jei.JEIPlugin;
 0.24: exnihilocreatio.compatibility.jei.CompatJEI;
 0.21: cofh.thermalexpansion.plugins.jei.JEIPluginTE;
 0.20: lach_01298.qmd.jei.QMDJEI;
 0.18: roidrole.thaumicinfo.HEIPlugin;
 0.16: crazypants.enderio.base.integration.jei.JeiPlugin;
 2.46: Other
`
        .split(';')
        .map(l => l.split(':'))
        .forEach(([time, name]) => {
          a.labels.push(name);
          a.datasets[0].data.push(time)
        })
        ; return a
    })()
  }
}"/>
</p>

<br>

# FML Stuff

Loading bars that usually not related to specific mods.

⚠️ Shows only steps that took 1.0 sec or more.

<p align="center">
<img alt="FML Stuff" src="https://quickchart.io/chart.png?w=500&h=400&c={
  options: {
    rotation: Math.PI*1.125,
    cutoutPercentage: 55,
    plugins: {
      legend: !1,
      outlabels: {
        stretch: 5,
        padding: 1,
        text: (v)=>v.labels
      },
      doughnutlabel: {
        labels: [
          {
            text: 'FML stuff:',
            color: 'rgba(128, 128, 128, 0.5)',
            font: {size: 18}
          },
          {
            text: '117.42s',
            color: 'rgba(128, 128, 128, 1)',
            font: {size: 22}
          }
        ]
      },
    }
  },
  type: 'outlabeledPie',
  data: {...(() => {
    let a = {
      labels: [],
      datasets: [{
        backgroundColor: [],
        data: [],
        borderColor: 'rgba(22,22,22,0.3)',
        borderWidth: 2
      }]
    };
`
994400  1.72s Reloading;
005F99  2.48s Loading Resource - AssetLibrary;
409900  1.02s CCL ModelLoading: Blocks;
2C9900  4.88s Preloading 53594 textures;
229900  1.75s Texture loading;
009911  5.64s Posting bake events;
00991C 35.49s Setting up dynamic models;
009926 35.60s Loading Resource - ModelManager;
00998C 36.44s Rendering Setup;
440099  1.29s XML Recipes;
4F0099  1.84s InterModComms;
990069 13.55s [VintageFix]: Texture search 96288 sprites;
99005F  5.02s Preloaded 34001 sprites
`
    .split(';')
      .map(l => l.match(/(\w{6}) *(\d*\.\d*) ?s (.*)/s))
      .forEach(([, col, time, name]) => {
        a.labels.push([
          name.length > 15 ? name.split(/(?%3C=.{11})\s(?=\S{6})/).join('\n') : name
          , ' ', time, 's'
        ].join(''));
        a.datasets[0].data.push(parseFloat(time));
        a.datasets[0].backgroundColor.push([String.fromCharCode(35), col].join(''))
      })
      ; return a
  })()}
}"/>
</p>
