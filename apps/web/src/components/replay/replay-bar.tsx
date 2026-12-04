"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { replayText as T, type ReplayAudience } from "@/lib/i18n/messages/replay";
import { prefersReducedMotion } from "@/lib/map/motion";
import { replayChart, REPLAY_CHART } from "@/lib/replay/chart";
import { loadReplayEvents, loadReplayHours } from "@/lib/replay/data";
import { eventLabel, formatTempC, readout } from "@/lib/replay/format";
import { replayFrame, type ReplayFrame } from "@/lib/replay/frame";
import {
  DAY_MS,
  floorHour,
  formatLocalDate,
  formatLocalHour,
  HOUR_MS,
  localParts,
  localToUtcMs,
} from "@/lib/replay/time";
import {
  buildTimeline,
  clampRange,
  eventRange,
  hasData,
  indexOf,
  keyStep,
  SPEEDS,
  type ReplayRange,
  type Speed,
  type Timeline,
  type WeatherEvent,
} from "@/lib/replay/timeline";
import type { Client } from "@/lib/supabase/types";
import styles from "./replay.module.css";

// The replay bar under a parcel map (İP24, docs/gecmisi-canlandirma.md): the
// button that opens it, the range (at most 7 days, local time), suggestions
// from the parcel's weather history, play / pause, speed, the small chart
// with its playhead, the keyboard scrubber, the readout and the notes. It
// hands the frame under the playhead to the map (onFrame); null when closed.
//
// The 3D world (İP24 Faz 2, components/portal/world-replay.tsx) uses the same
// bar with `view="world"` (its own intro and legend, the scene note) and
// controls it (`open`, `onClose`): its button lies in the world's toolbar.
// There the head also has Küçült / Genişlet: collapsed, the dock keeps the
// play controls, the scrubber, the readout and the source note and hides the
// rest (intro, range, events, chart, notes, legend) so the scene shows. It
// only hides markup: playback, the frame and the scene link go on untouched.
// Every opening starts expanded.

// While playing, the readout is announced at most once a second (paused, the
// scrubber's aria-valuetext speaks for itself).
const ANNOUNCE_MS = 1000;
// ERA5-Land arrives about five days late: without a suggestion the first
// range is the two days ending a week ago.
const DEFAULT_LAG_DAYS = 7;

export interface ReplayPlace {
  lat: number;
  lon: number;
}

type Status = "idle" | "loading" | "error" | "ready";

// How the opened bar's heading takes the focus: under a map the page scrolls
// it into view; docked in the 3D world (controlled) nothing must move.
export function headingFocus(controlled: boolean): FocusOptions {
  return { preventScroll: controlled };
}
export type ReplayView = "map" | "world";

function defaultRange(now: number): ReplayRange {
  const midnight = localToUtcMs(localParts(now).date)!;
  const to = midnight - (DEFAULT_LAG_DAYS - 2) * DAY_MS;
  return { from: to - 2 * DAY_MS, to };
}

