import type { WeatherBox } from "@/lib/weather/box";
import styles from "./parcel.module.css";

// "Ziyaretler arası hava" on the report card (docs/metodoloji.md 9.1): context
// beside the trees, not a result. A calm block: the period in the title, the
// lines as plain sentences, the source and grid note in small grey text.
// The same texts go into the PDF (lib/pdf/report-pdf.tsx).
export function WeatherBoxView({ box }: { box: WeatherBox }) {
  return (
    <section className={styles.subsection} aria-labelledby="hava-baslik" data-testid="weather-box">
      <h3 id="hava-baslik">
        {box.title}
        <span className={styles.weatherPeriod}>
          {" · "}
          <span data-testid="weather-period">{box.period}</span>
        </span>
      </h3>
      <div className={styles.weather}>
        {box.lines.map((line) => (
          <p key={line} data-testid="weather-line">
            {line}
          </p>
        ))}
        <p className={styles.weatherNote} data-testid="weather-note">
          {box.note}
        </p>
      </div>
    </section>
  );
}
