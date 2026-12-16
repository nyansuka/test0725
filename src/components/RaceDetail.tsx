"use client";

import { useEffect, useMemo, useState, Fragment, type ReactNode } from "react";
import {
  classifyOddsEntry,
  enrichHorseScores,
  assignDayExpectationRanks,
  selectLongshots,
  type OddsBoardStatus,
} from "@/domain/longshots";
import { BET_TYPE_LABELS } from "@/domain/betTypes";
import type { Horse, Race } from "@/domain/types";
import { useSettings } from "@/components/SettingsProvider";
import { useRaceCatalog } from "@/components/RaceCatalogProvider";
import { useRaceDay } from "@/components/RaceDayProvider";
import { LongshotTable } from "@/components/LongshotTable";
import { LongshotMark, AxisMark, ScoreRankMark, SuperWatchMark, MidPromotedMark, DangerousFavMark, longshotHorseNumbers } from "@/components/LongshotMark";
import Link from "next/link";
import { RaceResultPanel } from "@/components/RaceResultPanel";
import {
  TipsterMark,
  TipsterRefPanel,
  type TipsterRefPayload,
} from "@/components/TipsterRefPanel";
import { SupplementNotesPanel } from "@/components/SupplementNotesPanel";
import { CourseNotesPanel } from "@/components/CourseNotesPanel";
import { NakayamaRaceSim } from "@race-sim";
import { isFlatSimRace } from "@/domain/sim/flatSimCatalog";
import { supplementCandidatesFromPicks } from "@/domain/supplementNotes";
import {
  formatPopularity,
  formatWinOdds,
  oddsFromPayoutYen,
} from "@/domain/odds";
import {
  displayHorsePlaceOddsLabel,
  displayHorseWinOdds,
  displayPopularityMap,
  findPayoutYen,
  formatTicketOutcome,
  horseFinishRank,
} from "@/domain/results";
import { axisIndexByNumber, selectAxisHorses } from "@/domain/axis";
import { entryScoreRanks, type EntryScoreRank } from "@/domain/scoreRank";
import {
  dangerousFavReasonLabels,
  findDangerousFirstFavorite,
} from "@/domain/findDangerousFavorite";
import { filterRacesByDate } from "@/data/races";
import type { TipsterHorseRef } from "@/domain/tipsterRef";
import {
  DEFAULT_ENTRY_SORT,
  entrySortPrefEquals,
  loadEntrySortPref,
  saveEntrySortPref,
  type EntrySortDir,
  type EntrySortKey,
  type EntrySortPref,
} from "@/domain/entryTableSort";

const factorLabels = [
  ["courseFit", "コース"],
  ["paceFit", "展開"],
  ["conditionFit", "馬場"],
  ["formSignal", "近況"],
  ["valueGap", "乖離"],
  ["gateJockey", "枠騎"],
] as const;

const statusLabel: Record<OddsBoardStatus, string> = {
  candidate: "候補",
  pass: "見送り",
  below_threshold: "閾値未満",
  above_max: "上限超過",
  disabled_bet: "券種OFF",
  no_related: "関係馬なし",
};

function ticketTone(outcome: "hit" | "miss" | "pending"): string {
  if (outcome === "hit") return "font-medium text-signal";
  if (outcome === "miss") return "text-ink/40";
  return "text-ink/55";
}

const statusClass: Record<OddsBoardStatus, string> = {
  candidate: "text-signal font-medium",
  pass: "text-ink/55",
  below_threshold: "text-ink/35",
  above_max: "text-ink/35",
  disabled_bet: "text-ink/30",
  no_related: "text-ink/40",
};

const SORT_LABELS: Record<EntrySortKey, string> = {
  number: "馬番",
  finish: "着",
  name: "馬名",
  jockey: "騎手",
  popularity: "人気",
  oddsWin: "単勝",
  placeOdds: "複勝",
  tipScore: "参考",
  placePotential: "穴",
  winPotential: "軸",
};

function placeOddsValue(horse: Horse, race: Race): number {
  const yen = findPayoutYen(race.result, "place", String(horse.number));
  if (yen != null && yen > 0) return oddsFromPayoutYen(yen);
  if (horse.oddsPlace) return horse.oddsPlace.min;
  const entry = race.oddsBoard.find(
    (e) => e.betType === "place" && e.selection === String(horse.number),
  );
  if (entry) return entry.odds;
  return horse.oddsWin * 0.28;
}

