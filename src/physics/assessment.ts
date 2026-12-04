// 综合安全评估:网格 / 行人区 / 松散物 / 进近对比 / 安全距离
import type {
  AssessmentResult,
  ApproachComparisonRow,
  DebrisAssessment,
  Helipad,
  HelicopterType,
  SimulationConfig,
  WindThresholds,
} from '../types';
import {
  assessZones,
  buildWindGrid,
  classifyHazard,
  defaultHoverHeights,
  hoverHeightCurve,
  makeFieldInput,
  minBuildingClearance,
  sampleApproach,
  simulateDebris,
  thresholdRadius,
} from './downwash';

export interface FullAssessment {
  result: AssessmentResult;
  gridN: number;
  gridHalf: number;
}

export function runAssessment(
  cfg: SimulationConfig,
  heli: HelicopterType,
  pad: Helipad,
  thresholds: WindThresholds,
): FullAssessment {
  const input = makeFieldInput(cfg, heli);
  const R = input.R;
  const gridHalf = Math.max(R * 4, pad.radius * 2.2);
  const gridN = 64;
  const grid = buildWindGrid(input, gridHalf, gridN, thresholds.headHeight, cfg.gustFactor);

  // 悬停高度曲线
  const curve = hoverHeightCurve(input, thresholds.headHeight, cfg.gustFactor, defaultHoverHeights(R));

  // 各风速阈值的安全距离
  const safeDistances = [thresholds.safe, thresholds.caution, 20].map((threshold) => ({
    threshold,
    radius: +thresholdRadius(grid, threshold).toFixed(1),
  }));

  // 行人区
  const zones = assessZones(pad, input, thresholds, cfg.gustFactor);

  // 松散物
  const debris: DebrisAssessment[] = pad.looseObjects.map((o) => {
    const trace = simulateDebris(o, input, { gust: cfg.gustFactor });
    return {
      objectId: o.id,
      objectName: o.name,
      liftWind: o.liftThreshold,
      lifted: trace.lifted,
      maxHeight: trace.maxHeight,
      maxDistance: trace.maxDistance,
    };
  });

  // 进近方向对比:当前方向 + 7 个罗盘方位
  const azimuths = [0, 45, 90, 135, 180, 225, 270, 315];
  const approachRows: ApproachComparisonRow[] = azimuths.map((az) => {
    const samples = sampleApproach(
      az,
      cfg.approach.glideSlopeDeg,
      cfg.approach.startDistance,
      cfg.approach.startHeight,
      input,
      thresholds.headHeight,
      cfg.gustFactor,
    );
    let maxHeadWind = 0;
    let maxWindDistance = 0;
    for (const s of samples) {
      if (s.headWind > maxHeadWind) {
        maxHeadWind = s.headWind;
        maxWindDistance = s.distance;
      }
    }
    const zonesExceeded = zones.filter((z) => z.level !== 'safe').length;
    const clearance = minBuildingClearance(
      az,
      cfg.approach.glideSlopeDeg,
      cfg.approach.startDistance,
      cfg.approach.startHeight,
      cfg.hoverHeight,
      pad.buildings,
      pad,
    );
    return {
      azimuthDeg: az,
      maxHeadWind: +maxHeadWind.toFixed(2),
      maxWindDistance: +maxWindDistance.toFixed(1),
      level: classifyHazard(maxHeadWind, thresholds),
      zonesExceeded,
      minBuildingClearance: Number.isFinite(clearance) ? clearance : -1,
    };
  });

  const dangerRadius = safeDistances.find((d) => d.threshold === thresholds.caution)?.radius ?? 0;
  const recommendedControlDistance = +Math.max(dangerRadius, pad.radius * 1.5).toFixed(1);

  const maxIdx = grid.maxJ * grid.n + grid.maxI;
  const maxX = -gridHalf + grid.maxI * grid.cell;
  const maxY = gridHalf - grid.maxJ * grid.cell;
  void maxIdx;

  const result: AssessmentResult = {
    id: `asm_${Date.now().toString(36)}`,
    createdAt: Date.now(),
    helicopterName: heli.name,
    helipadName: pad.name,
    config: structuredClone(cfg),
    maxGroundWind: +grid.max.toFixed(2),
    maxWindRadius: +Math.hypot(maxX, maxY).toFixed(1),
    hoverCurve: curve,
    safeDistances,
    zones,
    debris,
    approachRows,
    recommendedControlDistance,
  };

  return { result, gridN, gridHalf };
}
