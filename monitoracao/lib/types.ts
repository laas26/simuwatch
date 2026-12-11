export type MonitorStatus = 'up' | 'degraded' | 'down' | 'unknown';
export type CheckStatus = 'pass' | 'fail' | 'unknown';
export type Coverage =
  | 'Catálogo'
  | 'Iframe'
  | 'Renderização'
  | 'Interação visual'
  | 'Regra do jogo'
  | 'Não declarada';
export type Criticality = 'alta' | 'media' | 'baixa';
export type TargetKind = 'live' | 'mock';
export type Trigger = 'schedule' | 'workflow_dispatch' | 'local';
export type SourceKind = 'automatic' | 'imported' | 'demo';
export type CanvasSource = 'page' | 'iframe' | 'none';

export type MonitorAction =
  | { type: 'key'; value: string }
  | { type: 'click'; x?: number; y?: number };

export interface MonitorInteraction {
  executed: boolean;
  responded: boolean | null;
  actionsCount?: number;
}

export interface MonitorEvidence {
  screenshotPath?: string;
}

export interface MonitorTarget {
  kind: TargetKind;
  baseUrl: string;
}

export interface RunMetadata {
  id: string;
  attempt: number;
  trigger: Trigger;
  repository: string;
  commit: string;
  branch: string;
  workflow: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  url?: string;
}

export interface SummaryChecks {
  pass: number;
  fail: number;
  unknown: number;
}

export interface MonitorSummary {
  total: number;
  tested: number;
  up: number;
  degraded: number;
  down: number;
  unknown: number;
  checks: SummaryChecks;
}

export interface IframeInfo {
  present: boolean;
  visible: boolean;
  src?: string | null;
  title?: string | null;
}

export interface CanvasInfo {
  present: boolean;
  visible: boolean;
  inspectable: boolean;
  plausible: boolean;
  source: CanvasSource;
  width: number | null;
  height: number | null;
  x?: number | null;
  y?: number | null;
}

export interface MonitorCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
  durationMs: number;
}

export interface MonitorResultEntry {
  id: string;
  name: string;
  route: string;
  url?: string;
  status: MonitorStatus;
  tested: boolean;
  coverage: Coverage;
  criticality?: Criticality;
  httpStatus: number | null;
  durationMs: number;
  startedAt: string;
  finishedAt: string;
  error?: string | null;
  iframe: IframeInfo;
  canvas: CanvasInfo;
  checks: MonitorCheck[];
  evidence?: MonitorEvidence;
  interaction?: MonitorInteraction;
}

export interface MonitorResult {
  schemaVersion: '1.0.0';
  generatedAt: string;
  source: SourceKind;
  target: MonitorTarget;
  run: RunMetadata;
  overallStatus: MonitorStatus;
  summary: MonitorSummary;
  monitors: MonitorResultEntry[];
}

export interface RunEntry {
  runId: string;
  attempt: number;
  generatedAt: string;
  startedAt: string;
  finishedAt: string;
  overallStatus: MonitorStatus;
  source: SourceKind;
  target: MonitorTarget;
  summary: MonitorSummary;
  path: string;
  commit: string;
  branch: string;
}

export interface MonitorIndex {
  schemaVersion: '1.0.0';
  generatedAt: string;
  latest: RunEntry | null;
  runs: RunEntry[];
  retention: {
    days: number;
    maxRuns: number;
  };
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

export interface AllowlistRoute {
  id: string;
  name: string;
  path: string;
  host?: string;
  readyDelayMs?: number;
  startButtonSelector?: string;
  startButtonText?: string;
  actions?: MonitorAction[];
  requireIframe?: boolean;
  requireCanvas?: boolean;
  criticality?: Criticality;
}

export interface Allowlist {
  schemaVersion: number;
  hosts: string[];
  routes: AllowlistRoute[];
  notes?: string;
}

export interface MonitorStatusInput {
  tested?: boolean;
  navigationError?: string | null;
  httpStatus?: number | null;
  iframe?: Pick<IframeInfo, 'present' | 'visible'> | null;
  requireIframe?: boolean;
  canvas?: Pick<CanvasInfo, 'inspectable' | 'present' | 'visible' | 'plausible'> | null;
  requireCanvas?: boolean;
  interaction?: MonitorInteraction | null;
  consoleErrors?: string[];
  evidenceCaptured?: boolean;
}
