import { describe, expect, it } from 'vitest';
import { misspeltHereNote } from './misspelt-here.js';

const CWD = '/var/folders/4h/nq1c73q107v594j4g0lq6bw00000gn/T/pd-home/Bobble/make-a-landing-page';

describe('misspeltHereNote', () => {
  it('names the measured typo: one zero dropped, under /private', () => {
    const note = misspeltHereNote(
      '/private/var/folders/4h/nq1c73q107v594j4g0lq6bw0000gn/T/pd-home/Bobble/make-a-landing-page',
      `/private${CWD}`,
    );
    expect(note).toContain("this chat's own folder with a typo");
    expect(note).toContain('drop the `cd`');
  });
  it('keeps the part inside the folder', () => {
    expect(
      misspeltHereNote(
        '/var/folders/4h/nq1c73q107v594j4g0lq6bw0000gn/T/pd-home/Bobble/make-a-landing-page/css',
        CWD,
      ),
    ).toContain('("css")');
  });
  it('is quiet for the folder itself, other folders and far-off paths', () => {
    expect(misspeltHereNote(CWD, CWD)).toBeNull();
    expect(misspeltHereNote(`${CWD}/missing.txt`, CWD)).toBeNull();
    expect(misspeltHereNote('/Users/someone/Desktop/project', CWD)).toBeNull();
  });
});
