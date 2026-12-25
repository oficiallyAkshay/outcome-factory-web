// mac/symbols.mjs: the code places of an app build, made at build time from its debug symbols.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ours, lineRows, plainName, mapText } from '../mac/symbols.mjs';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'of-symbols-')));
mkdirSync(join(root, 'mac'));
writeFileSync(join(root, 'mac', 'faults.swift'), '');

// One DWARF 5 unit (directory 0 written out) and one DWARF 4 unit (directory 0 left out: the folder swiftc ran in).
const dump = `
debug_line[0x00000000]
include_directories[  0] = "${root}/mac"
include_directories[  1] = "/"
file_names[  0]:
           name: "faults.swift"
      dir_index: 0
file_names[  1]:
           name: "<compiler-generated>"
      dir_index: 1

Address            Line   Column File   ISA Discriminator OpIndex Flags
------------------ ------ ------ ------ --- ------------- ------- -------------
0x0000000100001000    155      0      0   0             0       0  is_stmt
0x0000000100001010    157     15      0   0             0       0  is_stmt
0x0000000100001014    157      5      0   0             0       0
0x0000000100001020      0      0      1   0             0       0
0x0000000100001028    158      3      0   0             0       0  is_stmt epilogue_begin
0x0000000100001030      0      3      0   0             0       0
0x0000000100001040      0      3      0   0             0       0  is_stmt end_sequence

debug_line[0x00000100]
include_directories[  1] = "/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk/usr/include"
file_names[  1]:
           name: "faults.swift"
      dir_index: 0
       mod_time: 0x00000000
         length: 0x00000000
file_names[  2]:
           name: "stdio.h"
      dir_index: 1

Address            Line   Column File   ISA Discriminator OpIndex Flags
------------------ ------ ------ ------ --- ------------- ------- -------------
0x0000000100002000     20      0      1   0             0       0  is_stmt
0x0000000100002008     30      0      2   0             0       0  is_stmt
`;

test('only our own Swift files are named, relative to the repository root', () => {
  assert.equal(ours(join(root, 'mac', 'faults.swift'), root), 'mac/faults.swift');
  assert.equal(ours('/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk/usr/include/stdio.h', root), null);
  assert.equal(ours(join(root, 'web', 'app.js'), root), null);
});

test('the line table of both DWARF versions, with the epilogue and the end of each sequence', () => {
  const rows = lineRows(dump, root, join(root, 'mac'));
  const at = a => rows.find(r => r.at === a);
  assert.deepEqual(at(0x100001010n), { at: 0x100001010n, file: 'mac/faults.swift', line: 157, epilogue: false });
  assert.equal(at(0x100001020n).file, null, 'compiler-generated code is not ours');
  assert.equal(at(0x100001028n).epilogue, true);
  assert.equal(at(0x100001040n).file, null, 'a sequence end has no file');
  assert.equal(at(0x100002000n).file, 'mac/faults.swift', 'DWARF 4: directory 0 is the folder swiftc ran in');
  assert.equal(at(0x100002008n).file, null, 'a system header is not ours');
});

test('the map text: one row per change of place, the epilogue negative, functions by number', () => {
  const text = mapText(lineRows(dump, root, join(root, 'mac')), [{ at: 0x100001000n, name: 'AppFaults.printLastCrash' }, { at: 0x100002000n, name: null }]);
  const lines = text.trim().split('\n');
  assert.equal(lines[0], '# OFSYMBOLS 1');
  assert.deepEqual(lines.filter(l => l.startsWith('F ')), ['F mac/faults.swift']);
  assert.ok(lines.includes('R 100001010 0 157'));
  assert.ok(!lines.includes('R 100001014 0 157'), 'the same place twice in a row is one row');
  assert.ok(lines.includes('R 100001028 0 -158'), 'the epilogue is negative');
  assert.ok(lines.includes('R 100001020 -1 0'));
  assert.ok(lines.includes('S 100001000 0') && lines.includes('S 100002000 -1'));
  assert.ok(!text.includes(root), 'no absolute path in the map');
});

test('a demangled Swift name becomes a plain function name, or none', () => {
  assert.equal(plainName('static AppFaults.printLastCrash()'), 'AppFaults.printLastCrash');
  assert.equal(plainName('closure #1 in AppDelegate.applicationDidFinishLaunching(_:)'), 'AppDelegate.applicationDidFinishLaunching');
  assert.equal(plainName('generic specialization <Swift.Int> of Faults.report(_:_:_:)'), 'Faults.report');
  assert.equal(plainName('@objc AppDelegate.refresh()'), 'AppDelegate.refresh');
  assert.equal(plainName('AppDelegate.problem.getter : Problem?'), 'AppDelegate.problem.getter');
  assert.equal(plainName('specialized static AppFaults.sampleMain()'), 'AppFaults.sampleMain');
  assert.equal(plainName('_main'), 'main');
  assert.equal(plainName('{T: 1}'), null);
});
