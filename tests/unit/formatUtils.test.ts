import { describe, expect, it } from 'vitest'
import { formatHasanat, estimateTilawatHasanat, toUrduDigits, extractDhikrCount, removeDhikrCountFromTitle } from '../../src/utils/formatUtils'

describe('hasanat formatting', () => {
  it.each([
    [0, '0'], [-10, '0'], [NaN, '0'], [Infinity, '0'], [999, '999'],
    [1000, '1K'], [1250, '1.3K'], [999950, '1M'], [1250000, '1.3M'],
    [1000000000, '1B'], [1500000000, '1.5B'],
  ])('formats %s', (value, expected) => expect(formatHasanat(value)).toBe(expected))
  it.each([
    ['', 27000], ['ایک رکوع', 5400], ['ایک پاؤ', 27000], ['آدھا پارہ', 54000],
    ['1 پارہ', 108000], ['2 پارے', 216000], ['3 پارے', 324000],
    ['۵ صفحات', 27000], ['٣ pages', 16200], ['2 juz', 216000],
    ['half juz', 54000], ['2 quarters', 54000], ['3 ruku', 16200],
    ['4 verses', 2000], ['unknown', 27000], ['0 pages', 1350],
  ])('estimates %s', (measure, expected) => expect(estimateTilawatHasanat(measure)).toBe(expected))
  it('converts and rounds Urdu digits', () => {
    expect(toUrduDigits(120.6)).toBe('۱۲۱')
    expect(toUrduDigits(0)).toBe('۰')
  })
})

describe('legacy dhikr titles', () => {
  it.each([
    ['Istighfar (150x)', '', 150], ['1st prayer', 'ذکر ۱۰۰', 100],
    ['3rd prayer', '', null], ['', 'ذکر ١٢', 12], ['0', '', null],
  ])('extracts count from %s / %s', (en, ur, expected) => {
    expect(extractDhikrCount(en, ur)).toBe(expected)
  })
  it('removes counts while preserving ordinals', () => {
    expect(removeDhikrCountFromTitle('1st Dhikr (100x)')).toBe('1st Dhikr')
    expect(removeDhikrCountFromTitle('Dhikr 150x')).toBe('Dhikr')
    expect(removeDhikrCountFromTitle('ذکر (۱۰۰)', true)).toBe('ذکر')
    expect(removeDhikrCountFromTitle('ذکر ١٠٠', true)).toBe('ذکر')
  })
})
