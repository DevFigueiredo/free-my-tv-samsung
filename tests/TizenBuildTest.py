#!/usr/bin/env python3
"""Tests Samsung Tizen manifest, build configuration, and packaging of the experimental Home button module."""
import os
import sys
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tizen'))
sys.path.insert(0, os.path.join(ROOT, 'tools'))

import build as tizen_build  # noqa: E402
import webapp  # noqa: E402

TIZEN_NS = '{http://tizen.org/ns/widgets}'


def assert_eq(actual, expected, msg):
    if actual != expected:
        raise AssertionError('%s: got %r, want %r' % (msg, actual, expected))


def test_default_config_and_manifest():
    # Default generic config keeps homeButton off (experimental opt-in)
    assert_eq(webapp.GENERIC.get('homeButton', False), False, 'GENERIC.homeButton default is False')

    # Default config.example.properties sets samsung_home_button=false
    with open(os.path.join(ROOT, 'config.example.properties'), encoding='utf-8') as f:
        example = f.read()
    assert 'samsung_home_button=false' in example, 'config.example.properties must default samsung_home_button=false'

    # Default manifest keeps original ID and background-support="disable"
    default_xml = tizen_build.manifest_for({'homeButton': False})
    root = ET.fromstring(default_xml)
    app = root.find(TIZEN_NS + 'application')
    setting = root.find(TIZEN_NS + 'setting')
    assert_eq(app.attrib['id'], 'FreeMyTVio.FreeMyTV', 'default app id preserved')
    assert_eq(app.attrib['package'], 'FreeMyTVio', 'default package id preserved')
    assert_eq(setting.attrib['background-support'], 'disable', 'default background-support is disable')
    assert root.find(TIZEN_NS + 'app-control') is None, 'default manifest has no app-control reload=disable'


def test_home_button_manifest():
    enabled_xml = tizen_build.manifest_for({'homeButton': True})
    root = ET.fromstring(enabled_xml)
    app = root.find(TIZEN_NS + 'application')
    setting = root.find(TIZEN_NS + 'setting')
    ctrl = root.find(TIZEN_NS + 'app-control')

    assert_eq(app.attrib['id'], 'FreeMyTVio.FreeMyTV', 'enabled manifest preserves original app id')
    assert_eq(app.attrib['package'], 'FreeMyTVio', 'enabled manifest preserves original package id')
    assert_eq(setting.attrib['background-support'], 'enable', 'enabled manifest turns background-support on')
    assert ctrl is not None, 'enabled manifest includes <tizen:app-control>'

    src = ctrl.find(TIZEN_NS + 'src')
    op = ctrl.find(TIZEN_NS + 'operation')
    assert_eq(src.attrib['name'], 'index.html', 'app-control src is index.html')
    assert_eq(src.attrib['reload'], 'disable', 'app-control sets reload="disable"')
    assert_eq(op.attrib['name'], 'http://tizen.org/appcontrol/operation/default', 'app-control operation is default')


def test_webapp_bundles_samsung_home_module():
    cfg = dict(webapp.GENERIC)
    cfg['homeButton'] = True
    files = webapp.files(cfg, 'tests/TizenBuildTest.py')
    assert 'hidden-apps.js' in files, 'hidden-apps.js must be packaged into the web app bundle'
    assert 'samsung-home.js' in files, 'samsung-home.js must be packaged into the web app bundle'
    assert 'tv.js' in files, 'tv.js must be packaged into the web app bundle'
    assert 'index.html' in files, 'index.html must be packaged into the web app bundle'
    html = files['index.html'].decode('utf-8')
    assert html.index('hidden-apps.js') < html.index('tv.js'), 'hidden-apps.js must load before tv.js'
    assert html.index('samsung-home.js') < html.index('tv.js'), 'samsung-home.js must load before tv.js'
    config_js = files['config.js'].decode('utf-8')
    assert '"homeButton": true' in config_js, 'config.js carries homeButton: true when enabled'


if __name__ == '__main__':
    test_default_config_and_manifest()
    test_home_button_manifest()
    test_webapp_bundles_samsung_home_module()
    print('TizenBuildTest: all checks passed.')