function sortValue(
  horse: Horse,
  key: EntrySortKey,
  race: Race,
  popularity: Map<number, number>,
  tipsterByNum: Map<number, TipsterHorseRef>,
): number | string {
  switch (key) {
    case "number":
      return horse.number;
    case "finish":
      return horseFinishRank(horse.number, race.result) ?? 99;
    case "name":
      return horse.name;
    case "jockey":
      return horse.jockey;
    case "popularity":
      return popularity.get(horse.number) ?? 99;
    case "oddsWin":
      return displayHorseWinOdds(horse, race);
    case "placeOdds":
      return placeOddsValue(horse, race);
    case "tipScore":
      return tipsterByNum.get(horse.number)?.score ?? -1;
    case "placePotential":
      return horse.placePotential ?? 0;
    case "winPotential":
      return horse.winPotential ?? 0;
  }
}

function compareHorses(
  a: Horse,
  b: Horse,
  sort: EntrySortPref,
  race: Race,
  popularity: Map<number, number>,
  tipsterByNum: Map<number, TipsterHorseRef>,
): number {
  const av = sortValue(a, sort.key, race, popularity, tipsterByNum);
  const bv = sortValue(b, sort.key, race, popularity, tipsterByNum);
  let cmp = 0;
  if (typeof av === "string" && typeof bv === "string") {
    cmp = av.localeCompare(bv, "ja");
  } else {
    cmp = Number(av) - Number(bv);
  }
  if (cmp === 0) cmp = a.number - b.number;
  return sort.dir === "asc" ? cmp : -cmp;
}

function HoleRankNote({ rank }: { rank: EntryScoreRank["holeRank"] }) {
  if (rank == null) return null;
  const title = `穴スコア${rank}位（軸上位のうち）`;
  return (
    <span className="mr-1 text-[10px] font-semibold text-ink/50" title={title}>
      {rank}位
    </span>
  );
}

function finishTone(rank: number | null): string {
  if (rank === 1) return "font-semibold text-signal";
  if (rank != null && rank <= 3) return "font-semibold text-turf";
  if (rank != null) return "text-ink/55";
  return "text-ink/30";
}

function SortableTh({
  label,
  sortKey,
  sort,
  onSort,
  className = "",
}: {
  label: string;
  sortKey: EntrySortKey;
  sort: EntrySortPref;
  onSort: (key: EntrySortKey, dir: EntrySortDir) => void;
  className?: string;
}) {
  const active = sort.key === sortKey;
  return (
    <th className={`px-1.5 py-1.5 font-medium ${className}`}>
      <div className="inline-flex items-center gap-0.5">
        <span className={active ? "text-ink" : ""}>{label}</span>
        <span className="inline-flex flex-col leading-none" role="group" aria-label={`${label}の並び替え`}>
          <button
            type="button"
            onClick={() => onSort(sortKey, "asc")}
            className={`px-0.5 text-[9px] leading-none transition ${
              active && sort.dir === "asc" ? "text-turf" : "text-ink/25 hover:text-ink/55"
            }`}
            aria-label={`${label} 昇順`}
            aria-pressed={active && sort.dir === "asc"}
            title="昇順"
          >
            ▲
          </button>
          <button
            type="button"
            onClick={() => onSort(sortKey, "desc")}
            className={`-mt-0.5 px-0.5 text-[9px] leading-none transition ${
              active && sort.dir === "desc" ? "text-turf" : "text-ink/25 hover:text-ink/55"
            }`}
            aria-label={`${label} 降順`}
            aria-pressed={active && sort.dir === "desc"}
            title="降順"
          >
            ▼
          </button>
        </span>
      </div>
    </th>
  );
}

type Props = {
  race: Race;
  /** サーバーで読んだプロ予想。無いレースは null */
  initialTipster?: TipsterRefPayload | null;
};

