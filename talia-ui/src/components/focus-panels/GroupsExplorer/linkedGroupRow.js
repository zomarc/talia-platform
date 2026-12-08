/**
 * Build a Groups Explorer detail row from a linked group.select payload when
 * the group is not (yet) in the sail-scoped reservation extract.
 */

import { extractGroupIdFromEvent } from '../../../lib/eventBus';

export const buildLinkedGroupExplorerRow = (detail) => {
  const groupId = extractGroupIdFromEvent(detail);
  if (!groupId) return null;
  const rd = detail?.row_data && typeof detail.row_data === 'object' ? detail.row_data : {};
  const requested = Number(rd.requested_pax ?? rd.requested ?? rd.requestedGuests);
  const reserved = Number(rd.reserved_pax ?? rd.reserved ?? rd.namedGuests);
  return {
    group_key: String(rd.group_key || groupId).trim(),
    group_id: groupId,
    sail_code: detail?.sail_code || rd.sail_code || detail?.reference_sail_code || null,
    ship_code: detail?.ship_code || rd.ship_code || null,
    sail_date_from: detail?.sail_date_from || rd.sail_date_from || null,
    agency_id: rd.agency_id ?? null,
    agency_name: rd.agency_name || null,
    requested_pax: Number.isFinite(requested) ? requested : 0,
    reserved_pax: Number.isFinite(reserved) ? reserved : 0,
    requested_cabins: Number.isFinite(requested) ? requested / 2 : 0,
    reserved_cabins: Number.isFinite(reserved) ? reserved / 2 : 0,
    group_value_eur: Number(rd.group_value_eur) || 0,
    value_at_risk: Number(rd.value_at_risk) || 0,
    source_mr: rd.source_mr ?? null,
    talia_mr: rd.talia_mr ?? null,
    potential_pax: null,
    status_mix: rd.status || rd.group_status || null,
    non_performant: false,
    performance_flags: ['linked-selection'],
    mr_reason: rd.link_note
      || 'Linked from another panel. Full GRM metrics appear when this group is in the reservation extract for the sailing.',
    mr_peer_level: null,
    mr_peer_sample: null,
    mr_review_priority: null,
    linked_external: true,
  };
};

export default buildLinkedGroupExplorerRow;
