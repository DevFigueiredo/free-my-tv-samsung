/*
 * Centralized hidden-apps filtering (web/hidden-apps.js + web/tv.js):
 * hides E-manual, Gaming HUB, TVDeviceCare, and 2022.SmartTV.Prontus TVS Lite APP from Free My TV's app lists
 * (preferring App IDs and ID patterns, with exact display-name fallbacks), without affecting normal apps or user
 * hide_apps configuration.
 */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');

function loadHiddenApps() {
  var sandbox = {window: {}};
  var code = fs.readFileSync(path.join(__dirname, '..', 'web', 'hidden-apps.js'), 'utf8');
  vm.runInNewContext(code, sandbox, {filename: 'web/hidden-apps.js'});
  return sandbox.HiddenApps;
}

function loadSamsungTvApps(installed, config) {
  var appsOut = null;
  var window = {
    CONFIG: config || {},
    tizen: {
      application: {
        getCurrentApplication: function () { return {appInfo: {id: 'FreeMyTVio.FreeMyTV'}}; },
        getAppsInfo: function (ok) { ok(installed); },
        getAppInfo: function (id) {
          for (var i = 0; i < installed.length; i++) if (installed[i].id === id) return installed[i];
          throw new Error('not found');
        }
      }
    }
  };
  var sandbox = {
    window: window,
    navigator: {userAgent: 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 9.0) AppleWebKit/537.36', language: 'pt-BR'},
    document: {documentElement: {className: ''}, hidden: false, addEventListener: function () {}},
    localStorage: {getItem: function () { return null; }, setItem: function () {}},
    XMLHttpRequest: function () {},
    setTimeout: function () { return 0; },
    clearTimeout: function () {},
    setInterval: function () { return 1; },
    clearInterval: function () {}
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'web', 'hidden-apps.js'), 'utf8'), sandbox,
    {filename: 'web/hidden-apps.js'});
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'web', 'samsung-home.js'), 'utf8'), sandbox,
    {filename: 'web/samsung-home.js'});
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'web', 'tv.js'), 'utf8') + '\nthis.TV = TV;', sandbox,
    {filename: 'web/tv.js'});

  sandbox.TV.apps(function (list) { appsOut = list; });
  return {apps: appsOut, HiddenApps: sandbox.HiddenApps, TV: sandbox.TV};
}

var failures = 0;
function expect(actual, want, label) {
  if (actual === want) return;
  failures++;
  console.error('FAIL ' + label + ': got ' + JSON.stringify(actual) + ', want ' + JSON.stringify(want));
}

var H = loadHiddenApps();

// 1. Direct App ID matching (independent of localized UI title).
expect(H.isHidden({id: 'com.samsung.tv.gaminghub', title: 'Central de Jogos'}), true, '1a. Gaming HUB hidden by App ID');
expect(H.isHidden({id: 'org.tizen.emanual', title: 'Manual Eletronico'}), true, '1b. org.tizen.emanual hidden by App ID');
expect(H.isHidden({id: 'EJZZ9Mr6D2.emanual', title: 'Guia da TV'}), true, '1c. EJZZ9Mr6D2.emanual hidden by App ID');
expect(H.isHidden({id: 'com.samsung.tv.devicecare', title: 'Cuidados do Dispositivo'}), true, '1d. com.samsung.tv.devicecare hidden by App ID');
expect(H.isHidden({id: 'lib-selfdiagframework-tv', title: 'Diagnostico'}), true, '1e. lib-selfdiagframework-tv hidden by App ID');
expect(H.isHidden({id: '2022.SmartTV.Prontus TVS Lite APP', title: 'Prontus'}), true, '1f. Prontus literal ID hidden');
expect(H.isHidden({id: '2022.SmartTV.Pontus', title: '2022.SmartTV.Pontus'}), true, '1g. 2022.SmartTV.Pontus hidden');
expect(H.isHidden({id: 'gsl-chrome-app', title: 'gsl-chrome-app'}), true, '1h. gsl-chrome-app hidden');

// 2. Pattern-based App ID matching for rotated 10-character Samsung prefixes.
expect(H.isHidden({id: 'AbCd123456.emanual', title: 'Help'}), true, '2a. rotated *.emanual ID hidden');
expect(H.isHidden({id: 'XyZ9876543.TVDeviceCare', title: 'Maintenance'}), true, '2b. rotated *.TVDeviceCare ID hidden');
expect(H.isHidden({id: '9AbCdEfGhI.ProntusTVSLite', title: 'TVS'}), true, '2c. rotated *.ProntusTVSLite ID hidden');
expect(H.isHidden({id: '9AbCdEfGhI.PontusApp', title: '2022.SmartTV.Pontus'}), true, '2d. rotated *.PontusApp ID hidden');
expect(H.isHidden({id: 'abc123.UnknownGsl', title: 'gsl-chrome-app'}), true, '2e. fallback gsl-chrome-app name hidden');

