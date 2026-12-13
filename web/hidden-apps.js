/*
 * Centralized presentation-layer filter for apps hidden from Free My TV's shelf, All Apps, and picks.
 *
 * Filtering happens strictly in Free My TV's UI; Samsung system and store apps remain installed and accessible from
 * Smart Hub / TV Settings. Prefer App IDs (HIDDEN_APPS and HIDDEN_APP_ID_PATTERNS) over display names so filtering
 * stays consistent across TV languages and Tizen versions.
 *
 * Plain ES5: compatible with Tizen 2.3+ / webOS 3+ and Acorn --ecma5 checks.
 */
var HiddenApps = (function () {
  'use strict';

  var HIDDEN_APPS = [
    // Gaming HUB
    'com.samsung.tv.gaminghub',

    // e-Manual (known Samsung Tizen package IDs)
    'org.tizen.emanual',
    'EJZZ9Mr6D2.emanual',
    'LzU5yAFXeg.emanual',
    'OzNoIbpz56.emanual',
    'jPPp4KCHp4.emanual',
    'OjBS9h5ZF9.emanual',

    // TVDeviceCare
    'com.samsung.tv.devicecare',
    'lib-selfdiagframework-tv',

    // 2022.SmartTV.Pontus / Prontus TVS Lite APP
    '2022.SmartTV.Pontus',
    '2022.SmartTV.Pontus TVS Lite APP',
    '2022.SmartTV.Prontus TVS Lite APP',

    // Samsung internal Chrome/GSL app
    'gsl-chrome-app'
  ];

  // Patterns matching Samsung's rotated 10-character package prefixes across TV years/regions.
  var HIDDEN_APP_ID_PATTERNS = [
    /(?:^|\.)emanual$/i,
    /(?:^|\.)tvdevicecare$/i,
    /pontus/i,
    /prontus/i,
    /tvs[\s._-]*lite/i,
    /gsl-chrome-app/i
  ];

  // Normalized exact display-name fallbacks for unlisted package prefixes.
  var HIDDEN_APP_NAMES = [
    'e-manual',
    'emanual',
    'gaming hub',
    'tvdevicecare',
    '2022.smarttv.pontus',
    '2022.smarttv.pontus tvs lite app',
    '2022.smarttv.prontus tvs lite app',
    'gsl-chrome-app'
  ];

  function normalize(s) {
    return String(s || '').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '').toLowerCase();
  }

  function isHidden(app, extraTerms) {
    if (!app) return false;
    var rawId = String(app.id || '');
    var idNorm = normalize(rawId);
    var titleNorm = normalize(app.title || app.name || '');
    var i;

    for (i = 0; i < HIDDEN_APPS.length; i++) {
      var target = normalize(HIDDEN_APPS[i]);
      if (target && idNorm === target) return true;
    }

    for (i = 0; i < HIDDEN_APP_ID_PATTERNS.length; i++) {
      if (HIDDEN_APP_ID_PATTERNS[i].test(rawId)) return true;
    }

    for (i = 0; i < HIDDEN_APP_NAMES.length; i++) {
      if (titleNorm && titleNorm === HIDDEN_APP_NAMES[i]) return true;
    }

    if (extraTerms && extraTerms.length) {
      for (i = 0; i < extraTerms.length; i++) {
        var term = normalize(extraTerms[i]);
        if (term && (idNorm.indexOf(term) >= 0 || titleNorm.indexOf(term) >= 0)) return true;
      }
    }

    return false;
  }

  function filter(apps, extraTerms) {
    var out = [];
    if (!apps || !apps.length) return out;
    for (var i = 0; i < apps.length; i++) {
      if (!isHidden(apps[i], extraTerms)) out.push(apps[i]);
    }
    return out;
  }

  return {
    HIDDEN_APPS: HIDDEN_APPS,
    HIDDEN_APP_ID_PATTERNS: HIDDEN_APP_ID_PATTERNS,
    HIDDEN_APP_NAMES: HIDDEN_APP_NAMES,
    isHidden: isHidden,
    filter: filter
  };
})();

if (typeof window !== 'undefined') window.HiddenApps = HiddenApps;
