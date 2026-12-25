// scripts/dev-page.sh unlink puts back the page the app showed before, from any folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readlinkSync, symlinkSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const script = resolve('scripts/dev-page.sh');

function setup() {
  const home = mkdtempSync(join(tmpdir(), 'dev-page-'));
  const web = join(home, 'Library/Application Support/Outcome Factory/web');
  for (const v of ['20260101000000', '20260202000000']) {
    mkdirSync(join(web, v), { recursive: true });
    writeFileSync(join(web, v, 'page.json'), `{"version":"${v}"}\n`);
  }
  // The app writes the link as a bare folder name, relative to its page folder.
  symlinkSync('20260101000000', join(web, 'current'));
  const src = join(home, 'src');
  mkdirSync(src);
  writeFileSync(join(src, 'index.html'), '<html></html>\n');
  // A no-op `defaults`, so the test never changes the real app's settings.
  const bin = join(home, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'defaults'), '#!/bin/sh\nexit 0\n');
  chmodSync(join(bin, 'defaults'), 0o755);
  const run = (...args) => execFileSync('sh', [script, ...args], {
    cwd: home, env: { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}` }, encoding: 'utf8',
  });
  return { home, web, src, run };
}

test('link then unlink from another folder puts back the page shown before', () => {
  const { home, web, src, run } = setup();
  try {
    run('link', src);
    assert.equal(readlinkSync(join(web, 'current')), join(web, 'dev'));
    run('unlink');
    assert.equal(resolve(web, readlinkSync(join(web, 'current'))), join(web, '20260101000000'));
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('unlink points at the newest installed page when the saved page is gone', () => {
  const { home, web, src, run } = setup();
  try {
    run('link', src);
    rmSync(join(web, '20260101000000'), { recursive: true });
    run('unlink');
    assert.equal(resolve(web, readlinkSync(join(web, 'current'))), join(web, '20260202000000'));
  } finally { rmSync(home, { recursive: true, force: true }); }
});

function gitIn(dir, ...a) { return execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' }); }

test('status drops a dev link whose branch is merged into main, and keeps one with newer commits', () => {
  const { home, web, src, run } = setup();
  try {
    gitIn(src, 'init', '-q', '-b', 'main');
    gitIn(src, 'add', '.'); gitIn(src, 'commit', '-q', '-m', 'base');
    gitIn(src, 'checkout', '-q', '-b', 'design');
    writeFileSync(join(src, 'index.html'), '<html>new</html>\n');
    gitIn(src, 'commit', '-qam', 'design work');
    run('link', src);
    assert.match(run('status'), /^dev:/);
    assert.equal(readlinkSync(join(web, 'current')), join(web, 'dev'));
    gitIn(src, 'branch', '-f', 'main', 'HEAD'); // main now holds every commit of the branch
    assert.match(run('status'), /^release:/);
    assert.equal(resolve(web, readlinkSync(join(web, 'current'))), join(web, '20260101000000'));
  } finally { run('unlink'); rmSync(home, { recursive: true, force: true }); }
});

test('status drops a dev link whose commits are not in main by patch but are older than main\'s work in that folder', () => {
  const { home, web, src, run } = setup();
  const at = (t, ...a) => execFileSync('git', ['-C', src, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_DATE: t, GIT_COMMITTER_DATE: t } });
  try {
    gitIn(src, 'init', '-q', '-b', 'main');
    gitIn(src, 'add', '.'); at('2026-12-01T00:00:00Z', 'commit', '-q', '-m', 'base');
    gitIn(src, 'checkout', '-q', '-b', 'design');
    writeFileSync(join(src, 'index.html'), '<html>design</html>\n');
    at('2026-12-02T00:00:00Z', 'commit', '-qam', 'design work');
    gitIn(src, 'checkout', '-q', 'main');
    writeFileSync(join(src, 'index.html'), '<html>rebuilt</html>\n');
    at('2026-12-10T00:00:00Z', 'commit', '-qam', 'rebuilt on main');
    gitIn(src, 'checkout', '-q', 'design');
    assert.notEqual(gitIn(src, 'cherry', 'main', 'HEAD').trim(), '');
    gitIn(src, 'cherry', 'main', 'HEAD');
    run('link', src);
    assert.match(run('status'), /^release:/);
    assert.equal(resolve(web, readlinkSync(join(web, 'current'))), join(web, '20260101000000'));
  } finally { run('unlink'); rmSync(home, { recursive: true, force: true }); }
});