export function ReplayBar({
  parcelId,
  place,
  onFrame,
  client,
  hasLight = false,
  hasRain = false,
  audience,
  view = "map",
  open: openProp,
  onClose,
}: {
  parcelId: string;
  place: ReplayPlace;
  onFrame: (frame: ReplayFrame | null) => void;
  // Injected in tests; the browser client otherwise.
  client?: Client;
  // The map can shade the terrain (the field has elevation).
  hasLight?: boolean;
  // The map has a water field for the drops to follow.
  hasRain?: boolean;
  // Owner copy ("bahçeniz") or neutral staff copy ("bahçe").
  audience: ReplayAudience;
  // Under the map (default) or the 3D world.
  view?: ReplayView;
  // Controlled: the caller shows the open button and gets onClose (the bar
  // renders nothing while closed and takes the focus when it opens).
  open?: boolean;
  onClose?: () => void;
}) {
  const controlled = openProp !== undefined;
  const [openState, setOpen] = useState(false);
  const open = controlled ? openProp : openState;
  const [fromText, setFromText] = useState("");
  const [toText, setToText] = useState("");
  const [events, setEvents] = useState<WeatherEvent[] | null>(null);
  const [eventKey, setEventKey] = useState<string | null>(null);
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [clamped, setClamped] = useState(false);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const [reduced, setReduced] = useState(() => controlled && prefersReducedMotion());
  const [collapsed, setCollapsed] = useState(false);
  // Each opening starts expanded (state adjusted during render, not an effect).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setCollapsed(false);
  }
  const folded = view === "world" && collapsed;
  const request = useRef(0);
  const titleId = useId();
  const eventsLabelId = useId();
  const bodyId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  // Focus follows the bar: to its heading when opened, back to the button when
  // closed (not on the first render).
  const focusOnOpen = useRef<boolean | null>(null);
  useEffect(() => {
    if (focusOnOpen.current === null) {
      focusOnOpen.current = open;
      // Controlled: mounted open by the caller's button.
      if (controlled && open) headingRef.current?.focus(headingFocus(true));
      return;
    }
    if (open) headingRef.current?.focus(headingFocus(controlled));
    else openRef.current?.focus();
  }, [open, controlled]);
  const clientRef = useRef<Client | null>(client ?? null);

  const supabase = useCallback(async (): Promise<Client> => {
    if (!clientRef.current) {
      const { createClient } = await import("@/lib/supabase/browser");
      clientRef.current = createClient() as unknown as Client;
    }
    return clientRef.current;
  }, []);

  const load = useCallback(
    async (range: ReplayRange, startAt: number | null) => {
      const id = ++request.current;
      setStatus("loading");
      setPlaying(false);
      try {
        const rows = await loadReplayHours(await supabase(), parcelId, range);
        if (id !== request.current) return;
        const t = buildTimeline(rows, range);
        setTimeline(t);
        setIndex(startAt === null ? 0 : indexOf(range, startAt));
        setStatus("ready");
        setPlaying(hasData(t) && !prefersReducedMotion());
      } catch (error) {
        if (id !== request.current) return;
        console.error(error);
        setTimeline(null);
        setStatus("error");
      }
    },
    [parcelId, supabase],
  );

  const showRange = useCallback(
    (range: ReplayRange, startAt: number | null) => {
      setFromText(localParts(range.from).input);
      setToText(localParts(range.to).input);
      void load(range, startAt);
    },
    [load],
  );

  // Opening: the suggestions, then the newest one (or the default range).
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void (async () => {
      let list: WeatherEvent[] = [];
      try {
        list = await loadReplayEvents(await supabase(), parcelId);
      } catch (error) {
        console.error(error);
      }
      if (cancelled) return;
      setEvents(list);
      const first = list[0];
      if (first) {
        setEventKey(`${first.kind}:${first.firstDay}`);
        showRange(eventRange(first), first.peakHourUtc);
      } else {
        showRange(defaultRange(Date.now()), null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, parcelId, supabase, showRange]);

  const count = timeline?.hours.length ?? 0;

  // Playback: one hour per tick, 1 or 3 ticks a second; stops at the end.
  useEffect(() => {
    if (!playing || count === 0) return;
    const timer = window.setInterval(() => {
      setIndex((i) => {
        if (i >= count - 1) {
          setPlaying(false);
          return i;
        }
        return i + 1;
      });
    }, 1000 / speed);
    return () => window.clearInterval(timer);
  }, [playing, speed, count]);

  const frame = useMemo(
    () => (open && timeline && hasData(timeline) ? replayFrame(timeline, index, place) : null),
    [open, timeline, index, place],
  );
  useEffect(() => {
    onFrame(frame);
  }, [frame, onFrame]);
  useEffect(() => () => onFrame(null), [onFrame]);

  const text = frame ? readout(frame) : "";
  const throttled = useThrottled(playing ? text : "", ANNOUNCE_MS);
  const announced = playing ? throttled : "";

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const a = localToUtcMs(fromText);
    const b = localToUtcMs(toText);
    const range = a !== null && b !== null ? clampRange(a, b) : null;
    if (!range) return;
    setClamped(Math.abs(b! - a!) > range.to - range.from + HOUR_MS / 2);
    setEventKey(null);
    showRange(range, null);
  };

  if (!open) {
    if (controlled) return null;
    return (
      <div className={styles.openRow}>
        <Button
          ref={openRef}
          variant="secondary"
          onClick={() => {
            setReduced(prefersReducedMotion());
            setOpen(true);
          }}
          data-testid="replay-open"
        >
          {T.open}
        </Button>
      </div>
    );
  }

  return (
    <section className={styles.bar} aria-labelledby={titleId} data-testid="replay-bar">
      <div className={styles.head}>
        <h3 id={titleId} ref={headingRef} tabIndex={-1} data-testid="replay-title">
          {T.title}
        </h3>
        <div className={styles.headActions}>
          {view === "world" && (
            <Button
              variant="secondary"
              size="sm"
              aria-expanded={!collapsed}
              aria-controls={bodyId}
              onClick={() => setCollapsed((c) => !c)}
              data-testid="replay-collapse"
            >
              {collapsed ? T.world.expand : T.world.collapse}
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              request.current++;
              setOpen(false);
              setPlaying(false);
              setTimeline(null);
              setStatus("idle");
              setCollapsed(false);
              onFrame(null);
              onClose?.();
            }}
            data-testid="replay-close"
          >
            {T.close}
          </Button>
        </div>
      </div>
      <div className={styles.body} id={bodyId}>
        {!folded && (
          <ReplayIntro
            intro={view === "world" ? T.world.intro[audience] : T.intro[audience]}
            fromText={fromText}
            toText={toText}
            onFrom={setFromText}
            onTo={setToText}
            onSubmit={submit}
            clamped={clamped}
            events={events}
            eventKey={eventKey}
            eventsLabelId={eventsLabelId}
            onEvent={(e) => {
              setEventKey(`${e.kind}:${e.firstDay}`);
              setClamped(false);
              showRange(eventRange(e), e.peakHourUtc);
            }}
          />
        )}

        <ReplayPanel
          status={status}
          timeline={timeline}
          index={index}
          playing={playing}
          speed={speed}
          reduced={reduced}
          text={text}
          announced={announced}
          hasLight={hasLight}
          hasRain={hasRain}
          audience={audience}
          view={view}
          folded={folded}
          onIndex={(i) => {
            setPlaying(false);
            setIndex(i);
          }}
          onPlay={() => {
            if (index >= count - 1) setIndex(0);
            setPlaying(true);
          }}
          onPause={() => setPlaying(false)}
          onSpeed={setSpeed}
        />
      </div>
    </section>
  );
}

