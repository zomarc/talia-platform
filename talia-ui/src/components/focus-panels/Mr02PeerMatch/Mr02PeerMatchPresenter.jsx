/**
 * MR02 Peer Match — bands, ladder, peers, prior PR% → forward MR%.
 */

import React, { useEffect } from 'react';
import { useReportShellOptions } from '../../../hooks/useReportShellOptions';
import { formatMrPctPrecise } from '../GroupsExplorer/groupsMaterialisation';
import { PEER_CANDIDATE_CAP, DTD_PRESETS } from '../../../lib/mr02PeerMatchLogic.js';
import {
  buildMr02PeerMatchExport,
  buildMr02PeerMatchExportRows,
  buildMr02PeerMatchMarkdown,
  MR02_PEER_MATCH_EXPORT_COLUMNS,
} from '../../../lib/mr02PeerMatchPrint.js';
import { payloadFromReport, registerPanelDataExport } from '../../../lib/panelDataExport';
import ReportDataDetails from '../../shared/ReportDataDetails';
import ReportProvenance from '../../shared/ReportProvenance';
import ReportSnapshot from '../../shared/ReportSnapshot';
import './mr02-peer-match.css';

const formatInt = (value) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return Math.round(n).toLocaleString('en-GB');
};

const formatPct = (value) => {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return formatMrPctPrecise(Number(value));
};

const formatWeight = (value) => {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return `${(Number(value) * 100).toFixed(1)}%`;
};

const priorityBadgeClass = (level) => {
  const key = String(level || '').toUpperCase();
  if (key === 'CRITICAL') return 'mr02-peer-match__badge mr02-peer-match__badge--critical';
  if (key === 'HIGH') return 'mr02-peer-match__badge mr02-peer-match__badge--high';
  return 'mr02-peer-match__badge';
};

