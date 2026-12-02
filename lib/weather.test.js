import { test } from "node:test";
import assert from "node:assert/strict";
import { dedupeAlerts, forecastAt } from "./weather.js";

test("the same warning from the same office with the same expiry shows once", () => {
  const reno = { event: "Winter Storm Warning", office: "NWS Reno NV", expires: "2026-11-18T04:00:00-08:00" };
  const out = dedupeAlerts([
    { ...reno, title: "zone A" },
    { ...reno, title: "zone B" },
    { event: "Winter Storm Warning", office: "NWS Elko NV", expires: reno.expires, title: "other office" },
    { ...reno, title: "zone C" },
    { ...reno, expires: "2026-11-19T04:00:00-08:00", title: "later expiry" },
  ]);
  assert.deepEqual(out.map((a) => a.title), ["zone A", "other office", "later expiry"]);
});

const P = (name, start, end, isDaytime, temperature, shortForecast) => ({
  name, startTime: start, endTime: end, isDaytime, temperature, temperatureUnit: "F", shortForecast,
});
// Built at 4 AM: the first period is Overnight.
const periods = [
  P("Overnight", "2026-11-18T04:00:00-07:00", "2026-11-18T06:00:00-07:00", false, 28, "Clear"),
  P("Wednesday", "2026-11-18T06:00:00-07:00", "2026-11-18T18:00:00-07:00", true, 41, "Sunny"),
  P("Wednesday Night", "2026-11-18T18:00:00-07:00", "2026-11-19T06:00:00-07:00", false, 25, "Snow showers"),
  P("Thursday", "2026-11-19T06:00:00-07:00", "2026-11-19T18:00:00-07:00", true, 35, "Cloudy"),
];

test("a brief built near noon never leads with an ended period", () => {
  const f = forecastAt(periods, new Date("2026-11-18T11:45:00-07:00"));
  assert.equal(f.next.name, "Wednesday Night", "tonight, not the day already in Today");
  assert.ok(!f.periods.some((p) => p.name === "Overnight"));
  assert.deepEqual(f.today, { high: "41°F", low: "25°F", short: "Sunny" });
});

test("before dawn, today's high and low still come from the coming day and night", () => {
  const f = forecastAt(periods, new Date("2026-11-18T04:15:00-07:00"));
  assert.equal(f.next.name, "Wednesday Night");
  assert.equal(f.today.high, "41°F");
  assert.equal(f.today.low, "28°F");
});

test("no periods never throws", () => {
  assert.deepEqual(forecastAt(undefined), { today: null, next: null, periods: [] });
});
