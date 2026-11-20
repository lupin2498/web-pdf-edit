// Recognising the built-in browsers of other apps by their User-Agent
// (downloads usually get lost there, so the editor warns before charging).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inAppBrowser } from '../../src/web/inapp.js';

const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const ANDROID_WV = 'Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.134 Mobile Safari/537.36';

test('browsers inside apps are recognised by name', () => {
  for (const [ua, name] of [
    [`${IOS} Mobile/15E148 Zalo iOS/24.06.01 ZaloTheme/light ZaloLanguage/vi`, 'Zalo'],
    [`${ANDROID_WV} Zalo android/12100753 ZaloTheme/light ZaloLanguage/vi`, 'Zalo'],
    [`${IOS} Mobile/15E148 [FBAN/MessengerForiOS;FBAV/465.0.0.38.107;FBBV/611203937;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBID/phone;FBLC/vi_VN;FBOP/5]`, 'Messenger'],
    [`${ANDROID_WV} [FB_IAB/Orca-Android;FBAV/466.0.0.48.107;]`, 'Messenger'],
    [`${IOS} Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.37.103;FBBV/612345678;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBID/phone;FBLC/vi_VN;FBOP/5;FBRV/0]`, 'Facebook'],
    [`${ANDROID_WV} [FB_IAB/FB4A;FBAV/471.0.0.52.75;]`, 'Facebook'],
    [`${IOS} Mobile/15E148 Instagram 338.0.3.27.89 (iPhone14,5; iOS 17_5; vi_VN; vi; scale=3.00; 1170x2532; 611949234)`, 'Instagram'],
    [`${IOS} Mobile/15E148 musical_ly_35.2.0 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/vi Region/VN FalconTag/ABC BytedanceWebview/d8a21c6`, 'TikTok'],
    [`${ANDROID_WV} trill_350203 JsSdk/1.0 NetType/WIFI Channel/googleplay AppName/trill app_version/35.2.3 ByteLocale/vi-VN BytedanceWebview/d8a21c6`, 'TikTok'],
    [`${IOS} Mobile/15E148 Safari Line/14.9.0`, 'LINE'],
  ]) {
    assert.equal(inAppBrowser(ua, false), name, ua);
  }
});

test('web views of apps that are not known are still recognised', () => {
  // Android System WebView.
  assert.equal(inAppBrowser(ANDROID_WV, false), '');
  // A WKWebView inside an iOS app: no "Safari/" token.
  assert.equal(inAppBrowser(`${IOS} Mobile/15E148`, false), '');
  assert.equal(inAppBrowser('Mozilla/5.0 (iPad; CPU OS 16_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148', false), '');
});

test('real browsers and the installed site are not', () => {
  for (const ua of [
    `${IOS} Version/17.5 Mobile/15E148 Safari/604.1`,
    `${IOS} CriOS/126.0.6478.153 Mobile/15E148 Safari/604.1`,
    `${IOS} FxiOS/127.0 Mobile/15E148 Safari/605.1.15`,
    `${IOS} EdgiOS/126.0.2592.86 Version/17.0 Mobile/15E148 Safari/604.1`,
    'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (Android 14; Mobile; rv:127.0) Gecko/127.0 Firefox/127.0',
    'Mozilla/5.0 (Linux; Android 13; CPH2219) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36 OPR/83.0.0.0',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/126.0.0.0 Safari/537.36',
    '',
  ]) {
    assert.equal(inAppBrowser(ua, false), null, ua);
  }
  // Added to the home screen on iOS: the same User-Agent as a web view, but
  // it is the site itself.
  assert.equal(inAppBrowser(`${IOS} Mobile/15E148`, true), null);
});
