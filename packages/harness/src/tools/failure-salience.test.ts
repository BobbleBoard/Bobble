import { describe, expect, it } from 'vitest';
import { backgroundJobNote, failureNote, failuresIn, isEmptySearch } from './failure-salience.js';

describe('failure salience — the measured FLIP Fluids run, line for line', () => {
  it('a 404 download is an error page, not the file', () => {
    expect(failuresIn('HTTP 404, size 9 bytes\n-rw-r--r--  1 user  staff  9 flip.zip')).toEqual([
      'the download answered HTTP 404, so what was saved is an error page, not the file',
    ]);
  });

  it('unzip refusing it means nothing was extracted', () => {
    const out =
      'flip-fluids-1.8.8.zip: ASCII text, with no line terminators\n--- zip listing ---\n' +
      '  End-of-central-directory signature not found.  Either this file is not\n  a zipfile, or it constitutes one disk of a multi-part archive.';
    expect(failuresIn(out)).toEqual([
      'that file is not a zip archive, so nothing was extracted from it',
    ]);
  });

  it('Blender raising an error is one fact, not two', () => {
    const out =
      'Blender raised an error:\nTraceback (most recent call last):\n  File "x.py", line 3\nAttributeError: module has no attribute';
    expect(failuresIn(out)).toEqual(['Blender raised an error, so that code did not finish']);
  });

  it('a path with spaces is named whole, after any tool prefixes', () => {
    expect(
      failuresIn(
        'bash: line 1: cd: /Users/user/Library/Application Support/Blender/5.2: No such file or directory',
      ),
    ).toEqual(['"/Users/user/Library/Application Support/Blender/5.2" does not exist']);
  });

  it('a path that was never extracted is named', () => {
    expect(
      failuresIn('grep: flipfluids_pkg/flipfluids/operators/bake.py: No such file or directory'),
    ).toEqual(['"flipfluids_pkg/flipfluids/operators/bake.py" does not exist']);
  });

  it('the note states the facts and asks only that the next step start from them', () => {
    const note = failureNote('HTTP 404, size 9 bytes');
    expect(note).toMatch(/^\[What this output says: the download answered HTTP 404/);
    expect(note).toMatch(/did not happen/);
  });
});

describe('failure salience — never calls a success a failure', () => {
  it.each([
    ['a successful download', 'HTTP 200, size 4812331 bytes'],
    ['a listing', 'total 32\n-rw-r--r--  1 user  staff  4812331 flip.zip'],
    ['a valid zip', 'flip.zip: Zip archive data, at least v2.0 to extract'],
    [
      'prose that mentions a 404 mid-line',
      'The page says the old link now returns HTTP 404 for most users.',
    ],
    [
      'a fetched article about errors',
      '# Handling errors\nA command not found error means the binary is missing.',
    ],
    ['exit code 0', 'Command exited with code 0'],
    ['empty output', ''],
  ])('%s', (_, out) => {
    expect(failureNote(out)).toBeNull();
  });
});

describe('failure salience — other plain failures', () => {
  it('curl that cannot connect', () => {
    expect(failuresIn('curl: (6) Could not resolve host: example.invalid')).toEqual([
      'curl could not reach the server',
    ]);
  });

  it('a missing command', () => {
    expect(failuresIn('bash: line 1: flipctl: command not found')).toEqual([
      'there is no "flipctl" command on this Mac',
    ]);
  });

  it('a non-zero exit the bash tool reported', () => {
    expect(failuresIn('\n\nCommand exited with code 2')).toEqual([
      'the command exited with code 2',
    ]);
  });
});

describe('a path asked for again gets what is actually there', () => {
  it('reads every missing path in an output', async () => {
    const { missingPaths } = await import('./failure-salience.js');
    expect(
      missingPaths(
        'grep: operators/flip_bake.py: No such file or directory\nsed: /a b/x.py: No such file or directory\nls: properties/: No such file or directory',
      ),
    ).toEqual(['operators/flip_bake.py', '/a b/x.py', 'properties/']);
  });

  it("resolves relative paths against the command's last cd, with ~ and $HOME", async () => {
    const { workingDirOf } = await import('./failure-salience.js');
    const home = '/Users/user';
    expect(workingDirOf('grep x operators/a.py', '/chat', home)).toBe('/chat');
    expect(
      workingDirOf(
        'cd "$HOME/Library/Application Support/Blender/5.2/scripts/addons/flip_fluids_addon" && grep -n x operators/flip_bake.py',
        '/chat',
        home,
      ),
    ).toBe('/Users/user/Library/Application Support/Blender/5.2/scripts/addons/flip_fluids_addon');
    expect(workingDirOf('cd ~/proj && cd sub; ls', '/chat', home)).toBe('/Users/user/proj/sub');
  });

  it('names the folder and what is in it', async () => {
    const { missingAgainNote } = await import('./failure-salience.js');
    const note = missingAgainNote('operators/flip_bake.py', 3, '/x/operators', [
      'bake_operators.py',
      'add_flip_objects.py',
    ]);
    expect(note).toMatch(/asked for "operators\/flip_bake.py" 3 times/);
    expect(note).toMatch(/bake_operators.py, add_flip_objects.py\. Use one of these names/);
    expect(missingAgainNote('a/b.py', 2, '/x/a', null)).toMatch(/neither does its folder/);
  });
});

describe('failure salience — the run where Blender went away (FLIP run 8)', () => {
  it("an app that isn't open: nothing sent to it ran", () => {
    expect(
      failuresIn(
        "Blender isn't open. Open it with `open -a Blender`, give its MCP add-on a few seconds to start listening, then run this again.",
      ),
    ).toEqual([
      'Blender is not running, so nothing you sent it ran; open it again before anything else',
    ]);
  });

  it('a picture the read tool could not find is not something to describe', () => {
    expect(
      failuresIn("ENOENT: no such file or directory, access '/w/chat/ff_frame40.png'"),
    ).toEqual(['"/w/chat/ff_frame40.png" does not exist, so there is nothing there to look at']);
  });
});

describe('failure salience — a search that found nothing has answered (FLIP run 11)', () => {
  const empty = '(no output)\n\nCommand exited with code 1';
  it('grep with no match is "not there", never "did not happen"', () => {
    const note = failureNote(
      empty,
      'grep -rn "def is_blender_version_4_5_or_later" extract/flip_fluids_addon/',
    );
    expect(note).toMatch(/the search found no match/);
    expect(note).not.toMatch(/did not happen/);
    expect(isEmptySearch(empty, 'cd x && grep -c foo bar.py')).toBe(true);
    expect(isEmptySearch(empty, 'rg needle src')).toBe(true);
  });
  it('a search that is not last, a real error, or another exit code keeps the plain note', () => {
    // The pipeline's exit is the last command's: here it is not grep's.
    expect(isEmptySearch(empty, 'grep foo x | wc -l; false')).toBe(false);
    // grep exit 2 is a real error (a bad path, a bad pattern).
    expect(isEmptySearch('Command exited with code 2', 'grep foo nope/')).toBe(false);
    // A missing path is its own fact, said as before.
    const missing = 'grep: nope/: No such file or directory\n\nCommand exited with code 2';
    expect(failureNote(missing, 'grep -r foo nope/')).toMatch(/"nope\/" does not exist/);
    // Not a search at all.
    expect(failureNote(empty, 'python3 build.py')).toMatch(/did not happen/);
  });
});

describe('failure salience — the shell builtin read, handed a file (FLIP run 14)', () => {
  it('says to cat the file instead', () => {
    const out =
      "/bin/bash: line 0: read: `/tmp/ff_src/x.py': not a valid identifier\n\nCommand exited with code 1";
    expect(failureNote(out, 'read /tmp/ff_src/x.py')).toMatch(/run cat \/tmp\/ff_src\/x\.py/);
  });
});

describe('failure salience — Blender names its exception (FLIP run 16)', () => {
  it('says which exception, not just "an error"', () => {
    expect(failuresIn('Blender raised FileNotFoundError: No such file: /tmp/x.py\n\n…')).toEqual([
      'Blender raised FileNotFoundError: No such file: /tmp/x.py, so that code did not finish',
    ]);
  });
});

describe('backgroundJobNote — a server started with & that still writes here', () => {
  it('notes the starts Nanbeige tried', () => {
    for (const cmd of [
      'cd wordle-clone && python3 server.py &',
      'cd wordle-clone && python3 server.py & echo "Server PID: $!"',
      'python3 wordle-clone/server.py & disown; echo "Server started"',
    ]) {
      expect(backgroundJobNote(cmd)).toMatch(/nohup/);
    }
  });
  it('stays quiet for a redirected job, && chains and redirections', () => {
    expect(backgroundJobNote('nohup python3 server.py > server.log 2>&1 &')).toBeNull();
    expect(backgroundJobNote('python3 server.py > /tmp/s.log 2>&1 & echo $!')).toBeNull();
    expect(backgroundJobNote('npm install && npm run build')).toBeNull();
    expect(backgroundJobNote('ls 2>&1 | head')).toBeNull();
  });
});

describe('a missing image library', () => {
  it('names the crop tool this Mac has (MEASURED: three failed PIL crops, no zoom)', () => {
    const out =
      'Traceback (most recent call last):\n  File "<string>", line 2, in <module>\nModuleNotFoundError: No module named \'PIL\'\n\n\nCommand exited with code 1';
    const note = failureNote(out, "python3 -c 'from PIL import Image'") ?? '';
    expect(note).toMatch(/sips -c <height> <width> --cropOffset <y> <x>/);
    expect(note).toMatch(/Python stopped with ModuleNotFoundError/);
  });
});
