/**
 * White-paper DTD chart for the MR Retrospect PDF.
 */

import { buildDtdAxisScale } from './dtdHorizon.js';
import {
  PRINT_NAMED,
  PRINT_SOURCE,
  PRINT_TALIA,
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
  const dtdAxis = buildDtdAxisScale(steps.map((row) => row.dtd));
  const xAxis = printAxis(dtdAxis.title, showAxisLabels);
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
          borderColor: PRINT_SOURCE,
          backgroundColor: PRINT_SOURCE,
          tension: 0.15,
          pointRadius,
        },
        {
          label: 'Talia expected',
          data: steps.map((row) => Math.round(Number(row.taliaExpectedGuests) || 0)),
          borderColor: PRINT_TALIA,
          backgroundColor: PRINT_TALIA,
          tension: 0.15,
          pointRadius,
        },
        {
          label: 'Named (outcome)',
          data: steps.map((row) => Math.round(Number(row.outcomeNamed) || 0)),
          borderColor: PRINT_NAMED,
          backgroundColor: PRINT_NAMED,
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
          reverse: true,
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
