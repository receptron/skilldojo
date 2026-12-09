// Wide or fullwidth in Unicode's East Asian Width, plus the ambiguous marks the view draws: some terminals give them two columns.
const WIDE =
  /[ᄀ-ᅟ←-⇿■-◿⺀-〾ぁ-㏿㐀-䶿一-鿿ꀀ-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦\u{1f1e6}-\u{1f1ff}\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u;
const ZERO_WIDTH = /^[\p{Mn}\p{Me}\p{Cf}]+$/u;
const DOUBLE = 2;

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

const graphemes = (text: string): string[] => [...segmenter.segment(text)].map((part) => part.segment);

export const graphemeWidth = (grapheme: string): number => {
  if (ZERO_WIDTH.test(grapheme)) return 0;
  return WIDE.test(grapheme) || /\p{Extended_Pictographic}/u.test(grapheme) ? DOUBLE : 1;
};

export const displayWidth = (text: string): number =>
  graphemes(text).reduce((total, grapheme) => total + graphemeWidth(grapheme), 0);

type Kept = { parts: string[]; width: number; full: boolean; limit: number };

const keep = (kept: Kept, grapheme: string): Kept => {
  const width = kept.width + graphemeWidth(grapheme);
  return kept.full || width > kept.limit
    ? { ...kept, full: true }
    : { ...kept, parts: [...kept.parts, grapheme], width };
};

export const cutToWidth = (text: string, columns: number): string =>
  graphemes(text).reduce(keep, { parts: [], width: 0, full: false, limit: columns }).parts.join("");