// The intro note, the range form and the suggested events (hidden while the
// world's dock is collapsed; their values live in ReplayBar).
function ReplayIntro({
  intro,
  fromText,
  toText,
  onFrom,
  onTo,
  onSubmit,
  clamped,
  events,
  eventKey,
  eventsLabelId,
  onEvent,
}: {
  intro: string;
  fromText: string;
  toText: string;
  onFrom: (v: string) => void;
  onTo: (v: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  clamped: boolean;
  events: WeatherEvent[] | null;
  eventKey: string | null;
  eventsLabelId: string;
  onEvent: (e: WeatherEvent) => void;
}) {
  return (
    <>
      <p className={styles.note}>
        {intro} {T.timeZone}
      </p>

      <form className={styles.range} onSubmit={onSubmit}>
        <label>
          {T.from}
          <input
            type="datetime-local"
            step={3600}
            value={fromText}
            onChange={(e) => onFrom(e.target.value)}
            data-testid="replay-from"
            required
          />
        </label>
        <label>
          {T.to}
          <input
            type="datetime-local"
            step={3600}
            value={toText}
            onChange={(e) => onTo(e.target.value)}
            data-testid="replay-to"
            required
          />
        </label>
        <Button type="submit" size="sm" data-testid="replay-show">
          {T.show}
        </Button>
      </form>
      {clamped && <p className={styles.note}>{T.tooLong}</p>}

      <div>
        <p className={styles.note} id={eventsLabelId}>
          {T.events}
        </p>
        {events === null ? null : events.length === 0 ? (
          <p className={styles.note}>{T.eventsNone}</p>
        ) : (
          <ul className={styles.events} aria-labelledby={eventsLabelId} data-testid="replay-events">
            {events.map((e) => {
              const key = `${e.kind}:${e.firstDay}`;
              return (
                <li key={key}>
                  <button
                    type="button"
                    className={styles.event}
                    aria-pressed={eventKey === key}
                    data-kind={e.kind}
                    onClick={() => onEvent(e)}
                  >
                    {eventLabel(e)}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}

// The latest value, at most once per `ms` (the aria-live readout).
function useThrottled(value: string, ms: number): string {
  const [shown, setShown] = useState(value);
  const last = useRef(0);
  useEffect(() => {
    const wait = Math.max(0, last.current + ms - Date.now());
    const timer = window.setTimeout(() => {
      last.current = Date.now();
      setShown(value);
    }, wait);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return shown;
}

// Everything under the range: status, chart, controls, readout and notes.
// Stateless (rendered on the server in tests).
export function ReplayPanel({
  status,
  timeline,
  index,
  playing,
  speed,
  reduced,
  text,
  announced,
  hasLight,
  hasRain,
  audience,
  view = "map",
  folded = false,
  onIndex,
  onPlay,
  onPause,
  onSpeed,
}: {
  status: Status;
  timeline: Timeline | null;
  index: number;
  playing: boolean;
  speed: Speed;
  reduced: boolean;
  text: string;
  announced: string;
  hasLight: boolean;
  hasRain: boolean;
  audience: ReplayAudience;
  view?: ReplayView;
  // The world's collapsed dock: no chart, motion note or legend.
  folded?: boolean;
  onIndex: (i: number) => void;
  onPlay: () => void;
  onPause: () => void;
  onSpeed: (s: Speed) => void;
}) {
  const helpId = useId();
  if (status === "loading" && !timeline) {
    return (
      <p className={styles.note} role="status">
        {T.loading}
      </p>
    );
  }
  if (status === "error") {
    return (
      <p className={styles.note} role="alert" data-testid="replay-error">
        {T.error}
      </p>
    );
  }
  if (!timeline) return null;
  if (!hasData(timeline)) {
    return (
      <p className={styles.note} role="status" data-testid="replay-empty">
        {T.noData}
      </p>
    );
  }
  const count = timeline.hours.length;
  const synthetic = timeline.source === "synthetic";
  return (
    <>
      {status === "loading" && (
        <p className={styles.loading} role="status" data-testid="replay-loading">
          {T.loadingShort}
        </p>
      )}
      {!folded && <ReplayChart timeline={timeline} index={index} />}
      <div className={styles.controls}>
        {playing ? (
          <Button size="sm" onClick={onPause} data-testid="replay-pause">
            {T.pause}
          </Button>
        ) : (
          <Button size="sm" onClick={onPlay} data-testid="replay-play">
            {T.play}
          </Button>
        )}
        <label className={styles.note}>
          {T.speed}{" "}
          <select
            value={speed}
            onChange={(e) => onSpeed(Number(e.target.value) as Speed)}
            data-testid="replay-speed"
          >
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {T.speeds[s]}
              </option>
            ))}
          </select>
        </label>
        <input
          type="range"
          className={styles.scrubber}
          min={0}
          max={count - 1}
          step={1}
          value={index}
          aria-label={T.scrubber}
          aria-describedby={helpId}
          aria-valuetext={text}
          onChange={(e) => onIndex(Number(e.target.value))}
          onKeyDown={(e) => {
            const next = keyStep(index, count, e.key, e.shiftKey);
            if (next === null) return;
            e.preventDefault();
            onIndex(next);
          }}
          data-testid="replay-scrubber"
        />
      </div>
      <p className={styles.srOnly} id={helpId}>
        {T.scrubberHelp}
      </p>
      <p className={styles.readout} data-testid="replay-readout" aria-hidden="true">
        {text}
      </p>
      <p className={styles.srOnly} aria-live="polite" data-testid="replay-live">
        {announced}
      </p>
      {reduced && !folded && (
        <p className={styles.note}>{view === "world" ? T.world.reducedMotion : T.reducedMotion}</p>
      )}
      {folded ? null : view === "world" ? (
        <ul className={styles.legend} data-testid="replay-legend">
          <li>{T.world.legend.light}</li>
          {!reduced && <li>{T.world.legend.rain}</li>}
          <li>
            {T.world.legend.frost} {T.frostNote}
          </li>
          {!reduced && <li>{T.world.legend.wind}</li>}
          <li data-testid="replay-scene-note">{T.world.scene}</li>
        </ul>
      ) : (
        <ul className={styles.legend} data-testid="replay-legend">
          {hasLight && <li>{T.legend.light}</li>}
          <li>{T.legend.night}</li>
          {hasRain && <li>{T.legend.rain}</li>}
          <li>
            {T.legend.frost} {T.frostNote}
          </li>
        </ul>
      )}
      <p className={styles.note} data-testid="replay-source">
        {synthetic ? T.sourceSynthetic : T.source[audience]}
        {timeline.preliminary ? ` ${T.preliminary}` : ""}
      </p>
    </>
  );
}

// The small chart: temperature line, rain bars, 0 °C, day ticks, playhead.
export function ReplayChart({ timeline, index }: { timeline: Timeline; index: number }) {
  const g = useMemo(() => replayChart(timeline), [timeline]);
  const C = REPLAY_CHART;
  const label = T.chartLabel(
    formatLocalHour(timeline.from),
    formatLocalHour(floorHour(timeline.to)),
  );
  return (
    <svg
      className={styles.chart}
      viewBox={`0 0 ${C.width} ${C.height}`}
      role="img"
      aria-label={label}
      data-testid="replay-chart"
    >
      {g.tempTicks.map((tick) => (
        <text
          key={tick.label}
          className={styles.axis}
          x={C.left - 4}
          y={tick.y + 3}
          textAnchor="end"
        >
          {formatTempC(tick.label).replace(",0", "")}
        </text>
      ))}
      <text className={styles.axis} x={C.left - 4} y={g.precipArea.y + 8} textAnchor="end">
        mm
      </text>
      {g.days.map((d) => (
        <g key={d.date}>
          <line
            className={styles.dayTick}
            x1={d.x}
            x2={d.x}
            y1={g.tempArea.y}
            y2={g.precipArea.y + g.precipArea.height}
          />
          <text className={styles.axis} x={d.x + 3} y={C.height - 2}>
            {formatLocalDate(d.date).replace(/ \d{4}$/, "")}
          </text>
        </g>
      ))}
      {g.zeroY !== null && (
        <line
          className={styles.zero}
          x1={C.left}
          x2={C.width - C.right}
          y1={g.zeroY}
          y2={g.zeroY}
          data-testid="replay-zero"
        />
      )}
      <path className={styles.tempLine} d={g.line} />
      {g.bars.map((b, i) => (
        <rect key={i} className={styles.rain} x={b.x} y={b.y} width={b.width} height={b.height} />
      ))}
      <line
        className={styles.playhead}
        x1={g.x(index)}
        x2={g.x(index)}
        y1={g.tempArea.y - 4}
        y2={g.precipArea.y + g.precipArea.height}
        data-testid="replay-playhead"
      />
    </svg>
  );
}
