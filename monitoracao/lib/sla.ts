import type { MonitorResult } from './types.js';

export interface WeeklyAvailability {
  route: string;
  week: string;
  availability: number;
}

export interface WeeklyResponseTime {
  route: string;
  week: string;
  averageDurationMs: number;
}

interface RouteWeekBucket {
  route: string;
  week: string;
  up: number;
  total: number;
  durationTotal: number;
  durationCount: number;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function isoWeekKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Data invalida para calculo de SLA: ${iso}`);
  }
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNumber = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNumber);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function compareText(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function collectBuckets(results: MonitorResult[]): RouteWeekBucket[] {
  const buckets = new Map<string, RouteWeekBucket>();

  for (const result of results) {
    const week = isoWeekKey(result.generatedAt);
    for (const monitor of result.monitors) {
      // Execucoes sem dados permanecem unknown e nao contam como sucesso nem no denominador (RF-8).
      if (monitor.status === 'unknown') continue;

      const key = `${monitor.route}\u0000${week}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          route: monitor.route,
          week,
          up: 0,
          total: 0,
          durationTotal: 0,
          durationCount: 0,
        };
        buckets.set(key, bucket);
      }
      bucket.total += 1;
      if (monitor.status === 'up') bucket.up += 1;
      bucket.durationTotal += monitor.durationMs;
      bucket.durationCount += 1;
    }
  }

  return [...buckets.values()].sort((a, b) => {
    const byRoute = compareText(a.route, b.route);
    if (byRoute !== 0) return byRoute;
    return compareText(a.week, b.week);
  });
}

export function computeWeeklyAvailability(results: MonitorResult[]): WeeklyAvailability[] {
  return collectBuckets(results).map((bucket) => ({
    route: bucket.route,
    week: bucket.week,
    availability: round2((bucket.up / bucket.total) * 100),
  }));
}

export function computeWeeklyResponseTime(results: MonitorResult[]): WeeklyResponseTime[] {
  return collectBuckets(results).map((bucket) => ({
    route: bucket.route,
    week: bucket.week,
    averageDurationMs: round2(bucket.durationTotal / bucket.durationCount),
  }));
}

export function computeResponseTimeSeries(results: MonitorResult[]): Record<string, number[]> {
  const series: Record<string, number[]> = {};
  for (const point of computeWeeklyResponseTime(results)) {
    if (!series[point.route]) series[point.route] = [];
    series[point.route].push(point.averageDurationMs);
  }
  return series;
}
