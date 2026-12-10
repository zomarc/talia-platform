/**
 * Global DTD / lead-time chart direction from Appearance.
 * All reports should use this (or window.__taliaDtdDepartureLeft) so axes match.
 */

import { useTheme } from '../contexts/ThemeContext';
import {
  DTD_DEPARTURE_LEFT_DEFAULT,
  resolveDtdCategoryAxisReverse,
  resolveDtdDepartureLeft,
  resolveDtdLinearAxisReverse,
} from '../lib/dtdHorizon.js';

export function useDtdAxisDirection() {
  const theme = useTheme();
  const departureLeft = resolveDtdDepartureLeft(
    theme?.dtdDepartureLeft ?? DTD_DEPARTURE_LEFT_DEFAULT
  );

  return {
    departureLeft,
    /** Chart.js category x.reverse when labels/data are descending DTD. */
    categoryReverse: resolveDtdCategoryAxisReverse(departureLeft),
    /** Chart.js linear/log x.reverse for numeric DTD axes. */
    linearReverse: resolveDtdLinearAxisReverse(departureLeft),
    setDepartureLeft: theme?.setDtdDepartureLeft,
  };
}

export default useDtdAxisDirection;
