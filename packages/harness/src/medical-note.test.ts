import { describe, expect, it } from 'vitest';
import { MEDICAL_NOTE, MEDICAL_NOTE_KEY, medicalNoteGiven } from './medical-note.js';

describe('the medical note', () => {
  it('asks for an answer, conservatively and with sources', () => {
    expect(MEDICAL_NOTE).toContain('do not refuse');
    expect(MEDICAL_NOTE).toContain('Never invent');
    expect(MEDICAL_NOTE).toContain('web_search');
  });
  it('is given once per chat', () => {
    expect(medicalNoteGiven([{ details: { skill: 'teach' } }, {}])).toBe(false);
    expect(medicalNoteGiven([{ details: { [MEDICAL_NOTE_KEY]: true } }])).toBe(true);
  });
});
