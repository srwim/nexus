// Zipcode-driven fetching: the two pieces of the brief that can't be prebuilt
// for everyone, because they depend on where the reader is.
//
// There used to be a buildDigest() here that fetched every feed live and ranked
// them. It has been removed: the data build and the newsletter both rank from
// the published pool through lib/publishedDigest.js, and a second ranking path
// could only ever drift from the one that ships.
import { fetchFeeds, filterObituaries } from "./rss.js";
import { lookupZip, getWeather } from "./weather.js";
import { filterStale, isLocalJunk } from "./text.js";
import { outletName } from "./sources.js";

export { getWeather };

export async function getLocalNews(zip, limit = 10) {
  const place = zip ? await lookupZip(zip) : null;
  if (!place) return { place: null, items: [] };
  const g = "hl=en-US&gl=US&ceid=US:en";
  const q = encodeURIComponent(`"${place.city}" "${place.state}"`);
  // A search for the town alone found one story a week for Beaverton, MI. Google's
  // own local section covers the surrounding region, so both run and merge.
  const urls = [
    `https://news.google.com/rss/headlines/section/geo/${encodeURIComponent(`${place.city}, ${place.state}`)}?${g}`,
    `https://news.google.com/rss/search?q=${q}&${g}`,
  ];
  // Over-fetch, then drop obituaries, anything older than a week, and listing or
  // schedule pages (MaxPreps, Realtor.com) before trimming to limit.
  const items = filterStale(filterObituaries(await fetchFeeds(urls, limit * 2)), 7)
    .filter((it) => !isLocalJunk(it, outletName(it)))
    .slice(0, limit);
  return { place, items };
}
