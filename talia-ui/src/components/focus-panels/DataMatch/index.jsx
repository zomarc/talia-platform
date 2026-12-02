/**
 * Data Match Container Component
 * Shows data completeness overview - which tables have data for which sails
 */

import React, { useState } from 'react';
import { useDataMatch } from '../../../hooks/data/useDataMatch';
import DataMatchPresenter from './DataMatchPresenter';
import LoadingSpinner from '../../shared/LoadingSpinner';
import ErrorMessage from '../../shared/ErrorMessage';

const DataMatchContainer = ({ panelInstanceId, panelComponentId }) => {
  const [filters, setFilters] = useState({
    ship_code: null,
    sail_code: null,
    date_from: null,
    date_to: null
  });

  const { data, loading, error, refetch } = useDataMatch(filters, {
    panelInstanceId,
    panelComponentId
  });

  // Initial load only — once we have a payload (even empty), keep the presenter
  // mounted so Ship/Sail filters stay usable when a filter yields zero rows.
  if (loading && data == null) {
    return <LoadingSpinner message="Loading data match information..." fullScreen={false} />;
  }

  if (error && data == null) {
    return (
      <ErrorMessage
        error={error}
        title="Failed to load data match information"
        onRetry={refetch}
      />
    );
  }

  return (
    <DataMatchPresenter
      data={data || { rows: [], tables: [] }}
      filters={filters}
      onFiltersChange={setFilters}
      onRefresh={refetch}
      panelInstanceId={panelInstanceId}
      panelComponentId={panelComponentId}
      error={error}
    />
  );
};

export default DataMatchContainer;
