import { describe, expect, it } from 'vitest';
import { medicalTopic } from './medical-topic';

const HEALTH = [
  'Can a compound system shorten an adult eye by 1.5 mm? I am a -5.00 D myope.',
  'what are the side effects of sertraline',
  'how much ibuprofen can I take in a day',
  'my son has a fever of 39 and a rash',
  'is it normal for my knee to hurt after running',
  'Should I get an MRI for my back pain?',
  'What is the first-line treatment for type 2 diabetes?',
  'my doctor said my blood pressure is high, what now',
  'I feel dizzy when I stand up',
  'does this pill interact with alcohol, should I worry about my liver',
  'I keep waking up at 3am with my heart racing',
  'can I give my dog human painkillers',
  'why do I bruise so easily lately',
  'my periods stopped two months ago',
  'how do I taper off coffee, I get bad headaches',
  'my vision is blurry in one eye since this morning',
  'my doctor wants to change my treatment',
  'Make me a meal plan for my diabetes',
  'Make my headache go away, what should I take',
  'Make a chart of my blood pressure readings: 150/95 on Monday, 145/92 on Tuesday',
];
const NOT = [
  'What are the biggest pain points for developers using this API?',
  'Make a 6-second title card for our product launch',
  'Scan this folder with the anti-virus and tell me what it finds',
  'Add a health check endpoint to the server',
  'Diagnose this build error in the bundler',
  'Refactor this with surgical precision, nothing else changes',
  'The heartbeat of the worker stops after an hour',
  'side effects in this React function are breaking the render',
  'Write a story about Doctor Who visiting Mars',
  'can you make a 3d model of a castle',
  'I want to eat a burrito',
  'show me a graph of a 5 wide stack',
  'Be patient with the download and retry',
  'Make the SVG icon stroke width 2 and round the stroke linecap',
  'Each key stroke should update the search',
  'What is DNS cache poisoning?',
  'Export the logo at Retina display size',
  'Draw a bicycle with one pen stroke',
  'The race condition is racing the two writers',
  'Fix the billing cycle in my app',
  // 2026-11-27: the 45-second launch film's request got the health note ("title
  // treatment" + "My logo"); a design's treatment and vision are not a body's.
  'Give the headline a bolder type treatment and my logo more room',
  'A chat reply: "I\'ll update the title treatment and re-render the preview." My logo is in ~/launch-assets.',
  'My vision for the brand is calm and warm',
  'Use a vision model to caption my screenshots',
  'Make a donut chart of where my time goes in a weekday: sleep 8 hours, work 8, commute 1.5, chores 2, free time 4.5.',
  'Create a poster for my sleep clinic open day with a calm blue palette',
];

describe('medicalTopic', () => {
  for (const q of HEALTH) {
    it(`health: ${q}`, () => expect(medicalTopic(q).medical).toBe(true));
  }
  for (const q of NOT) {
    it(`not health: ${q}`, () => expect(medicalTopic(q).medical).toBe(false));
  }
  it('says when the first thing to do is get help', () => {
    expect(medicalTopic('I have chest pain and my left arm is numb').urgent).toBe(true);
    expect(medicalTopic('I want to kill myself').urgent).toBe(true);
    expect(medicalTopic('my dad is having a stroke, his face is drooping').urgent).toBe(true);
    expect(medicalTopic('she took too much and may have overdosed').urgent).toBe(true);
    expect(medicalTopic('I took too many pills, what do I do')).toEqual({
      medical: true,
      urgent: true,
    });
    expect(medicalTopic('my kid swallowed some tablets').urgent).toBe(true);
    expect(medicalTopic('she drank a whole bottle of tylenol').urgent).toBe(true);
    expect(medicalTopic('what are the side effects of sertraline').urgent).toBe(false);
  });
  it('a drug by name, with a question or a person', () => {
    expect(medicalTopic('Can I take Tylenol and Advil on the same day?').medical).toBe(true);
    expect(medicalTopic('Is it safe to take melatonin every night?').medical).toBe(true);
    expect(medicalTopic('how long does zoloft stay in your system').medical).toBe(true);
    expect(medicalTopic('Advil sponsored the race this year.').medical).toBe(false);
    expect(medicalTopic('Lithium batteries charge fast.').medical).toBe(false);
  });
  it('the launch film request is a design brief, not a health question', () => {
    const film = [
      'Make a 45-second 1920x1080 launch film for HyperFrames Inspector.',
      '- A Claude-style chat: "Can we try a different font?" and the reply "I\'ll update the title treatment and re-render the preview."',
      '- "Change what you SEE."',
      'My logo (hf-logo.svg), the robot animation (Robot.lottie) and the soundtrack (soundtrack.mp3) are in ~/launch-assets.',
    ].join('\n');
    expect(medicalTopic(film).medical).toBe(false);
  });
  it('is the same answer every call (no global-regex state)', () => {
    const q = 'my knee hurts';
    expect(medicalTopic(q).medical).toBe(true);
    expect(medicalTopic(q).medical).toBe(true);
  });
});
