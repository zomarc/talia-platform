/**
 * White-paper DTD chart for the MR Retrospect PDF.
 */

import { buildDtdAxisScale } from './dtdHorizon.js';
import { getMrRolePrintColor } from './mrModels/display.js';
import {
  printAxis,
  printLegend,
  renderPrintChart,
} from './printChartCapture.js';

/**
 * @param {{
 *   steps?: object[],
 *   selectedDtd?: number|null,
 *   showLegends?: boolean,
 *   showAxisLabels?: boolean,
 * }} [options]
 * @returns {{ id: string, title: string, image: string }[]}
 */
export function captureMrRetrospectCharts({
  steps = [],
  selectedDtd = null,
  showLegends = true,
  showAxisLabels = true,
} = {}) {
  if (typeof document === 'undefined' || !steps.length) return [];
  const sourceColor = getMrRolePrintColor('source');
  const taliaColor = getMrRolePrintColor('talia');
  const namedColor = getMrRolePrintColor('named');
  const dtdAxis = buildDtdAxisScale(steps.map((row) => row.dtd));
  const xAxis = printAxis(dtdAxis.title, showAxisLabels);
  const categoryReverse = dtdAxis.categoryReverse;
  const pointRadius = steps.map((row) => (
    selectedDtd != null && Number(row.dtd) === Number(selectedDtd) ? 5 : 3
  ));
  const image = renderPrintChart({
    type: 'line',
    data: {
      labels: dtdAxis.labels,
      datasets: [
        {
          label: 'Source expected',
          data: steps.map((row) => Math.round(Number(row.sourceExpectedGuests) || 0)),
          borderColor: sourceColor,
          backgroundColor: sourceColor,
          tension: 0.15,
          pointRadius,
        },
        {
          label: 'Talia expected',
          data: steps.map((row) => Math.round(Number(row.taliaExpectedGuests) || 0)),
          borderColor: taliaColor,
          backgroundColor: taliaColor,
          tension: 0.15,
          pointRadius,
        },
        {
          label: 'Named (outcome)',
          data: steps.map((row) => Math.round(Number(row.outcomeNamed) || 0)),
          borderColor: namedColor,
          backgroundColor: namedColor,
          borderDash: [5, 4],
          tension: 0,
          pointRadius: 0,
        },
      ],
    },
    options: {
      plugins: {
        legend: printLegend(showLegends),
        tooltip: { enabled: false },
      },
      scales: {
        x: {
          reverse: categoryReverse,
          ...xAxis,
          beginAtZero: undefined,
          ticks: {
            ...xAxis.ticks,
            autoSkip: dtdAxis.mode === 'weeks',
            maxRotation: 0,
            callback: dtdAxis.tickCallback,
          },
        },
        y: printAxis('Guests', showAxisLabels),
      },
    },
  }, 1400, 560);

  return [{
    id: 'dtd',
    title: dtdAxis.title,
    image,
  }];
}
