(() => {
  'use strict';
  const root = document.getElementById('validation'), results = globalThis.WATCH_BENCHMARK;
  if (!root || !results) return;
  function element(tag, value) {
    const node = document.createElement(tag);
    node.textContent = value;
    return node;
  }
  root.append(element('h2', 'What the held-out replays showed'));
  root.append(element('p', 'On June 17, 2023, allowing a brief turn slightly reduced mean separation error at Galveston and increased it in San Francisco Bay. Straight-course projection is the map default. The same pair can be inspected with either model.'));
  for (const area of results.regions) {
    const block = document.createElement('section');
    block.append(element('h3', area.region));
    block.append(element('p', area.covered.toLocaleString() + ' of ' + area.candidates.toLocaleString() +
      ' eligible pair-windows had continuous coverage for both vessels. They included ' +
      area.uniquePairs.toLocaleString() + ' distinct pairs. Recent courses supported a turn for at least one vessel in ' +
      area.turning.toLocaleString() + ' windows.'));
    const table = document.createElement('table');
    const header = table.createTHead().insertRow();
    for (const label of ['Forecast', 'Mean absolute error (nm)', 'Close passes flagged', 'False alerts', 'Missed close passes']) {
      const cell = element('th', label); cell.scope = 'col'; header.append(cell);
    }
    const body = table.createTBody();
    for (const [label, model] of [['Straight', area.scores.linear], ['Turning', area.scores.turn]]) {
      const row = body.insertRow(), title = element('th', label);
      title.scope = 'row'; row.append(title);
      for (const value of [model.mean.toFixed(3), model.hit, model.falseAlert, model.missed]) row.append(element('td', value));
    }
    block.append(table); root.append(block);
  }
  root.append(element('p', 'A close pass here means the two reported AIS positions came within 0.25 nautical miles at some point in the ten-minute window. The benchmark includes minima at the window boundaries. The map lists approaching pairs with an interior minimum at least 30 seconds ahead and at least 0.05 nm of predicted closing. These error counts describe the model comparison. They do not measure collision likelihood or the performance of operational alarms.'));
  const p = document.createElement('p'), a = element('a', 'Reproduce the comparison on GitHub');
  a.href = 'https://github.com/jz0204/ais_visual/blob/main/analysis/watch-backtest.cjs'; p.append(a); root.append(p);
})();
