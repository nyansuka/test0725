/** 出馬表に出すスコアランク。軸スコアの上位だけを順位にし、穴は交差の注釈に留める。 */

export const SCORE_RANK_TOP_N = 5;

export type ScoreRankPlace = 1 | 2 | 3 | 4 | 5;

export type EntryScoreRank = {
  /** winPotential のレース内順位（同点は単勝オッズ昇順、次に馬番） */
  axisRank: ScoreRankPlace;
  /**
   * placePotential のレース内順位。
   * 軸上位に入り、かつ穴スコアも上位の馬だけ付ける。
   */
  holeRank: ScoreRankPlace | null;
};

type RankableHorse = {
  number: number;
  oddsWin: number;
  winPotential?: number;
  placePotential?: number;
};

function byScore(
  scoreOf: (horse: RankableHorse) => number,
): (a: RankableHorse, b: RankableHorse) => number {
  return (a, b) => {
    const delta = scoreOf(b) - scoreOf(a);
    if (delta !== 0) return delta;
    if (a.oddsWin !== b.oddsWin) return a.oddsWin - b.oddsWin;
    return a.number - b.number;
  };
}

function asRank(index: number): ScoreRankPlace | null {
  if (index < 0 || index >= SCORE_RANK_TOP_N) return null;
  return (index + 1) as ScoreRankPlace;
}

/** 軸スコア上位の馬番 → 順位。穴順位は軸上位かつ穴上位のときだけ。 */
export function entryScoreRanks(horses: RankableHorse[]): Map<number, EntryScoreRank> {
  const byAxis = [...horses].sort(byScore((horse) => horse.winPotential ?? 0));
  const byHole = [...horses].sort(byScore((horse) => horse.placePotential ?? 0));
  const holeRankByNumber = new Map<number, ScoreRankPlace>();
  byHole.forEach((horse, index) => {
    const rank = asRank(index);
    if (rank != null) holeRankByNumber.set(horse.number, rank);
  });

  const ranks = new Map<number, EntryScoreRank>();
  byAxis.forEach((horse, index) => {
    const axisRank = asRank(index);
    if (axisRank == null) return;
    ranks.set(horse.number, {
      axisRank,
      holeRank: holeRankByNumber.get(horse.number) ?? null,
    });
  });
  return ranks;
}
