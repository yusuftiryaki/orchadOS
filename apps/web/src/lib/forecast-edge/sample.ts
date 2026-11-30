// A synthetic Locationforecast 2.0 "complete" answer, shrunk: two hourly rows,
// the first 6 hour row of the coarse part and the final row without a period.
// Shape as the API's (checked 29 November 2026), values made up.

const HOURLY_INSTANT = {
  air_pressure_at_sea_level: 1013.8,
  air_temperature: 11.6,
  apparent_air_temperature: 11.1,
  cloud_area_fraction: 2.3,
  dew_point_temperature: 9.0,
  fog_area_fraction: 0.0,
  relative_humidity: 83.9,
  ultraviolet_index_clear_sky: 0.0,
  wind_from_direction: 35.4,
  wind_speed: 1.9,
};
// No fog and no UV in the coarse part.
const COARSE_INSTANT = {
  air_pressure_at_sea_level: 1015.1,
  air_temperature: 7.2,
  cloud_area_fraction: 78.1,
  dew_point_temperature: 4.1,
  relative_humidity: 80.4,
  wind_from_direction: 290.1,
  wind_speed: 3.4,
};

const six = (p: number) => ({
  summary: { symbol_code: "lightrain" },
  details: { air_temperature_max: 9.4, air_temperature_min: 5.1, precipitation_amount: p },
});

export function sampleForecast() {
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: [37.4, 37.1, 842] as unknown[] },
    properties: {
      meta: {
        updated_at: "2026-11-29T19:19:20Z",
        units: {
          air_temperature: "celsius",
          fog_area_fraction: "%",
          precipitation_amount: "mm",
          relative_humidity: "%",
          wind_speed: "m/s",
        },
      },
      timeseries: [
        {
          time: "2026-12-02T10:00:00Z",
          data: {
            instant: { details: { ...HOURLY_INSTANT } },
            next_12_hours: { summary: { symbol_code: "cloudy" }, details: {} },
            next_1_hours: {
              summary: { symbol_code: "fair_day" },
              details: { precipitation_amount: 0.0 },
            },
            next_6_hours: six(2.2),
          },
        },
        {
          time: "2026-12-02T11:00:00Z",
          data: {
            instant: {
              details: { ...HOURLY_INSTANT, air_temperature: 12.3, fog_area_fraction: 4.5 },
            },
            next_1_hours: {
              summary: { symbol_code: "lightrain" },
              details: { precipitation_amount: 0.3 },
            },
          },
        },
        {
          time: "2026-12-02T12:00:00Z",
          data: {
            instant: { details: { ...COARSE_INSTANT } },
            next_12_hours: { summary: { symbol_code: "rain" }, details: {} },
            next_6_hours: six(1.8),
          },
        },
        {
          time: "2026-12-02T18:00:00Z",
          data: { instant: { details: { ...COARSE_INSTANT, air_temperature: 6.0 } } },
        },
      ] as Record<string, unknown>[],
    },
  };
}