const BandTable = ({ title, rows, labelKey = 'label' }) => (
  <div className="mr02-peer-match__band-block">
    <h4 className="mr02-peer-match__band-title">{title}</h4>
    <table className="mr02-peer-match__band-table">
      <thead>
        <tr>
          <th scope="col">Band</th>
          <th scope="col">Range</th>
        </tr>
      </thead>
      <tbody>
        {(rows || []).map((row) => (
          <tr
            key={row.band}
            className={row.active ? 'mr02-peer-match__band-row--active' : undefined}
          >
            <td>{row.band}</td>
            <td>{row[labelKey]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const Metric = ({ label, value }) => (
  <div>
    <span className="mr02-peer-match__metric-label">{label}</span>
    <span className="mr02-peer-match__metric-value">{value}</span>
  </div>
);

const Mr02PeerMatchPresenter = ({
  target,
  viewModel,
  groupOptions = [],
  pickedGroupId,
  onPick,
  onPeerClick,
  selectedDtd = 90,
  onDtdChange,
  dtdPresets = DTD_PRESETS,
  observationMode = 'forward',
  loading = false,
  error = null,
  onRetry = null,
  selectedSailCode = '',
  historyWindow = null,
  queryShip = null,
  peersLoading = false,
  panelInstanceId,
  panelComponentId,
}) => {
  const {
    showSnapshot,
    showDetails,
    showFilters,
    showProvenance,
    reportShellClassName,
  } = useReportShellOptions(panelComponentId, panelInstanceId);

  const ladder = viewModel?.ladder;
  const scored = viewModel?.scored;
  const bands = viewModel?.bands;
  const keys = viewModel?.keys;
  const peerRows = viewModel?.peerRows || [];
  const priority = viewModel?.priority;
  const priorPr = viewModel?.priorPr;
  const forwardMr = viewModel?.forwardMr ?? scored?.rate;
  const ladderReasons = viewModel?.ladderReasons || ladder?.reasons || [];
  const matched = Boolean(ladder && !ladder.insufficient && ladder.matchLevel != null);

  const modeLabel = observationMode === 'historic'
    ? 'Historic observation'
    : observationMode === 'forward'
      ? 'Forward (open sailing)'
      : 'Observation';

  const subtitle = selectedSailCode
    ? `Sailing ${selectedSailCode}. ${modeLabel}. Peer universe: sailed groups ${historyWindow?.dateFrom || '…'} → ${historyWindow?.dateTo || '…'}${queryShip ? ` · ship ${queryShip}` : ''}.`
    : `Select a sailing (and group). Peer universe uses trailing 36 months ending at the observation as-of${queryShip ? ` on ${queryShip}` : ''}.`;

  useEffect(() => {
    if (!panelInstanceId && !panelComponentId) return undefined;
    const exportModel = {
      title: 'MR02 Peer Match',
      subtitle,
      target,
      viewModel,
      observationMode,
      selectedDtd,
    };
    return registerPanelDataExport({
      panelInstanceId,
      panelComponentId,
      getPayload: () => payloadFromReport({
        title: 'MR02 Peer Match',
        html: buildMr02PeerMatchExport(exportModel),
        markdown: buildMr02PeerMatchMarkdown(exportModel),
        columns: MR02_PEER_MATCH_EXPORT_COLUMNS,
        rows: buildMr02PeerMatchExportRows(exportModel),
      }),
    });
  }, [
    panelInstanceId,
    panelComponentId,
    subtitle,
    target,
    viewModel,
    observationMode,
    selectedDtd,
  ]);

  // Forward: observation DTD is capped at days-to-sail — only list reachable checkpoints
  const dtdOptions = observationMode === 'forward' && target?.dtd != null
    ? [...new Set(
      [Number(target.dtd), ...dtdPresets.filter((n) => n <= Number(target.dtd))]
        .filter((n) => Number.isFinite(n) && n >= 0)
    )].sort((a, b) => b - a)
    : [...dtdPresets];

  return (
    <article
      className={['focus-panel', 'talia-report', 'mr02-peer-match', reportShellClassName].filter(Boolean).join(' ')}
      role="region"
      aria-label="MR02 Peer Match"
    >
      <header className="talia-report__header">
        <div className="talia-report__header-left">
          <h2 className="talia-report__title">MR02 Peer Match</h2>
          <p className="talia-report__subtitle">{subtitle}</p>
        </div>
      </header>

      {showFilters ? (
        <div className="talia-report-filters" aria-label="Peer match target">
          <label className="talia-report-filters__group">
            <span className="talia-report-filters__label">Group</span>
            <select
              className="talia-report-filters__input"
              value={pickedGroupId || ''}
              onChange={(event) => onPick?.(event.target.value)}
              disabled={!groupOptions.length}
            >
              {!groupOptions.length ? (
                <option value="">No groups in scope</option>
              ) : (
                groupOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))
              )}
            </select>
          </label>
          <label className="talia-report-filters__group">
            <span className="talia-report-filters__label">
              {observationMode === 'historic' ? 'Observation DTD' : 'DTD'}
            </span>
            <select
              className="talia-report-filters__input"
              value={selectedDtd}
              onChange={(event) => onDtdChange?.(Number(event.target.value))}
            >
              {dtdOptions.map((dtd) => (
                <option key={dtd} value={dtd}>{dtd}</option>
              ))}
            </select>
          </label>
          {target?.asOfDate ? (
            <div className="talia-report-filters__group">
              <span className="talia-report-filters__label">As-of</span>
              <span className="talia-report-filters__value">{target.asOfDate}</span>
            </div>
          ) : null}
          {priority?.level ? (
            <div className="talia-report-filters__group">
              <span className="talia-report-filters__label">Review</span>
              <span className={priorityBadgeClass(priority.level)}>{priority.level}</span>
            </div>
          ) : null}
        </div>
      ) : null}

      {loading ? (
        <div className="talia-callout" role="status">
          {peersLoading ? 'Loading historic peer path days…' : 'Loading peer universe…'}
        </div>
      ) : null}
      {error ? (
        <div className="talia-callout talia-callout--warning" role="alert">
          {String(error)}
          {onRetry ? (
            <button type="button" className="talia-btn talia-btn--secondary" onClick={onRetry}>Retry</button>
          ) : null}
        </div>
      ) : null}
      {viewModel?.message ? (
        <div className="talia-callout" role="note">{viewModel.message}</div>
      ) : null}
      {viewModel?.dataGaps?.length ? (
        <div className="talia-callout" role="note">
          Data gaps on target ({viewModel.dataGaps.join(', ')}) force earlier ladder fallback until warehouse fields land.
        </div>
      ) : null}

      <ReportSnapshot
        visible={showSnapshot}
        items={[
          { key: 'prior', label: 'Prior PR%', value: formatPct(priorPr) },
          { key: 'forward', label: 'Forward MR%', value: formatPct(forwardMr) },
          { key: 'source', label: 'Source MR', value: formatPct(target?.sourceMr) },
          { key: 'level', label: 'Match level', value: ladder?.matchLevel != null ? `L${ladder.matchLevel}` : '—' },
          { key: 'n', label: 'Sample n', value: formatInt(ladder?.sampleSize) },
          { key: 'expected', label: 'MR02 expected', value: formatInt(scored?.expectedGuests) },
        ]}
      />

      <div className="mr02-peer-match__body">
        <main className="talia-report__content talia-report__content--scroll">
          <section className="mr02-peer-match__section" aria-label="Model result">
            <h3 className="mr02-peer-match__heading">Prior PR% → Forward MR%</h3>
            {scored ? (
              <div className={['mr02-peer-match__result', matched ? 'mr02-peer-match__result--matched' : ''].filter(Boolean).join(' ')}>
                <p className="mr02-peer-match__result-lead">
                  {ladder?.insufficient
                    ? `Provisional Prior PR% ${formatPct(priorPr)}. Forward MR% ${formatPct(forwardMr)} is the expectation from here (named guests are certain). Source MR is comparison only.`
                    : observationMode === 'historic'
                      ? `At DTD ${selectedDtd}, the model would have assigned Prior PR% ${formatPct(priorPr)} (L${ladder?.matchLevel ?? '—'}, n=${formatInt(ladder?.sampleSize)}${ladder?.functional ? ', functional' : ''}). Forward MR% ${formatPct(forwardMr)} is the expectation given naming as of that date. Source MR is comparison only.`
                      : `Step ${target?.named > 0 ? 'B' : 'A'} · Prior PR% ${formatPct(priorPr)} from L${ladder?.matchLevel ?? '—'}${ladder?.functional ? ' (functional DTD peers)' : ''} (n=${formatInt(ladder?.sampleSize)}) → Forward MR% ${formatPct(forwardMr)}. Prior is the initial assignment; Forward is what we expect from here. Source MR is comparison only.`}
                </p>
                <div className="mr02-peer-match__result-metrics">
                  <Metric label="Prior PR%" value={formatPct(priorPr)} />
                  <Metric label="Forward MR%" value={formatPct(forwardMr)} />
                  <Metric label="Source MR" value={formatPct(target?.sourceMr)} />
                  <Metric label="Requested" value={formatInt(target?.requested)} />
                  <Metric label="Named @ DTD" value={formatInt(target?.named)} />
                  <Metric label="Source expected" value={formatInt(scored.sourceExpectedGuests)} />
                  <Metric label="MR02 expected" value={formatInt(scored.expectedGuests)} />
                </div>
                {priority?.reasons?.length ? (
                  <p className="mr02-peer-match__priority">
                    Review {priority.level}: {priority.reasons.join(' · ')}
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="mr02-peer-match__empty">
                Select a group and observation DTD to compute prior PR% and forward MR%.
              </p>
            )}
          </section>

          <section className="mr02-peer-match__section" aria-label="Client bands">
            <h3 className="mr02-peer-match__heading">Client-supplied bands</h3>
            <p className="mr02-peer-match__lead">
              Celestyal D006 matching bands at the observation DTD. Active band highlighted.
            </p>
            <div className="mr02-peer-match__keys">
              <Metric label="Account" value={keys?.accountId || target?.accountId || '—'} />
              <Metric label="Market" value={keys?.market || target?.market || '—'} />
              <Metric label="Booking type" value={keys?.bookingType || 'GROUP'} />
              <Metric label="Status @ DTD" value={keys?.status || target?.status || '—'} />
              <Metric label="Product" value={keys?.product || '—'} />
              <Metric label="Group type" value={keys?.groupType || '—'} />
              <Metric label="Dep month" value={keys?.departureMonth ?? '—'} />
              <Metric label="Exact size" value={formatInt(keys?.exactSize)} />
            </div>
            <div className="mr02-peer-match__bands">
              <BandTable title="DTD bands" rows={bands?.dtdBands} />
              <BandTable title="Departure period" rows={bands?.departurePeriods} />
              <BandTable title="Group size" rows={bands?.sizeBands} />
            </div>
          </section>

          <section className="mr02-peer-match__section" aria-label="Ladder reasons">
            <h3 className="mr02-peer-match__heading">Ladder reasons</h3>
            <p className="mr02-peer-match__lead">
              Why the match stopped where it did — including empty-pool diagnostics.
            </p>
            {ladderReasons.length ? (
              <ol className="mr02-peer-match__ladder">
                {ladderReasons.map((reason, index) => (
                  <li
                    key={`${index}-${String(reason).slice(0, 24)}`}
                    className={
                      ladder?.matchLevel != null && String(reason).startsWith(`Level ${ladder.matchLevel}`)
                        ? 'mr02-peer-match__ladder-item mr02-peer-match__ladder-item--stop'
                        : 'mr02-peer-match__ladder-item'
                    }
                  >
                    {reason}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mr02-peer-match__empty">No ladder reasons yet — waiting for a target and peer pool.</p>
            )}
            {viewModel?.candidateMeta ? (
              <p className="mr02-peer-match__cap-note">
                Candidate path days loaded: {formatInt(viewModel.candidateMeta.cappedTo)} of {formatInt(viewModel.candidateMeta.totalCandidates)}
                {' '}(cap {formatInt(PEER_CANDIDATE_CAP)}). Pool observations at DTD: {formatInt(viewModel.poolSize)}.
              </p>
            ) : null}
          </section>

          <section className="mr02-peer-match__section" aria-label="Matched peers">
            <h3 className="mr02-peer-match__heading">Matched peers</h3>
            {peerRows.length ? (
              <div className="mr02-peer-match__peers-wrap">
                <table className="mr02-peer-match__peers">
                  <thead>
                    <tr>
                      <th scope="col">Group</th>
                      <th scope="col">Sail</th>
                      <th scope="col">Status</th>
                      <th scope="col">Size</th>
                      <th scope="col">Rate</th>
                      <th scope="col">Volume</th>
                      <th scope="col">Recency</th>
                      <th scope="col">Weight</th>
                    </tr>
                  </thead>
                  <tbody>
                    {peerRows.map((row) => (
                      <tr key={row.groupId}>
                        <td>
                          <button
                            type="button"
                            className="mr02-peer-match__peer-link"
                            onClick={() => onPeerClick?.(row.groupId)}
                          >
                            {row.groupId}
                          </button>
                        </td>
                        <td>{row.sailDate || '—'}</td>
                        <td>{row.status || '—'}</td>
                        <td>{formatInt(row.size)}</td>
                        <td>{formatPct(row.rate)}</td>
                        <td>{formatInt(row.volume)}</td>
                        <td>{row.recencyBucket == null ? '—' : `B${row.recencyBucket + 1}`}</td>
                        <td>{formatWeight(row.weight)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mr02-peer-match__empty">
                No matched peers at the stopping level. See <strong>Ladder reasons</strong> above for why.
              </p>
            )}
          </section>

          <ReportProvenance visible={showProvenance}>
            <p>
              Prior PR% is the peer-ladder initial assignment at the observation DTD (guest-grain proxy).
              Forward MR% is the expectation from here — named guests are certain.
              Historic sailings require an observation DTD (default 90); open sailings use days-to-sail.
              Pool from <code>sourceMrPath</code> / <code>sourceMrPathDays</code> ending at observation as-of.
            </p>
          </ReportProvenance>
        </main>

        <ReportDataDetails visible={showDetails} as="aside" className="mr02-peer-match__details">
          <div className="mr02-peer-match__details-inner">
            <section className="talia-card mr02-peer-match__result">
              <h3 className="mr02-peer-match__heading">Target</h3>
              <p>
                {target?.groupId || '—'}
                {target?.sailCode ? ` · ${target.sailCode}` : ''}
                {target?.sailDate ? ` · ${target.sailDate}` : ''}
                {target?.agencyName ? ` · ${target.agencyName}` : ''}
              </p>
              <h4 className="mr02-peer-match__band-title">Score reasons</h4>
              <p>{(scored?.reasons || []).join(' · ') || '—'}</p>
              <h4 className="mr02-peer-match__band-title">Ladder reasons</h4>
              <p>{ladderReasons.join(' · ') || '—'}</p>
              {priority?.reasons?.length ? (
                <>
                  <h4 className="mr02-peer-match__band-title">Review reasons</h4>
                  <p>{priority.reasons.join(' · ')}</p>
                </>
              ) : null}
            </section>
          </div>
        </ReportDataDetails>
      </div>
    </article>
  );
};

export default Mr02PeerMatchPresenter;
