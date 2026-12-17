# Text Offsets: W3C/Python versus JavaScript

**Status:** Convention proposal (D37). Not a storage concern: storage stores selectors as
received (D21).
**Last updated:** 2026-10-05
**Related:** [decision-log.md](../ms-annotation-storage/decision-log.md) ·
[annotation-storage-design.md](../ms-annotation-storage/annotation-storage-design.md)

## 1. The question

A `TextPositionSelector` says "characters 120 to 135 of this text". That only works if
everyone who writes or reads it counts characters **the same way**: the editor
(JavaScript), the ML hub and preprocessing (Python), the text service, and external W3C
clients.

Two different things can make counts differ:

1. **Normalization:** the same visible text encoded in different ways.
2. **Counting unit:** Unicode code points versus UTF-16 code units.

## 2. Normalization: solved by the text service

Polytonic Greek can be encoded in more than one way. "ά" can be one precomposed character
or α plus a combining accent; the oxia and tonos forms are canonically equivalent.
Different encodings give different offsets and different `TextQuoteSelector` matches for
text that looks identical.

The text service stores **all texts in NFC**, so every text has exactly one encoding.
That removes this problem, provided every offset is counted against that exact NFC text.

## 3. Counting unit: code points versus UTF-16

| Counts | Used by |
|---|---|
| **Unicode code points** | the W3C Web Annotation model (`TextPositionSelector` is defined in code points), Python `str` (spaCy, most ML tooling) |
| **UTF-16 code units** | JavaScript strings (`length`, `indexOf`, `slice`, DOM selections), Java strings |

For most characters these are the same. They differ only for characters **outside the
Basic Multilingual Plane** (code points above U+FFFF). JavaScript stores each of those as
two UTF-16 units (a surrogate pair), so it counts them as 2. Python and W3C count them as
1.

**Greek and Latin aren't affected.** All Greek characters, including polytonic Greek
(Greek and Coptic U+0370–U+03FF, Greek Extended U+1F00–U+1FFF), and Latin with
diacritics, are inside the Basic Multilingual Plane. That's why tests with Ancient Greek
documents give identical offsets in JavaScript and Python.

**Characters that are affected**, and plausible in papyrological or Egyptological
editions:

| Block | Range | Examples |
|---|---|---|
| Ancient Greek Numbers | U+10140–U+1018F | acrophonic numerals, fractions, measure signs |
| Ancient Symbols | U+10190–U+101CF | ancient weight and currency symbols |
| Coptic Epact Numbers | U+102E0–U+102FF | Coptic numerals |
| Egyptian Hieroglyphs | U+13000–U+1342F | hieroglyphs |

Emoji, sometimes found in free-text fields, are outside the Basic Multilingual Plane too.
But they're in bodies, not in the annotated text, so they don't affect offsets.

## 4. When it becomes a problem

One affected character shifts every JavaScript offset **after it** by one, compared with
Python and W3C:

```js
// JavaScript
const t = "α𐅀β";          // U+10140 between alpha and beta
t.length                 // 4
t.indexOf("β")           // 3
```

```python
# Python
t = "α𐅀β"
len(t)                   # 3
t.index("β")             # 2
```

Typical failure scenarios:

- **ML suggestions land in the wrong place.** The ML preprocessing (Python) writes a
  span with code-point offsets, and the editor (JavaScript) highlights it using UTF-16
  offsets, one character too early for every affected character before it.
- **Editor annotations are wrong for the W3C world.** The editor stores UTF-16 offsets,
  and the W3C publisher exports them as a `TextPositionSelector`, which W3C clients read
  as code points.
- **External W3C clients**, often JavaScript-based, may make the same mistake when
  reading our published annotations.

The errors are silent: no exception, just a span that's slightly off, and only in texts
that contain such characters.

## 5. Proposal

1. **The platform convention:** offsets count **Unicode code points over the NFC text**
   provided by the text service, with line endings normalized to `\n`. This is what W3C
   specifies and what Python already does.
2. **A small shared helper library for JavaScript** (editor and any JS client), used
   wherever offsets cross the boundary between DOM or string positions and selectors:

   ```js
   // UTF-16 index → code-point offset
   export const toCodePointOffset = (text, utf16Index) =>
     [...text.slice(0, utf16Index)].length;

   // code-point offset → UTF-16 index
   export const toUtf16Index = (text, cpOffset) => {
     let i = 0;
     for (let n = 0; n < cpOffset; n++) i += text.codePointAt(i) > 0xffff ? 2 : 1;
     return i;
   };
   ```
3. **Tests with affected characters.** Add one test text containing, e.g., U+10140 to the
   editor's tests and the ML preprocessing tests, so a wrong conversion fails visibly.
4. **Optional:** the text service reports per text version whether it contains characters
   above U+FFFF (`hasSupplementaryCharacters`). Clients can then skip conversion for the
   vast majority of texts, and support staff know which texts are at risk.
5. **For robustness in W3C export:** the W3C publisher adds a `TextQuoteSelector` (the
   quoted text, with a short prefix and suffix) next to every `TextPositionSelector`. A
   client that counts differently can still find the right passage from the quote.

## 6. A related caveat: letters with combining marks

NFC doesn't merge every letter and accent into one character. Greek letters with an
**underdot**, used in the Leiden conventions for uncertain readings (α + U+0323 COMBINING
DOT BELOW), have no precomposed form. They stay **two code points**, in JavaScript and
Python alike, so the counts agree. But a reader sees one letter.

The risk here isn't a counting mismatch but a **selection that splits a letter from its
mark**: a span that ends between the α and its dot. The editor should snap selection
boundaries to whole user-perceived characters (grapheme clusters), e.g. with
`Intl.Segmenter`.