export function RaceDetail({ race, initialTipster = null }: Props) {
  const { settings } = useSettings();
  const { races: catalogRaces } = useRaceCatalog();
  const { selectedDate } = useRaceDay();
  const horses = useMemo(() => enrichHorseScores(race), [race]);
  const dayRaces = useMemo(() => {
    const date = race.raceDate || selectedDate;
    const fromCatalog = filterRacesByDate(catalogRaces, date);
    if (fromCatalog.some((r) => r.id === race.id)) return fromCatalog;
    return [race];
  }, [catalogRaces, race, selectedDate]);
  const dayPicks = useMemo(
    () => selectLongshots(dayRaces, settings),
    [dayRaces, settings],
  );
  const picks = useMemo(
    () => dayPicks.filter((p) => p.raceId === race.id),
    [dayPicks, race.id],
  );
  const supplementCandidates = useMemo(
    () => supplementCandidatesFromPicks(picks, horses),
    [picks, horses],
  );
  const rank = useMemo(() => {
    const map = assignDayExpectationRanks(
      dayRaces.map((r) => ({
        raceId: r.id,
        picks: dayPicks.filter((p) => p.raceId === r.id),
      })),
    );
    return map.get(race.id) ?? "D";
  }, [dayRaces, dayPicks, race.id]);
  const boardRows = useMemo(() => {
    // スコア算出済みのみ（候補・見送り）。閾値未満などは除外
    return race.oddsBoard
      .map((entry) => classifyOddsEntry(race, entry, settings))
      .filter((row) => row.relatedPlacePotential > 0)
      .sort((a, b) => b.relatedPlacePotential - a.relatedPlacePotential);
  }, [race, settings]);
  const scoredCandidateCount = boardRows.filter((r) => r.status === "candidate").length;
  const scoredPassCount = boardRows.filter((r) => r.status === "pass").length;
  const markedHorses = useMemo(() => longshotHorseNumbers(picks, race.id), [picks, race.id]);
  const axisPicks = useMemo(() => selectAxisHorses(race, picks), [race, picks]);
  const watchHorses = useMemo(() => {
    const superNums = new Set(axisPicks.filter((axis) => axis.isSuperWatch).map((axis) => axis.horseNumber));
    return [...markedHorses]
      .sort((a, b) => a - b)
      .flatMap((number) => {
        const horse = horses.find((row) => row.number === number);
        return horse ? [{ number, name: horse.name, superWatch: superNums.has(number) }] : [];
      });
  }, [markedHorses, horses, axisPicks]);
  const axisByNum = useMemo(() => axisIndexByNumber(axisPicks), [axisPicks]);
  const scoreRankByNum = useMemo(() => entryScoreRanks(horses), [horses]);
  const scoreRankList = useMemo(
    () =>
      [...scoreRankByNum.entries()]
        .map(([number, rank]) => ({
          number,
          ...rank,
          name: horses.find((horse) => horse.number === number)?.name ?? "",
        }))
        .sort((a, b) => a.axisRank - b.axisRank),
    [scoreRankByNum, horses],
  );
  const dangerousFav = useMemo(() => findDangerousFirstFavorite(race), [race]);
  const dangerousFavReasons = useMemo(
    () => (dangerousFav?.flagged ? dangerousFavReasonLabels(dangerousFav.reasons) : []),
    [dangerousFav],
  );
  const popularity = useMemo(() => displayPopularityMap(race), [race]);
  const [openId, setOpenId] = useState<number | null>(null);
  const [tipster, setTipster] = useState<TipsterRefPayload | null>(initialTipster);
  const [sort, setSort] = useState<EntrySortPref>(DEFAULT_ENTRY_SORT);
  const [savedSort, setSavedSort] = useState<EntrySortPref>(DEFAULT_ENTRY_SORT);
  const [sortHydrated, setSortHydrated] = useState(false);
  const [pinFlash, setPinFlash] = useState(false);

  useEffect(() => {
    setTipster(initialTipster);
  }, [race.id, initialTipster]);

  useEffect(() => {
    const pref = loadEntrySortPref();
    setSort(pref);
    setSavedSort(pref);
    setSortHydrated(true);
  }, []);

  useEffect(() => {
    if (!pinFlash) return;
    const t = window.setTimeout(() => setPinFlash(false), 1600);
    return () => window.clearTimeout(t);
  }, [pinFlash]);

  const tipsterByNum = useMemo(() => {
    if (!tipster) return new Map<number, TipsterHorseRef>();
    return new Map(tipster.race.horses.map((h) => [h.number, h]));
  }, [tipster]);

  const horseRows = useMemo(
    () =>
      [...horses].sort((a, b) =>
        compareHorses(a, b, sort, race, popularity, tipsterByNum),
      ),
    [horses, sort, race, popularity, tipsterByNum],
  );

  const isDefaultPinned = entrySortPrefEquals(sort, savedSort);
  const showFinish = Boolean(race.result?.finishes?.length);
  const entryColSpan = 9 + Number(showFinish) + Number(Boolean(tipster));

  function handleSort(key: EntrySortKey, dir: EntrySortDir) {
    setSort({ key, dir });
  }

  function pinCurrentSort() {
    saveEntrySortPref(sort);
    setSavedSort(sort);
    setPinFlash(true);
  }

  const sortHint: ReactNode = sortHydrated ? (
    <span className="text-ink/40">
      {" · "}
      {SORT_LABELS[sort.key]}
      {sort.dir === "asc" ? "▲" : "▼"}
      {isDefaultPinned ? "（既定）" : ""}
    </span>
  ) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ink/10 pb-4">
        <div className="min-w-0">
          <p className="text-xs text-ink/50">
            <Link href={`/races#venue-${race.venue}`} className="text-turf hover:underline">
              ← {race.venue}
            </Link>
            {" · "}
            {race.raceDate} · {race.raceNumber}R · {race.startTime}
          </p>
          <h1 className="mt-1 break-words text-xl font-bold text-ink sm:text-2xl">{race.title}</h1>
          <p className="mt-1 text-sm text-ink/60">
            {race.distance} · {race.weather}/{race.condition} · 候補 {picks.length}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[10px] tracking-wider text-ink/45">期待度</p>
          <p className="font-[family-name:var(--font-display)] text-2xl font-bold leading-none text-turf">
            {rank}
          </p>
          {tipster?.race.expectation ? (
            <p className="mt-1 text-[11px] text-ink/40">参考 {tipster.race.expectation}</p>
          ) : null}
        </div>
      </div>

      <RaceResultPanel
        race={race}
        compact
        scoreRanks={scoreRankByNum}
        longshotNumbers={markedHorses}
      />

      {dangerousFav?.flagged ? (
        <p className="border border-ink/15 bg-ink/5 px-3 py-2 text-xs leading-relaxed text-ink/70">
          <DangerousFavMark reasons={dangerousFavReasons} className="mr-1 align-middle" />
          {dangerousFav.horseNumber}番は危険1人気（{dangerousFavReasons.join("・")}
          ）。軸候補からは外していません。高配当を狙うときの相手カット候補です。
        </p>
      ) : null}

      <section>
        <h2 className="text-sm font-semibold text-ink">軸馬候補（Top3）</h2>
        <ul className="mt-2 divide-y divide-ink/10 border-y border-ink/10">
          {axisPicks.map((ax) => {
            const horse = horses.find((h) => h.number === ax.horseNumber);
            const finish = horseFinishRank(ax.horseNumber, race.result);
            return (
              <li
                key={ax.horseNumber}
                className={`flex flex-wrap items-center gap-2 py-1.5 text-sm ${ax.isSuperWatch ? "bg-signal/5" : ""}`}
              >
                <AxisMark rank={ax.rankInRace} />
                {ax.midPromoted ? <MidPromotedMark /> : null}
                {ax.isSuperWatch ? <SuperWatchMark /> : null}
                {dangerousFav?.flagged && ax.horseNumber === dangerousFav.horseNumber ? (
                  <DangerousFavMark reasons={dangerousFavReasons} />
                ) : null}
                <span className="font-[family-name:var(--font-display)] font-semibold tabular-nums">
                  {ax.horseNumber}
                </span>
                <span className="font-medium">{horse?.name ?? "—"}</span>
                {finish != null ? (
                  <span className={`text-xs tabular-nums ${finishTone(finish)}`}>{finish}着</span>
                ) : null}
                <span className="text-xs text-ink/50">{horse?.jockey}</span>
                <span className="text-xs font-medium text-signal">
                  {horse ? formatWinOdds(displayHorseWinOdds(horse, race)) : "—"}
                </span>
                <span className="ml-auto font-[family-name:var(--font-display)] font-semibold text-turf">
                  {ax.winPotential}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <h2 className="text-sm font-semibold text-ink">このレースの注目穴</h2>
        <div className="mt-2">
          <LongshotTable
            compact
            picks={picks}
            emptyMessage="このレースに現在の設定で残る候補はありません。"
          />
        </div>
        {race.result && picks.length > 0 && (
          <ul className="mt-2 space-y-0.5 text-xs text-ink/65">
            {picks.slice(0, 8).map((pick) => {
              const ticket = formatTicketOutcome(pick, race.result);
              const cls =
                ticket.outcome === "hit"
                  ? "text-signal font-medium"
                  : ticket.outcome === "miss"
                    ? "text-ink/40"
                    : "text-ink/55";
              return (
                <li key={`${pick.betType}-${pick.selection}`}>
                  <span className={cls}>{ticket.label}</span>
                  {" · "}
                  {BET_TYPE_LABELS[pick.betType]} {pick.selection}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {tipster ? <TipsterRefPanel tipster={tipster} /> : null}
      <CourseNotesPanel venue={race.venue} track={race.track} distance={race.distance} />
      {isFlatSimRace(race) ? <NakayamaRaceSim race={race} watches={watchHorses} /> : null}
      <SupplementNotesPanel
        venue={race.venue}
        raceDate={race.raceDate}
        candidates={supplementCandidates}
      />

      <section>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink">
            出馬表
            <span className="ml-2 hidden text-[11px] font-normal text-ink/45 sm:inline">
              順
              <ScoreRankMark rank={1} className="mx-0.5" />
              · 穴
              <LongshotMark className="mx-0.5" />
              · 軸
              <AxisMark className="mx-0.5" />
              · 危1
              <DangerousFavMark className="mx-0.5" />
              · 超注目
              <SuperWatchMark className="mx-0.5 align-middle" />
              {tipster ? " · 参考印" : ""}
              · 行タップで因子
              {sortHint}
            </span>
          </h2>
          <button
            type="button"
            onClick={pinCurrentSort}
            disabled={isDefaultPinned && !pinFlash}
            className={`inline-flex items-center gap-1 border px-2 py-1 text-[11px] transition ${
              pinFlash
                ? "border-turf bg-turf/10 text-turf"
                : isDefaultPinned
                  ? "border-ink/15 text-ink/35"
                  : "border-turf/40 text-turf hover:bg-turf/5"
            }`}
            title="現在の並び順をブラウザに保存し、他レースでも既定にします"
          >
            {pinFlash ? "既定を保存しました" : isDefaultPinned ? "既定の並び" : "この並びを既定に固定"}
          </button>
        </div>
        {scoreRankList.length > 0 ? (
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] leading-relaxed text-ink/60">
            <span className="text-ink/45">軸スコア順</span>
            {scoreRankList.map((row) => (
              <span key={row.number} className="inline-flex items-center gap-1">
                <ScoreRankMark rank={row.axisRank} />
                <span className="font-[family-name:var(--font-display)] font-semibold tabular-nums text-ink">
                  {row.number}
                </span>
                <span className="text-ink">{row.name}</span>
                {row.holeRank != null ? (
                  <span className="text-turf" title={`穴スコア${row.holeRank}位`}>
                    穴{row.holeRank}位
                  </span>
                ) : null}
              </span>
            ))}
          </p>
        ) : null}
        <p className="mt-1 text-[11px] text-ink/45">
          穴の順位は、軸上位5頭のうち穴スコアも上位5の馬だけ付けます。
        </p>

        <div className="mt-2 flex items-center gap-2 md:hidden">
          <label className="flex min-w-0 flex-1 items-center gap-2 text-xs text-ink/60">
            並び
            <select
              value={sort.key}
              onChange={(e) =>
                setSort({ key: e.target.value as EntrySortKey, dir: sort.dir })
              }
              className="min-w-0 flex-1 border border-ink/15 bg-sand px-2 py-1.5 text-sm text-ink"
            >
              {(Object.entries(SORT_LABELS) as [EntrySortKey, string][])
                .filter(([key]) => (key !== "tipScore" || Boolean(tipster)) && (key !== "finish" || showFinish))
                .map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() =>
              setSort({ key: sort.key, dir: sort.dir === "asc" ? "desc" : "asc" })
            }
            className="shrink-0 border border-ink/15 px-2.5 py-1.5 text-xs text-ink/70"
          >
            {sort.dir === "asc" ? "昇順" : "降順"}
          </button>
        </div>

        <ul className="mt-2 space-y-1.5 md:hidden">
          {horseRows.map((horse) => {
            const open = openId === horse.number;
            const marked = markedHorses.has(horse.number);
            const axis = axisByNum.get(horse.number);
            const scoreRank = scoreRankByNum.get(horse.number);
            const tip = tipsterByNum.get(horse.number);
            const tipMarked = Boolean(tip?.mark);
            const highlight = marked || Boolean(axis) || tipMarked;
            const finish = showFinish ? horseFinishRank(horse.number, race.result) : null;
            return (
              <li
                key={horse.number}
                className={`border border-ink/10 px-2.5 py-2 text-sm ${
                  axis?.isSuperWatch
                    ? "bg-signal/8"
                    : highlight
                      ? "bg-signal/5"
                      : "bg-sand"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : horse.number)}
                  className="flex w-full items-start gap-2 text-left"
                  aria-expanded={open}
                >
                  <span className="flex min-w-[1.75rem] flex-wrap items-center gap-0.5 pt-0.5">
                    {scoreRank ? <ScoreRankMark rank={scoreRank.axisRank} /> : null}
                    {marked ? <LongshotMark /> : null}
                    {axis ? <AxisMark rank={axis.rankInRace} /> : null}
                    {axis?.isSuperWatch ? <SuperWatchMark /> : null}
                    {axis?.midPromoted ? <MidPromotedMark /> : null}
                    {dangerousFav?.flagged && horse.number === dangerousFav.horseNumber ? (
                      <DangerousFavMark reasons={dangerousFavReasons} />
                    ) : null}
                    {tip ? <TipsterMark mark={tip.mark} /> : null}
                    {!scoreRank && !marked && !axis && !tip && !(dangerousFav?.flagged && horse.number === dangerousFav.horseNumber) ? (
                      <span className="text-ink/25">{open ? "−" : "+"}</span>
                    ) : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-medium text-ink">
                      <span className="mr-1.5 font-[family-name:var(--font-display)] font-semibold tabular-nums">
                        {horse.number}
                      </span>
                      {horse.name}
                      {showFinish ? (
                        <span className={`ml-1.5 text-xs tabular-nums ${finishTone(finish)}`}>
                          {finish != null ? `${finish}着` : "—"}
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-ink/55">
                      {horse.jockey} · {formatPopularity(popularity.get(horse.number))} · 単{" "}
                      {formatWinOdds(displayHorseWinOdds(horse, race))} · 複{" "}
                      {displayHorsePlaceOddsLabel(horse, race)}
                      {tipster ? ` · 参考 ${tip?.score ?? "—"}` : ""}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-[11px]">
                    <span className="block font-[family-name:var(--font-display)] text-sm text-turf">
                      穴 <HoleRankNote rank={scoreRank?.holeRank ?? null} />
                      {horse.placePotential}
                    </span>
                    <span className={scoreRank ? "font-semibold text-ink" : "text-ink/55"}>
                      軸 {horse.winPotential ?? "—"}
                    </span>
                  </span>
                </button>
                {open ? (
                  <div className="mt-2 border-t border-ink/10 pt-2">
                    <p className="text-xs leading-relaxed text-ink/70">{horse.rationale}</p>
                    <div className="mt-2 grid grid-cols-2 gap-1.5">
                      {factorLabels.map(([key, label]) => {
                        const value =
                          key === "gateJockey"
                            ? (horse.factors.gateJockey ?? 50)
                            : horse.factors[key];
                        return (
                          <div key={key}>
                            <div className="flex justify-between text-[10px] text-ink/45">
                              <span>{label}</span>
                              <span>{value}</span>
                            </div>
                            <div className="mt-0.5 h-1 bg-sand-dim">
                              <div className="h-full bg-turf" style={{ width: `${value}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <p className="mt-2 text-xs text-ink/55">{horse.comment}</p>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>

        <div className="mt-2 hidden overflow-x-auto md:block">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-ink/15 bg-sand-dim/50 text-[11px] text-ink/45">
                <th className="w-10 px-1.5 py-1.5 font-medium">印</th>
                <SortableTh label="馬番" sortKey="number" sort={sort} onSort={handleSort} className="w-12" />
                {showFinish ? (
                  <SortableTh label="着" sortKey="finish" sort={sort} onSort={handleSort} className="w-12" />
                ) : null}
                <SortableTh label="馬名" sortKey="name" sort={sort} onSort={handleSort} />
                <SortableTh label="騎手" sortKey="jockey" sort={sort} onSort={handleSort} />
                <SortableTh label="人気" sortKey="popularity" sort={sort} onSort={handleSort} className="w-14" />
                <SortableTh label="単勝" sortKey="oddsWin" sort={sort} onSort={handleSort} className="w-16" />
                <SortableTh label="複勝" sortKey="placeOdds" sort={sort} onSort={handleSort} className="w-16" />
                {tipster ? (
                  <SortableTh label="参考" sortKey="tipScore" sort={sort} onSort={handleSort} className="w-14" />
                ) : null}
                <SortableTh label="穴" sortKey="placePotential" sort={sort} onSort={handleSort} className="w-14" />
                <SortableTh label="軸" sortKey="winPotential" sort={sort} onSort={handleSort} className="w-14" />
              </tr>
            </thead>
            <tbody>
              {horseRows.map((horse) => {
                const open = openId === horse.number;
                const marked = markedHorses.has(horse.number);
                const axis = axisByNum.get(horse.number);
                const scoreRank = scoreRankByNum.get(horse.number);
                const tip = tipsterByNum.get(horse.number);
                const tipMarked = Boolean(tip?.mark);
                const highlight = marked || Boolean(axis) || tipMarked;
                const finish = showFinish ? horseFinishRank(horse.number, race.result) : null;
                return (
                  <Fragment key={horse.number}>
                    <tr
                      className={`border-b border-ink/10 ${
                        axis?.isSuperWatch
                          ? "bg-signal/8"
                          : highlight
                            ? "bg-signal/5"
                            : open
                              ? "bg-sand-dim/30"
                              : ""
                      }`}
                    >
                      <td className="px-1.5 py-1">
                        <button
                          type="button"
                          onClick={() => setOpenId(open ? null : horse.number)}
                          className="flex flex-wrap items-center gap-0.5"
                          aria-expanded={open}
                          aria-label={`${horse.number}番の因子を${open ? "閉じる" : "開く"}`}
                        >
                          {scoreRank ? <ScoreRankMark rank={scoreRank.axisRank} /> : null}
                          {marked ? <LongshotMark /> : null}
                          {axis ? <AxisMark rank={axis.rankInRace} /> : null}
                          {axis?.isSuperWatch ? <SuperWatchMark /> : null}
                          {axis?.midPromoted ? <MidPromotedMark /> : null}
                          {dangerousFav?.flagged && horse.number === dangerousFav.horseNumber ? (
                            <DangerousFavMark reasons={dangerousFavReasons} />
                          ) : null}
                          {tip ? <TipsterMark mark={tip.mark} /> : null}
                          {!scoreRank && !marked && !axis && !tip && !(dangerousFav?.flagged && horse.number === dangerousFav.horseNumber) ? (
                            <span className="text-ink/25">{open ? "−" : "+"}</span>
                          ) : null}
                        </button>
                      </td>
                      <td className="px-1.5 py-1 font-[family-name:var(--font-display)] font-semibold tabular-nums">
                        <button
                          type="button"
                          onClick={() => setOpenId(open ? null : horse.number)}
                          className="text-left"
                        >
                          {horse.number}
                        </button>
                      </td>
                      {showFinish ? (
                        <td className={`px-1.5 py-1 tabular-nums ${finishTone(finish)}`}>
                          {finish != null ? finish : "—"}
                        </td>
                      ) : null}
                      <td className="px-1.5 py-1 font-medium">
                        <button
                          type="button"
                          onClick={() => setOpenId(open ? null : horse.number)}
                          className="text-left hover:text-turf"
                        >
                          {horse.name}
                        </button>
                      </td>
                      <td className="px-1.5 py-1 text-ink/60">{horse.jockey}</td>
                      <td className="px-1.5 py-1">{formatPopularity(popularity.get(horse.number))}</td>
                      <td className="px-1.5 py-1 font-medium text-signal">
                        {formatWinOdds(displayHorseWinOdds(horse, race))}
                      </td>
                      <td className="px-1.5 py-1 text-ink/70">{displayHorsePlaceOddsLabel(horse, race)}</td>
                      {tipster ? (
                        <td className="px-1.5 py-1 text-xs tabular-nums text-ink/40">
                          {tip?.score ?? "—"}
                        </td>
                      ) : null}
                      <td className="px-1.5 py-1 font-[family-name:var(--font-display)] text-turf">
                        <HoleRankNote rank={scoreRank?.holeRank ?? null} />
                        {horse.placePotential}
                      </td>
                      <td
                        className={`px-1.5 py-1 font-[family-name:var(--font-display)] ${
                          scoreRank ? "font-semibold text-ink" : "text-ink/70"
                        }`}
                      >
                        {horse.winPotential ?? "—"}
                      </td>
                    </tr>
                    {open ? (
                      <tr className="border-b border-ink/10 bg-sand-dim/25">
                        <td colSpan={entryColSpan} className="px-3 py-2.5">
                          <p className="text-xs leading-relaxed text-ink/70">{horse.rationale}</p>
                          <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-6">
                            {factorLabels.map(([key, label]) => {
                              const value =
                                key === "gateJockey"
                                  ? (horse.factors.gateJockey ?? 50)
                                  : horse.factors[key];
                              return (
                                <div key={key}>
                                  <div className="flex justify-between text-[10px] text-ink/45">
                                    <span>{label}</span>
                                    <span>{value}</span>
                                  </div>
                                  <div className="mt-0.5 h-1 bg-sand-dim">
                                    <div className="h-full bg-turf" style={{ width: `${value}%` }} />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                          <p className="mt-2 text-xs text-ink/55">{horse.comment}</p>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink">オッズ板（スコア付き）</h2>
          <p className="text-[11px] text-ink/45">
            候補 {scoredCandidateCount} · 見送り {scoredPassCount}
            {" · "}スコア算出済みのみ表示
          </p>
        </div>
        {boardRows.length === 0 ? (
          <p className="mt-2 py-4 text-center text-sm text-ink/55">
            スコア付きの買い目がありません。
          </p>
        ) : (
          <div className="mt-2">
            <ul className="space-y-1.5 md:hidden">
              {boardRows.map((row) => {
                const ticket = showFinish ? formatTicketOutcome(row.entry, race.result) : null;
                return (
                <li
                  key={`${row.entry.betType}-${row.entry.selection}`}
                  className={`border border-ink/10 px-2.5 py-2 ${
                    ticket?.outcome === "hit" ? "bg-signal/10" : "bg-sand-dim/20"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <p className="text-[11px] text-ink/50">{BET_TYPE_LABELS[row.entry.betType]}</p>
                      <p className="font-[family-name:var(--font-display)] font-medium">
                        {row.entry.selection}
                      </p>
                    </div>
                    <p className="shrink-0 font-[family-name:var(--font-display)] font-semibold">
                      {row.entry.odds.toFixed(1)}
                    </p>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs">
                    <span className="text-ink/55">スコア {row.relatedPlacePotential}</span>
                    <span className={statusClass[row.status]}>
                      {statusLabel[row.status]}
                      {row.label ? `（${row.label}）` : ""}
                    </span>
                    {ticket ? <span className={ticketTone(ticket.outcome)}>{ticket.label}</span> : null}
                  </div>
                </li>
                );
              })}
            </ul>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead>
                  <tr className="border-b border-ink/15 bg-sand-dim/50 text-ink/45">
                    <th className="px-2 py-1.5 font-medium">券種</th>
                    <th className="px-2 py-1.5 font-medium">買い目</th>
                    <th className="px-2 py-1.5 font-medium">オッズ</th>
                    <th className="px-2 py-1.5 font-medium">スコア</th>
                    <th className="px-2 py-1.5 font-medium">判定</th>
                    {showFinish ? <th className="px-2 py-1.5 font-medium">結果</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {boardRows.map((row) => {
                    const ticket = showFinish ? formatTicketOutcome(row.entry, race.result) : null;
                    return (
                    <tr
                      key={`${row.entry.betType}-${row.entry.selection}`}
                      className={`border-b border-ink/10 ${
                        ticket?.outcome === "hit"
                          ? "bg-signal/10"
                          : row.status === "candidate"
                            ? "bg-signal/5"
                            : ""
                      }`}
                    >
                      <td className="px-2 py-1">{BET_TYPE_LABELS[row.entry.betType]}</td>
                      <td className="px-2 py-1 font-[family-name:var(--font-display)] font-medium">
                        {row.entry.selection}
                      </td>
                      <td className="px-2 py-1 tabular-nums">{row.entry.odds.toFixed(1)}</td>
                      <td className="px-2 py-1 font-medium text-turf">{row.relatedPlacePotential}</td>
                      <td className={`px-2 py-1 ${statusClass[row.status]}`}>
                        {statusLabel[row.status]}
                        {row.label ? `（${row.label}）` : ""}
                      </td>
                      {ticket ? (
                        <td className={`px-2 py-1 ${ticketTone(ticket.outcome)}`}>{ticket.label}</td>
                      ) : null}
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
