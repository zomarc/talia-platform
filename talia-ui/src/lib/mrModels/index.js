/**
 * Multi-model MR framework — public exports.
 */

export {
  listMrModels,
  getMrModel,
  scoreWithModel,
  DEFAULT_MR_MODEL_ID,
  COMPARE_MR_MODEL_IDS,
  PEER_PRIOR_MODEL_IDS,
  modelNeedsPeerPrior,
  MR_MODEL_CHOICES,
  MR_MODEL_CHOICE_LABELS,
  MR00_ID,
  MR01_ID,
  MR02_ID,
  MR03_ID,
  MR04_ID,
  SR00_ID,
  SR01_ID,
  MR01_DEFAULT_PARAMS,
  MR01_PRESETS,
  mergeMr01Params,
  MR02_DEFAULT_PARAMS,
  MR02_PRESETS,
  mergeMr02Params,
  MR03_DEFAULT_PARAMS,
  MR03_PRESETS,
  mergeMr03Params,
  MR04_DEFAULT_PARAMS,
  MR04_PRESETS,
  mergeMr04Params,
} from './registry.js';

export {
  DEFAULT_ACCURACY_TOLERANCE,
  FAR_DTD_CHECKPOINTS,
  NEAR_DTD_CHECKPOINTS,
  ACCURACY_DTD_CHECKPOINTS,
  ACCURACY_LENS,
  absGapAtDtd,
  signedBiasAtDtd,
  pathError,
  farPathError,
  nearPathError,
  earliestAccurateDtd,
  gapAtExactDtd,
  signedBiasAtExactDtd,
  farCheckpointCoverage,
  summarizeModelAccuracy,
  buildAccuracyLeaderboard,
  deriveAccuracySegmentAttrs,
  buildGroupModelAccuracyRows,
  aggregateAccuracyBySegment,
  buildPortfolioLeaderboard,
} from './accuracy.js';

export {
  DTD_BANDS,
  SIZE_BANDS,
  dtdBand,
  sizeBand,
  departurePeriodBand,
  deriveMatchKeys,
  resolvePeerPrior,
  weightedPeerRate,
  peerMatchesLevel,
  productsCompatible,
  statusCompatible,
  OPEN_STATUS_FAMILY,
  LEVEL_DEFS,
} from './mr02PeerLadder.js';

export {
  observationFromHistoricHold,
  buildPeerPool,
  filterPeerPoolByHistory,
  peerPriorForHold,
  attachPeerPriorsToDays,
} from './mr02PeerPool.js';

export {
  assessReviewPriority,
  rankReviewQueue,
  PRIORITY_LEVELS,
  PRIORITY_DEFAULT_THRESHOLDS,
} from './mr02Prioritisation.js';

export {
  assessStepCDeviation,
  buildStepCFlags,
  STEP_C_DEFAULTS,
} from './mr02StepC.js';

export {
  CABIN_PHASE_REQUIRED_FIELDS,
  cabinPhaseReadiness,
  recommendedUnnamedPr,
  seawareExpectedCabins,
} from './mr02CabinPhase.js';

export {
  scoreHoldWithPeers,
  buildModelPathPoints,
  compareModelsOnHolds,
  compareModelsOnGroups,
  sweepMr02MinSample,
  sweepMr02Recency,
} from './mr02Backtest.js';

export {
  OBSERVATION_DTD_OPTIONS,
  DEFAULT_OBSERVATION_DTD,
  DEFAULT_OUTLIER_IQR_FACTOR,
  ACCURACY_OVER_TIME_MODEL_IDS,
  holdAtObservationDtd,
  buildAccuracyOverTimePoints,
  filterAccuracyOverTimePoints,
  markOutliersIqr,
  cumulativeMeanSeries,
  buildAccuracyOverTimeChartModel,
  summarizeAccuracyOverTime,
  listSr00Outliers,
  POINT_RADIUS_MIN,
  POINT_RADIUS_MAX,
  POINT_RADIUS_REF_REQUESTED,
  pointRadiusForRequested,
  formatSizeBandLabel,
  DEFAULT_OUTLIER_OBSERVATION_DTD,
  flagOutlierGroups,
  flagOutlierGroupIds,
} from './accuracyOverTime.js';

export {
  LEAD_TIME_MODEL_IDS,
  LEAD_TIME_CHART_VIEWS,
  DEFAULT_LEAD_TIME_CHART_VIEW,
  LEAD_TIME_Y_METRICS,
  DEFAULT_LEAD_TIME_BUBBLE_Y,
  LEAD_TIME_STACK_Y,
  LEAD_TIME_STACK_MODE,
  DEFAULT_LEAD_TIME_Y_METRIC,
  DEFAULT_LEAD_TIME_STACK_Y,
  DEFAULT_LEAD_TIME_STACK_MODE,
  DEFAULT_LEAD_TIME_MIN_N,
  LEAD_TIME_X_SCALES,
  DEFAULT_LEAD_TIME_X_SCALE,
  OUTCOME_CLOSENESS_BANDS,
  CHANGE_FREQ_BANDS,
  NAMED_RECENCY_BANDS,
  resolveOutcomeCloseness,
  resolveChangeFreqBand,
  resolveNamedRecencyBand,
  leadTimeAxisX,
  buildLeadTimeAccuracyPoints,
  filterLeadTimeAccuracyPoints,
  aggregateLeadTimeBubbles,
  aggregateLeadTimeWinStacks,
  winnerByDtd,
  buildLeadTimeAccuracyChartModel,
  buildLeadTimeWinStackChartModel,
  summarizeLeadTimeAccuracy,
} from './leadTimeAccuracy.js';

export {
  excludeOutlierRows,
  filterPointsExcludingOutlierGroups,
  cleanPeerContextForOutliers,
} from './mrOutliers.js';

// Chart/print colors live in ./display.js — import that module from UI only.
// Do not re-export it here: GraphQL mounts talia-ui and loads this barrel via
// mrPathRescore / sourceMrPath; display pulls chart.js which is not in the
// server image.