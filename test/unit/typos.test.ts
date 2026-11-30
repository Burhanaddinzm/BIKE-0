import { describe, expect, it } from 'vitest';
import { correctWord, normalizeListing, parseListing } from '../../src/ai/ruleParser.js';
import { CORPUS } from '../../src/ai/corpus.js';

describe('typo correction', () => {
  it.each([
    ['derailer', 'derailleur'], ['derailluer', 'derailleur'], ['cassete', 'cassette'], ['casette', 'cassette'],
    ['leavers', 'levers'], ['centrelock', 'centerlock'], ['handelbar', 'handlebar'], ['sadle', 'saddle'],
    ['brkae', 'brake'], ['shifer', 'shifter'], ['hydralic', 'hydraulic'], ['suspention', 'suspension'],
  ])('%s → %s', (typo, word) => expect(correctWord(typo)).toBe(word));

  it.each([
    'level', 'liver', 'motor', 'tired', 'cable', 'clamp', 'single', 'triple', 'folding', // real words near a part word
    'deore', 'alivio', 'tourney', 'claris', 'shimano', 'kenda', 'knobby', 'presta',       // names and other words
    'fork', 'stem', 'tyre', 'brake', 'derailleur',                                      // too short, or already right
  ])('leaves %s alone', (w) => expect(correctWord(w)).toBeNull());

  it('never corrects the first letter (most typos keep it, most false corrections change it)', () => {
    expect(correctWord('motor')).toBeNull(); // rotor is one edit away
    expect(correctWord('drake')).toBeNull(); // brake is one edit away
  });

  it('records what it changed', () => {
    expect(normalizeListing('derailer rear 7speed tourney')).toEqual({
      text: 'rear derailleur 7speed tourney',
      corrections: ['derailer → derailleur', 'derailleur rear → rear derailleur'],
    });
    expect(parseListing('sram 10 spd cassete 11-36').partType).toMatchObject({ value: 'cassette', confidence: 0.75 });
  });
});

describe('trade slang', () => {
  it.each([
    ['back wheel 700c', 'rear wheel 700c'],
    ['sram x4 trigger RH 8sp', 'sram x4 trigger right 8 speed'],
    ['Claris shifter LH', 'Claris shifter left'],
    ['bsa 68mm square taper bb 113mm', 'bsa 68mm square taper bottom bracket 113mm'],
    ['bafang mid motor', 'bafang mid drive'],
    ['v brake levers', 'v-brake levers'],
    ['adjustable height seatpost 31.6', 'dropper seatpost 31.6'],
  ])('%s', (raw, text) => expect(normalizeListing(raw).text).toBe(text));

  it('keeps part numbers intact', () => {
    expect(normalizeListing('Shimano BB-UN55 68x113').text).toBe('Shimano BB-UN55 68x113');
    expect(parseListing('Shimano BB-UN55 68x113').modelCode).toBe('BB-UN55');
  });

  it('changes nothing in the golden corpus that was already right', () => {
    for (const [text] of CORPUS) {
      const { corrections } = normalizeListing(text);
      expect(corrections.filter((c) => !/derailleur|cassette|levers/i.test(c)), text).toEqual([]);
    }
  });
});