// 3. Display-name fallbacks (case-insensitive, normalized whitespace).
expect(H.isHidden({id: 'abc123.UnknownManual', title: '  E-manual  '}), true, '3a. fallback E-manual name');
expect(H.isHidden({id: 'abc123.UnknownHub', title: 'Gaming  HUB'}), true, '3b. fallback Gaming HUB name');
expect(H.isHidden({id: 'abc123.UnknownCare', title: 'tvdevicecare'}), true, '3c. fallback TVDeviceCare name');
expect(H.isHidden({id: 'abc123.UnknownProntus', title: '2022.SmartTV.Prontus TVS Lite APP'}), true, '3d. fallback Prontus name');

// 4. Normal streaming and system apps stay visible.
var allowed = [
  {id: 'org.tizen.netflix-app', title: 'Netflix'},
  {id: 'RN1MCdNq8t.Netflix', title: 'Netflix'},
  {id: '9Ur5IzDKqV.TizenYouTube', title: 'YouTube'},
  {id: 'org.tizen.primevideo', title: 'Prime Video'},
  {id: 'org.tizen.globoplayapp', title: 'Globoplay'},
  {id: 'MCmYXNxgcu.DisneyPlus', title: 'Disney+'},
  {id: 'rJeHak5zRg.Spotify', title: 'Spotify'},
  {id: 'com.samsung.tv.SmartThingsApp', title: 'SmartThings'},
  {id: 'com.samsung.tv.aria-video', title: 'Apple TV'},
  {id: 'com.samsung.tv.store', title: 'Apps'},
  {id: 'com.samsung.tv.tvplus', title: 'Samsung TV Plus'}
];
for (var i = 0; i < allowed.length; i++) {
  expect(H.isHidden(allowed[i]), false, '4. keep normal app visible: ' + allowed[i].id);
}

// 5. Integration with web/tv.js TV.apps() on simulated Samsung Tizen 9.
var installedOnTv = [
  {id: 'com.samsung.tv.gaminghub', name: 'Gaming Hub', show: true},
  {id: 'LzU5yAFXeg.emanual', name: 'e-Manual', show: true},
  {id: 'AbC1234567.TVDeviceCare', name: 'TVDeviceCare', show: true},
  {id: 'PqR9876543.ProntusApp', name: '2022.SmartTV.Prontus TVS Lite APP', show: true},
  {id: 'org.tizen.globoplayapp', name: 'Globoplay', show: true},
  {id: '9Ur5IzDKqV.TizenYouTube', name: 'YouTube', show: true},
  {id: 'RN1MCdNq8t.Netflix', name: 'Netflix', show: true},
  {id: 'org.tizen.primevideo', name: 'Prime Video', show: true},
  {id: 'com.samsung.tv.tvplus', name: 'Samsung TV Plus', show: true}
];

var tv = loadSamsungTvApps(installedOnTv);
var ids = tv.apps.map(function (a) { return a.id; }).join(',');
expect(ids.indexOf('com.samsung.tv.gaminghub') < 0, true, '5a. TV.apps omits Gaming HUB');
expect(ids.indexOf('LzU5yAFXeg.emanual') < 0, true, '5b. TV.apps omits e-Manual');
expect(ids.indexOf('AbC1234567.TVDeviceCare') < 0, true, '5c. TV.apps omits TVDeviceCare');
expect(ids.indexOf('PqR9876543.ProntusApp') < 0, true, '5d. TV.apps omits Prontus TVS Lite');
expect(tv.apps.length, 5, '5e. TV.apps keeps the 5 legitimate streaming apps');

// Even if shelf_apps explicitly names a hidden app ID, centralized HiddenApps still filters it out.
var tvWithShelf = loadSamsungTvApps(installedOnTv, {shelfApps: ['com.samsung.tv.gaminghub', 'org.tizen.globoplayapp']});
expect(tvWithShelf.apps.some(function (a) { return a.id === 'com.samsung.tv.gaminghub'; }), false,
  '5f. hidden app does not leak back via shelf_apps');

// 6. Centralized list mutability + user hide_apps compatibility.
tv.HiddenApps.HIDDEN_APPS.push('com.samsung.tv.tvplus');
var refreshed = null;
tv.TV.apps(function (list) { refreshed = list; });
expect(refreshed.some(function (a) { return a.id === 'com.samsung.tv.tvplus'; }), false,
  '6a. adding an App ID to HiddenApps.HIDDEN_APPS hides it cleanly');
expect(H.isHidden({id: 'com.example.demo', title: 'Demo App'}, ['demo']), true,
  '6b. user hide_apps terms still work via extraTerms');

if (failures) process.exit(1);
console.log('WebHiddenAppsTest: all checks passed.');
