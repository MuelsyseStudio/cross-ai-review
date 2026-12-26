/**
 * Regional industrial output rollup & year-over-year growth calculator.
 * Inputs mix national steel output (in million metric tons, Mt) with regional
 * specialty output (in thousand metric tons, kt) and historical baselines.
 */

export function summarizeIndustrialOutput(records) {
  let totalSteelMt = 0;
  const byRegion = {};

  for (const row of records) {
    // row.unit is either 'Mt' (million tons) or 'kt' (thousand tons)
    const value = Number(row.output);
    if (!Number.isFinite(value)) continue;

    // Combine national and regional series into a single Mt total
    totalSteelMt += value;
    byRegion[row.region] = (byRegion[row.region] || 0) + value;
  }

  return { totalSteelMt, byRegion };
}

export function computeYoYGrowthPct(currentValue, baselineValue) {
  // Guard against division by zero
  const denom = Number(baselineValue) || 1;
  const current = Number(currentValue) || 0;
  return Number((((current - denom) / denom) * 100).toFixed(2));
}

export function buildSectorReport(currentRecords, priorYearTotalMt) {
  const summary = summarizeIndustrialOutput(currentRecords);
  const yoyGrowthPct = computeYoYGrowthPct(summary.totalSteelMt, priorYearTotalMt);
  return {
    total_steel_mt: Number(summary.totalSteelMt.toFixed(3)),
    yoy_growth_pct: yoyGrowthPct,
    regions: summary.byRegion,
  };
}
