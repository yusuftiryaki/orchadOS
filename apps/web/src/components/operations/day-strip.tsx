"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { IconAlert, IconCheck, IconClose, IconInfo } from "@/components/ui/icons";
import { formatDate } from "@/lib/i18n";
import { workabilityText } from "@/lib/i18n/messages/workability";
import type { WorkDays } from "@/lib/workability/data";
import {
  isoMinute,
  isTrend,
  needsBanCheck,
  shortDay,
  slotAtNight,
  slotText,
  verdictText,
  windowText,
} from "@/lib/workability/format";
import { ForecastNote, NoForecast } from "./forecast-note";
import { ReasonList, VerdictBadge } from "./verdict";
import { trNumber } from "@/lib/weather/format";
import styles from "./day-strip.module.css";

const T = workabilityText;
const ICON = { suitable: IconCheck, risky: IconAlert, unsuitable: IconClose } as const;

// Today and the next nine days of one parcel and activity (docs/calisma-takvimi.md
// §6): a tab per day with its verdict, and the open day's hours and reasons
// below. Advice only: nothing here limits the form it sits on.
export function DayStrip({
  data,
  planned = null,
  chosen = null,
  onChoose,
  min,
}: {
  // Null: no forecast.
  data: WorkDays | null;
  // The day already in the plan.
  planned?: string | null;
  // The day in the form's date field.
  chosen?: string | null;
  onChoose?: (day: string) => void;
  // The earliest day the form takes.
  min?: string;
}) {
  const base = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  // The day opened by hand; a new day in the form takes over.
  const [opened, setOpened] = useState<string | null>(null);
  const [seen, setSeen] = useState(chosen);
  if (seen !== chosen) {
    setSeen(chosen);
    setOpened(null);
  }

  if (!data) return <NoForecast />;
  const { days, walkDays, activity } = data;
  const has = (day: string | null) => day !== null && days.some((d) => d.day === day);
  const current = [opened, chosen, planned].find(has);
  const index = Math.max(
    0,
    days.findIndex((d) => d.day === current),
  );
  const open = days[index];
  const walkOf = (i: number) => {
    const walk = walkDays?.[i];
    return walk && walk.verdict && walk.verdict !== days[i].verdict ? walk : null;
  };
  const openWalk = walkOf(index);
  const outside = [planned, chosen].find((d) => d && !has(d) && d > days[days.length - 1].day);

  function onKeyDown(event: KeyboardEvent, i: number) {
    const last = days.length - 1;
    const next = {
      ArrowRight: i === last ? 0 : i + 1,
      ArrowLeft: i === 0 ? last : i - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setOpened(days[next].day);
    refs.current[next]?.focus();
  }

  return (
    <div className={styles.box} data-testid="day-strip" data-activity={activity}>
      <div role="tablist" aria-label={T.strip.label(activity)} className={styles.days}>
        {days.map((d, i) => {
          const Icon = d.verdict ? ICON[d.verdict] : IconInfo;
          const walk = walkOf(i);
          return (
            <button
              key={d.day}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`${base}-tab-${i}`}
              aria-controls={`${base}-panel`}
              aria-selected={i === index}
              tabIndex={i === index ? 0 : -1}
              className={styles.day}
              data-day={d.day}
              data-verdict={d.verdict ?? "none"}
              data-trend={isTrend(d) || undefined}
              onClick={() => setOpened(d.day)}
              onKeyDown={(e) => onKeyDown(e, i)}
            >
              <span className={styles.date}>{shortDay(d.day)}</span>
              <span className={styles.verdict}>
                <Icon size={14} />
                {walk ? T.carrier(T.wheeled, verdictText(d.verdict)) : verdictText(d.verdict)}
              </span>
              {walk && (
                <span className={styles.sub}>{T.carrier(T.walk, verdictText(walk.verdict))}</span>
              )}
              {d.offset === 0 && <span className={styles.sub}>{T.strip.today}</span>}
              {isTrend(d) && <span className={styles.sub}>{T.strip.trend}</span>}
              {d.day === planned && <span className={styles.mark}>{T.strip.planned}</span>}
              {d.day === chosen && chosen !== planned && (
                <span className={styles.mark}>{T.strip.chosen}</span>
              )}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`${base}-panel`}
        aria-labelledby={`${base}-tab-${index}`}
        tabIndex={0}
        className={styles.panel}
        data-testid="day-strip-panel"
        data-day={open.day}
      >
        <p className={styles.panelHead}>
          <strong>{formatDate(open.day)}</strong>
          <VerdictBadge verdict={open.verdict} walk={openWalk?.verdict} />
          {open.confidence && <span className={styles.muted}>{T.confidence[open.confidence]}</span>}
        </p>
        {open.slots ? (
          // workability-v3: the hour slots of the robot (07.00–24.00).
          <div data-testid="day-strip-slots">
            <p>
              <strong>{T.slots.title}:</strong> {open.slots.length === 0 ? T.slots.none : null}
            </p>
            {open.slots.length > 0 && (
              <ul className={styles.slots}>
                {open.slots.map((slot) => (
                  <li
                    key={slot.start}
                    data-cls={slot.cls}
                    data-night={slotAtNight(slot, open.sunset) || undefined}
                  >
                    {slotText(slot, open.sunset)}
                  </li>
                ))}
              </ul>
            )}
            {open.sunset && (
              <p className={styles.muted}>{T.slots.sunset(isoMinute(open.sunset))}</p>
            )}
          </div>
        ) : (
          windowText(open) && <p>{T.strip.window(windowText(open) as string)}</p>
        )}
        <ReasonList reasons={open.reasons} testId="day-strip-reasons" />
        {open.mud && open.mud.verdict === "suitable" && (
          <p className={styles.muted}>{T.mud(trNumber(open.mud.m, 1))}</p>
        )}
        {openWalk && (
          <div data-testid="day-strip-walk">
            <p>
              <strong>{T.carrier(T.walkTitle, verdictText(openWalk.verdict))}</strong>
              {windowText(openWalk) && ` · ${T.strip.window(windowText(openWalk) as string)}`}
            </p>
            <ReasonList reasons={openWalk.reasons} />
          </div>
        )}
        {onChoose && open.day !== chosen && (!min || open.day >= min) && (
          <Button variant="secondary" size="sm" onClick={() => onChoose(open.day)}>
            {T.strip.choose}
          </Button>
        )}
      </div>
      {outside && <p className={styles.muted}>{T.strip.outside(formatDate(outside))}</p>}
      <ForecastNote
        activities={[activity]}
        source={data.source}
        issuedAt={data.issuedAt}
        versions={data.version ? [data.version] : undefined}
        banCheck={days.some((d) => needsBanCheck(activity, d.day))}
      />
    </div>
  );
}
