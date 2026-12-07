// Shared domain types for the helideck downwash assessment system.

export type PadKind = 'rooftop' | 'ground';

export interface HelicopterSpec {
  id: string;
  name: string;
  manufacturer: string;
  /** Main rotor diameter, metres */
  rotorDiameter: number;
  /** Maximum take-off mass, kg */
  mtom: number;
  /** Main rotor blade count */
  blades: number;
  /** Optional fleet note, e.g. "训练/医疗构型" */
  note?: string;
  /** UI accent colour */
  color: string;
}

/** 2D plan coordinate in metres, x east, y north. */
export interface Vec2 {
  x: number;
  y: number;
}

export interface BuildingSpec {
  id: string;
  name: string;
  /** centre position on site plan, metres */
  center: Vec2;
  /** plan dimensions, metres */
  width: number;
  depth: number;
  /** height above site ground, metres */
  height: number;
  /** whether it is the building that carries a rooftop pad */
  carrier?: boolean;
}

export interface PedestrianZone {
  id: string;
  name: string;
  center: Vec2;
  radius: number;
  /** expected people density used in exposure notes */
  occupancy: number;
  /** people per hour, used only for report narrative */
  flowPerHour?: number;
}

/** Loose object on or around the deck (AC condenser cover, bin, cone, tarp). */
export interface LooseObjectSpec {
  id: string;
  name: string;
  kind: 'cover' | 'bin' | 'cone' | 'tarp' | 'cart';
  position: Vec2;
  /** mass kg */
  mass: number;
  /** reference frontal area m² */
  area: number;
  /** drag coefficient */
  dragCoefficient: number;
  /** static friction coefficient vs deck */
  friction: number;
  /** whether it is tethered (then it will flap but not fly off) */
  tethered: boolean;
}

export interface PadSpec {
  id: string;
  name: string;
  kind: PadKind;
  /** site plan centre of the FATO */
  center: Vec2;
  /** FATO diameter (circle) or square side, metres */
  size: number;
  /** TLOF shape */
  shape: 'circle' | 'square';
  /** deck surface height above site ground, metres (rooftop only) */
  elevation: number;
  /** rooftop pad's host building id */
  buildingId?: string;
  /** prevailing approach heading the operator has nominated, degrees true */
  nominatedApproachDeg: number;
  note?: string;
}

export interface SiteSpec {
  id: string;
  name: string;
  /** 0 = east, 90 = north, in compass degrees the plan y axis is north */
  location: string;
  buildings: BuildingSpec[];
  pedestrianZones: PedestrianZone[];
  looseObjects: LooseObjectSpec[];
  /** ambient wind speed at site, m/s (10 m reference) */
  ambientWindSpeed: number;
  /** wind FROM direction, compass degrees (0=N) */
  ambientWindFromDeg: number;
  /** ambient turbulence intensity 0..0.3 */
  turbulence: number;
  note?: string;
}

export interface ApproachSpec {
  /** final approach track from direction, compass degrees */
  fromDeg: number;
  /** descent angle of the final leg, degrees */
  descentAngle: number;
  /** ground speed at the FATO threshold, m/s */
  thresholdSpeed: number;
  /** lateral offset from FATO centre at threshold, m */
  offset: number;
}

export type ThresholdKey = 'comfort' | 'caution' | 'hazard';

export interface ThresholdSpec {
  key: ThresholdKey;
  label: string;
  /** m/s */
  speed: number;
  color: string;
}

/** One row of the hover-height sweep. */
export interface HeightSweepPoint {
  /** rotor hub height above deck, m */
  height: number;
  /** height over rotor radius */
  hOverR: number;
  /** peak radial ground speed at deck level, m/s */
  peakGroundSpeed: number;
  /** peak speed including ambient wind vector addition, m/s */
  peakWithWind: number;
  /** downwash speed through the disc, m/s */
  discInflow: number;
  /** max debris launch speed estimate, m/s */
  groundJetSpeed: number;
}

export interface HazardZone {
  key: ThresholdKey;
  radius: number;
  /** samples of the boundary polygon, metres relative to FATO centre */
  polygon: Vec2[];
}

export interface PedestrianAssessment {
  zoneId: string;
  name: string;
  speed: number;
  /** ratio to the selected governing limit */
  utilisation: number;
  exceedsComfort: boolean;
  exceedsCaution: boolean;
  exceedsHazard: boolean;
  /** shelter factor from buildings 0..1 (1 = fully exposed) */
  exposure: number;
}

export interface DebrisTrajectory {
  objectId: string;
  name: string;
  kind: LooseObjectSpec['kind'];
  launched: boolean;
  launchSpeed: number;
  /** peak ground speed the object is exposed to, m/s */
  exposureSpeed: number;
  /** max height reached, m */
  maxHeight: number;
  /** total flight distance, m */
  flightDistance: number;
  /** polyline samples x,y,z in metres relative to FATO centre */
  points: Array<{ x: number; y: number; z: number }>;
  /** impact note, e.g. off-deck, structure, ground */
  outcome: string;
}

export interface SimulationConfig {
  helicopterId: string;
  padId: string;
  siteId: string;
  hoverHeight: number;
  approach: ApproachSpec;
  ambientWindSpeed: number;
  ambientWindFromDeg: number;
  turbulence: number;
  particleCount: number;
  /** time step exponent for rendering */
  timeScale: number;
}

export interface SimulationResultSummary {
  rotorRadius: number;
  discLoading: number;
  downwash2Vi: number;
  peakGroundSpeed: number;
  /** includes ambient wind added vectorially */
  peakWithWind: number;
  peakGroundSpeedKts: number;
  zones: HazardZone[];
  pedestrians: PedestrianAssessment[];
  debris: DebrisTrajectory[];
  heightSweep: HeightSweepPoint[];
  warnings: string[];
  scenario: {
    helicopterName: string;
    padName: string;
    siteName: string;
    hoverHeight: number;
    approachDeg: number;
    ambientWindSpeed: number;
    ambientWindFromDeg: number;
  };
  timestamp: number;
}

export interface ReportRecord {
  id: string;
  siteName: string;
  padName: string;
  helicopterName: string;
  createdAt: number;
  summary: SimulationResultSummary;
  conclusion: string;
  generatedBy: string;
}

export interface AppDatabase {
  helicopters: HelicopterSpec;
  pads: PadSpec;
  sites: SiteSpec;
  reports: ReportRecord;
  settings: { key: string; value: unknown };
}
