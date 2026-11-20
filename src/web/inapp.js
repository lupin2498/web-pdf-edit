// Browsers built into other apps (the web view that opens when a link is
// tapped in Zalo, Messenger, Facebook, TikTok...). Most of them ignore a
// download made by the page, so an export would be charged and no file would
// arrive. They are recognised by their User-Agent; the editor then says so
// before anything is charged (see paywall.js).
//
// Not verified inside the real apps: the patterns come from the User-Agent
// strings these apps publish.

const APPS = [
  ['Zalo', /\bZalo\b/i],
  // Messenger before Facebook: both carry FBAN/FBAV.
  ['Messenger', /MessengerForiOS|MessengerLiteForiOS|Orca-Android|FB_IAB\/MESSENGER/i],
  ['Facebook', /\bFBAN\/|\bFBAV\/|FB_IAB\/|\bFBIOS\b|\bFB4A\b/i],
  ['Instagram', /\bInstagram\b/i],
  ['TikTok', /musical_ly|BytedanceWebview|ByteLocale|\btrill_|\bTikTok\b/i],
  ['LINE', /\bLine\/\d/i],
];

/**
 * Name of the app whose built-in browser shows the page ('Zalo',
 * 'Messenger'...), '' for a web view of an app that is not recognised, or
 * null in a normal browser.
 */
export function inAppBrowser(ua = typeof navigator !== 'undefined' ? navigator.userAgent : '', standalone = typeof navigator !== 'undefined' && navigator.standalone === true) {
  const s = String(ua || '');
  for (const [name, re] of APPS) if (re.test(s)) return name;
  // Android System WebView marks itself with "; wv)".
  if (/Android/i.test(s) && /;\s*wv\)/.test(s)) return '';
  // iOS: every real browser (Safari, Chrome, Firefox, Edge) keeps "Safari/"
  // in its User-Agent; a WKWebView inside an app does not. The site added to
  // the home screen looks the same and is not an in-app browser.
  if (/\b(iPhone|iPad|iPod)\b/.test(s) && /AppleWebKit/i.test(s) && !/Safari\//i.test(s) && !standalone) return '';
  return null;
}
