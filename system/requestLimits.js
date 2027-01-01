'use strict';

// How much one device on the home network may ask for (1.3): a broken or
// hostile one must not keep the server from the others. The owner's browser
// has no limits.

// perSecond refill a bucket of `burst` requests. A launcher asks for a few
// hundred files as it starts and while a grid of pictures is scrolled.
const RATES = Object.freeze({
  device: Object.freeze({ burst: 3000, perSecond: 300 }),
  visitor: Object.freeze({ burst: 60, perSecond: 5 }),
});
// Saves are read into memory (up to 100 MB each): under way at once.
const MAX_UPLOADS_EACH = 3;
const MAX_UPLOADS = 6;
const SMALL_BODY_BYTES = 1024 * 1024;
const MAX_KEYS = 1000;

function createRequestLimits({ now = Date.now } = {}) {
  const buckets = new Map(); // key → { left, at }
  const uploads = new Map(); // key → number
  let uploadCount = 0;

  // False: too many requests. rate: 'device' or 'visitor'.
  function take(key, rate) {
    const { burst, perSecond } = RATES[rate];
    const time = now();
    const bucket = buckets.get(key) || { left: burst, at: time };
    bucket.left = Math.min(burst, bucket.left + Math.max(0, time - bucket.at) / 1000 * perSecond);
    bucket.at = time;
    const allowed = bucket.left >= 1;
    if (allowed) bucket.left--;
    // Put back as the newest; the one not heard of for longest goes first.
    buckets.delete(key);
    buckets.set(key, bucket);
    if (buckets.size > MAX_KEYS) buckets.delete(buckets.keys().next().value);
    return allowed;
  }

  // Whether a request brings a body large enough to count. One that does not
  // say how large it is counts.
  function isUpload(req) {
    if (req.method === 'GET' || req.method === 'HEAD') return false;
    const length = req.headers['content-length'];
    if (length === undefined) return req.headers['transfer-encoding'] !== undefined;
    return !(Number(length) <= SMALL_BODY_BYTES);
  }

  // The function to call when it is over, or null when too many are under way.
  function startUpload(key) {
    const own = uploads.get(key) || 0;
    if (own >= MAX_UPLOADS_EACH || uploadCount >= MAX_UPLOADS) return null;
    uploads.set(key, own + 1);
    uploadCount++;
    let over = false;
    return () => {
      if (over) return;
      over = true;
      uploadCount--;
      const left = uploads.get(key) - 1;
      if (left > 0) uploads.set(key, left);
      else uploads.delete(key);
    };
  }

  return Object.freeze({ take, isUpload, startUpload });
}

module.exports = { createRequestLimits, RATES, MAX_UPLOADS_EACH, MAX_UPLOADS, SMALL_BODY_BYTES };
