export const JOCKEY_DISTANCE_PRIOR: number;
export const JOCKEY_DISTANCE_MIN_STARTS: number;
export const JOCKEY_DISTANCE_MENTION_POINTS: number;

export function normalizeJockeyName(name: string | null | undefined): string;

export function distanceBand(meters: number | null | undefined): "短" | "マ" | "中" | "長" | null;

export function resolveJockeyKey(
  displayName: string | null | undefined,
  keys: Iterable<string>,
): string | null;

export type JockeyDistanceTable = {
  minStarts?: number;
  priorStarts?: number;
  mentionPoints?: number;
  jockeys: Record<
    string,
    {
      residual: number | null;
      bands?: Record<string, { starts: number; residual: number | null }>;
    }
  >;
};

export function jockeyDistancePhrase(
  jockey: string | null | undefined,
  distance: string | number | null | undefined,
  table: JockeyDistanceTable,
): string | null;
