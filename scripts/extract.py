"""Turn the book's PDF into data/book.json, data/chapters/*.json and public/figures/*.

    python -I scripts/extract.py <book.pdf> <repo dir>

Deterministic: same PDF in, same files out. The output shape is src/model/types.ts.

The PDF is a typeset book, so structure is read off the layout. All numbers are points:
  body 9pt, flush at x=72, a new paragraph is indented to 84, line pitch 14
  report: hangs, first line at 96 starting with the meditator's number, the rest at 108 (120: a further paragraph)
  block citation: 84, set off by a gap of 20; list: a marker at 72 (or 84), the rest 12 further in, gaps of 16
  epigraphs 8pt, right-aligned, pitch 12, 24 between two; captions 8pt below "Figure N.N"
Every character carries its style and printed page until the very end (see Ch), so line joins, page
breaks and clean-up happen in one place and italics, note numbers and page references survive them.
"""

import collections, html, json, math, os, re, sys, unicodedata
import pymupdf

SOURCE = 'https://thomasmetzinger.com/wp-content/uploads/2024/06/Metzinger_MIT_Press_2024-1.pdf'
SHY = '\u00ad'
EM, STRONG, NOTE = 1, 2, 4
Ch = collections.namedtuple('Ch', 'c style page')  # one character of the book

# ---------------------------------------------------------------- reading lines off a page


class Line:
    __slots__ = ('y', 'x0', 'x1', 'size', 'sans', 'chars', 'gap', 'top', 'text')

    def __repr__(self):
        return f'<{self.chars[0].page} x{self.x0:.0f} gap{self.gap:.0f} {self.text[:60]!r}>'


def is_figure_font(font):
    return font.startswith('Univers')


def span_style(spans, i):
    s = spans[i]
    if s['size'] < 5.8 and re.fullmatch(r'[\d,–\s\u00ad]+', s['text']) and 'Serif' in s['font']:
        return NOTE
    # The fonts that only hold rare letters (ā, ṣ, Greek) do not say whether they are italic: ask the neighbour
    # they form a word with.
    if re.search(r'AN-Mediu$|NU-Mediu|^Symbol|^SymbolStdUC', s['font']):
        before, after = spans[i - 1] if i else None, spans[i + 1] if i + 1 < len(spans) else None
        if before and re.search(r'\w$', before['text'].rstrip(SHY)):
            return span_style(spans, i - 1) & ~NOTE
        if after and re.match(r'\w', after['text'].lstrip(SHY)) and not after['font'].startswith('Symbol'):
            return span_style(spans, i + 1) & ~NOTE
        return 0
    style = 0
    if re.search(r'Ita?l?$|SemiboldI|Obl', s['font']):
        style |= EM
    if 'Semibold' in s['font']:
        style |= STRONG
    return style


def read_page(page):
    """(lines in reading order without running head, footer and figure lettering, areas of the figure lettering)"""
    raw, label, art = [], page.get_label(), []
    for block in page.get_text('dict')['blocks']:
        if block['type'] == 1:
            art.append(pymupdf.Rect(block['bbox']))
        for line in block.get('lines', []):
            spans = [s for s in line['spans'] if s['text'].strip('\n')]
            if not spans or spans[0]['font'].startswith('Arial'):
                continue
            if any(is_figure_font(s['font']) for s in spans) or line['dir'] != (1.0, 0.0):
                art.append(pymupdf.Rect(line['bbox']))
                continue
            main = max(spans, key=lambda s: (round(s['size']), len(s['text'])))
            if main['origin'][1] < 60 and main['font'].startswith('StoneSans') and round(main['size']) == 8:
                continue
            raw.append((main['origin'][1], round(main['size'], 1), spans))
    raw.sort(key=lambda r: (round(r[0]), r[2][0]['bbox'][0]))
    rows = []
    for y, size, spans in raw:
        if rows and abs(rows[-1][0] - y) < 4.5:
            rows[-1][2].extend(spans)
            if size > rows[-1][1]:
                rows[-1][0], rows[-1][1] = y, size
        else:
            rows.append([y, size, list(spans)])
    lines, previous = [], None
    for y, size, spans in rows:
        spans.sort(key=lambda s: s['bbox'][0])
        # a Greek word in the glossary is drawn twice on the same spot
        spans = [s for i, s in enumerate(spans) if not any(
            t['text'] == s['text'] and abs(t['bbox'][0] - s['bbox'][0]) < 1 for t in spans[:i])]
        chars = []
        for i, s in enumerate(spans):
            style, text = span_style(spans, i), s['text'].strip('\n')
            if 'SerifStdNU' in s['font']:
                text = text.replace('G', 'o\u0364')  # the one glyph this font is used for: o with a small e above
            if s['font'].startswith('Wingdings'):
                text = text.replace('¡', '◦')
            if i and s['bbox'][0] - spans[i - 1]['bbox'][2] > 1.2 and style != NOTE:
                if chars and not chars[-1].c.isspace() and not text[:1].isspace():
                    chars.append(Ch(' ', 0, label))
            chars.extend(Ch(c, style, label) for c in text)
        line = Line()
        line.y, line.size, line.chars = y, size, chars
        line.x0, line.x1 = spans[0]['bbox'][0], max(s['bbox'][2] for s in spans)
        line.sans = all(s['font'].startswith('StoneSans') for s in spans if s['text'].strip())
        line.gap = y - previous if previous is not None else 0
        line.top = previous is None
        line.text = clean_text(chars)
        previous = y
        lines.append(line)
    # Greek labels inside a drawing are set in Symbol, not Univers
    lettering = [l for l in lines if size_of(l) == 7]
    art += [pymupdf.Rect(l.x0, l.y - 7, l.x1, l.y) for l in lettering]
    return [l for l in lines if l not in lettering], art


def size_of(line):
    return round(line.size)


# ---------------------------------------------------------------- characters → text


def join(chars, more):
    """Append a line to what came before, undoing the line break."""
    if not chars:
        return chars + more
    end = len(chars)
    while end and chars[end - 1].c in ' \u200b':
        end -= 1
    last, tail = chars[end - 1].c, ''.join(c.c for c in chars[end - 1 :])
    glued = (
        chars[-1].c == SHY  # hyphenated by the typesetter
        or last in '/—' and ' ' not in tail
        or last == '-' and ' ' not in tail
        or last.isalpha() and tail.endswith('\u200b')  # a break inside a web address
        or more[0].c == '.' and len(more) > 1 and more[1].c.isalpha() | (more[1].c == SHY)
    )
    if glued:
        return chars + more
    return chars[:end] + [Ch(' ', chars[end - 1].style & more[0].style & ~NOTE, chars[-1].page)] + more


def sub(pattern, repl, chars):
    """re.sub over characters: the replacement takes the style and page of the first character it replaces."""
    text, out, at = ''.join(c.c for c in chars), [], 0
    for m in re.finditer(pattern, text):
        out += chars[at : m.start()]
        first = chars[m.start()]
        out += [first._replace(c=c) for c in m.expand(repl)]
        at = m.end()
    return out + chars[at:]


def clean(chars):
    # hair and thin spaces only keep marks from touching (’ ”)
    chars = [c for c in chars if c.c not in (SHY, '\u200b', '\ufeff', '\u200a', '\u2009')]
    flat = []
    for c in chars:
        for d in {'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬀ': 'ff', 'ﬃ': 'ffi', 'ﬄ': 'ffl'}.get(c.c, c.c):
            flat.append(c._replace(c=d))
    chars = sub(r'[^\S\n]', ' ', flat)
    chars = sub(r'\.( ?\.){4,}', '…', chars)
    chars = sub(r'(?<=\w)\. \. ?\. ?\.', '. …', chars)
    chars = sub(r'\.( ?\.){2,3}', '…', chars)
    chars = sub(r'(?<= |\()n=(?=\d)', 'n = ', chars)
    chars = sub(r' (?=”)|(?<=…) (?=,)', '', chars)
    chars = sub(r' +', ' ', chars)
    chars = sub(r' ?(\n+) ?', r'\1', chars)
    while chars and chars[0].c.isspace():
        chars = chars[1:]
    while chars and chars[-1].c.isspace():
        chars = chars[:-1]
    return chars


def clean_text(chars):
    return unicodedata.normalize('NFC', ''.join(c.c for c in clean(chars) if c.style != NOTE)).strip()


def to_html(chars, ignore=0):
    chars = clean(chars)
    runs = []
    for c in chars:
        style = c.style if c.style == NOTE else c.style & ~ignore
        if runs and runs[-1][0] == style:
            runs[-1][1] += c.c
        else:
            runs.append([style, c.c])
    # a space or a joining mark between two runs of one style belongs to them; at the edge of a run it does not
    for i in range(1, len(runs) - 1):
        if runs[i][1].isspace() and runs[i - 1][0] == runs[i + 1][0] != NOTE:
            runs[i][0] = runs[i - 1][0]
    merged = []
    for style, text in runs:
        if merged and merged[-1][0] == style:
            merged[-1][1] += text
        else:
            merged.append([style, text])
    out = ''
    for style, text in merged:
        body = text.strip()
        lead, trail = text[: len(text) - len(text.lstrip())], text[len(text.rstrip()) :] if body else ''
        body = html.escape(unicodedata.normalize('NFC', body), quote=False)
        if style == NOTE:
            body = re.sub(r'\d+', lambda m: f'<sup data-note="{m[0]}">{m[0]}</sup>', body)
        elif body:
            if style & EM:
                body = re.sub(r'[^\n]+', r'<em>\g<0></em>', body)
            if style & STRONG:
                body = re.sub(r'[^\n]+', r'<strong>\g<0></strong>', body)
        out += lead + body + trail
    return out


def strip_html(s):
    return html.unescape(re.sub(r'<sup[^>]*>.*?</sup>|<[^>]+>', '', s))


# ---------------------------------------------------------------- lines → blocks

MARKER = re.compile(r'(•|◦|\d{1,2}\.|\([a-c]\)|Case study #\d\.)\s')


def near(x, target):
    return abs(x - target) < 1.5


class Reader:
    """Reads one chapter's lines in order. `cur` is the block that a following line may still continue."""

    def __init__(self, report):
        self.blocks, self.cur, self.pending, self.figures = [], None, [], []
        self.opening = True  # nothing but a title so far: small type is an epigraph
        self.after_float = False
        self.log = report

    def start(self, **block):
        if block['type'] not in ('figure', 'box'):
            self.flush()
            self.blocks.append(block)
            self.cur = block
        else:
            self.pending.append(block)
        return block

    def flush(self):
        """Figures and boxes float in the middle of a paragraph: they go after it."""
        for f in self.pending:
            self.blocks += f.pop('parts', None) or [f]
        self.pending = []

    def is_(self, kind):
        return self.cur is not None and self.cur['type'] == kind

    def add(self, line, paragraph=False):
        if paragraph:
            self.cur['chars'] = self.cur['chars'] + [Ch('\n', 0, line.chars[0].page)] * 2 + line.chars
        else:
            self.cur['chars'] = join(self.cur['chars'], line.chars)

    def page(self, lines):
        i = 0
        while i < len(lines):
            line = lines[i]
            if size_of(line) == 11:
                i += 1
            elif line.sans and size_of(line) == 8:
                i = self.float(lines, i)
                self.after_float = True
            elif size_of(line) == 8:
                self.small(line, lines[i - 1] if i else None)
                i += 1
            elif line.sans and near(line.x0, 72) and not MARKER.match(line.text):
                if self.is_('heading') and line.gap < 16:
                    self.add(line)
                else:
                    self.start(type='heading', chars=line.chars)
                self.opening = True
                i += 1
            else:
                line.top = line.top or self.after_float
                self.after_float = False
                self.body(line, lines[i - 1] if i else None, lines[i + 1 : i + 3])
                self.opening = False
                i += 1

    def float(self, lines, i):
        first = lines[i]
        rest = []
        i += 1
        while i < len(lines) and size_of(lines[i]) == 8 and lines[i].gap < 20:
            rest.append(lines[i])
            i += 1
        m = re.match(r'Figure (\d+)\.(\d+)$', first.text)
        if m:
            chars = first.chars
            for l in rest:
                chars = join(chars, l.chars)
            self.figures.append(self.start(type='figure', chars=chars, number=f'{m[1]}-{m[2]}', y=first.y))
            return i
        items = []
        for l in rest:
            if MARKER.match(l.text):
                items.append(l.chars)
            else:
                items[-1] = join(items[-1], l.chars)
        self.start(type='box', parts=[dict(type='para', chars=first.chars), dict(type='list', items=items)])
        return i

    def small(self, line, before):
        """Epigraphs, and verse within the text: 8pt."""
        cur = self.cur if self.is_('small') else None
        done = cur and (cur['source'] or re.search(r'\[#\d+\]$', clean_text(cur['chars'])))
        if not cur or (line.top and done) or line.gap > 21:
            self.start(type='small', chars=line.chars, source=[], epigraph=self.opening, last=line)
        elif re.match('—', line.text) and (line.gap > 12.5 or line.top or cur['source']):
            cur['source'] = join(cur['source'], line.chars)
        elif cur['source']:
            cur['source'] = join(cur['source'], line.chars)
        elif 15 < line.gap:
            self.add(line, paragraph=True)
        else:
            # The lines are ragged, so a break is only the author's own (verse, dialogue) if the next line starts
            # a sentence and its first word would have fitted.
            last, word = cur['last'], line.text.split(' ')[0]
            room = 360 - (last.x1 - last.x0) - 4.5 * len(word)
            if room > 8 and re.match(r'[“‘]?[A-Z]', word) and re.search(r'[.?!:—,\]”]$', last.text) or (
                room > 60 and not self.opening
            ):
                cur['chars'] = cur['chars'] + [Ch('\n', 0, line.chars[0].page)] + line.chars
            else:
                self.add(line)
        if self.is_('small'):
            self.cur['last'] = line

    def body(self, line, before, rest):
        x, text = line.x0, line.text
        run = []  # the lines that follow directly in the same column of text
        for l in rest:
            if size_of(l) != 9 or l.gap > 15 or l.sans:
                break
            run.append(l)
        next_x = run[0].x0 if run else None

        def flush_text(l):
            return near(l.x0, 72) and not MARKER.match(l.text)

        # An indented line is the start of a paragraph if the next line is flush, or if it is itself a whole
        # paragraph and the next line starts another.
        next_flush = bool(run) and (
            flush_text(run[0]) or (len(run) > 1 and near(run[0].x0, 84) and flush_text(run[1]) and line.x1 < 420)
        )
        apart = line.gap > 15 and not line.top

        # list items
        if (near(x, 72) or near(x, 84)) and MARKER.match(text) and (
            text[0] in '•◦' or apart or self.is_('list') or (line.top and near(next_x or 0, x + 12))
        ):
            if not self.is_('list'):
                self.start(type='list', items=[])
            self.cur['items'].append(line.chars)
            self.cur['hang'] = 84 if near(x, 72) else 96
            return
        if self.is_('list') and not apart:
            hang, items = self.cur['hang'], self.cur['items']
            if near(x, hang) and not (line.top and next_flush):
                items[-1] = join(items[-1], line.chars)
                return
            if near(x, hang + 12) and near(next_x or 0, hang):
                items[-1] = items[-1] + [Ch('\n', 0, line.chars[0].page)] * 2 + line.chars
                return

        # reports
        if near(x, 96) and re.match(r'\d{1,4} \S', text) and not (self.is_('citation') and not apart):
            self.start(type='report', chars=line.chars, person=re.match(r'\d+', text)[0])
            return
        if self.is_('report') and x > 95 and not apart:
            if not near(x, 108):
                if not near(x, 120):
                    self.log.append(f'report line at an odd indent: {line}')
                self.add(line, paragraph=near(x, 120) or near(x, 96))
            else:
                self.add(line)
            return

        # block citations
        if self.is_('citation') and not apart and x > 83 and not (line.top and next_flush):
            if near(x, 96):
                fresh = (before is not None and not line.top and near(before.x0, 84)) or near(next_x or 0, 84)
                self.add(line, paragraph=fresh)
            else:
                self.add(line)
            return
        if near(x, 84) and not next_flush and (line.gap > 19 or (line.top and near(next_x or 0, 84))):
            self.start(type='citation', chars=line.chars)
            return

        # prose
        if near(x, 72) and self.is_('para') and not apart:
            self.add(line)
            return
        if not near(x, 72) and not near(x, 84):
            self.log.append(f'body line at an odd indent: {line}')
        if near(x, 72) and line.top and not self.is_('list') and not self.is_('report') and self.cur:
            self.log.append(f'flush line at a page top after a {self.cur["type"]}: {line}')
        self.start(type='para', chars=line.chars)


# ---------------------------------------------------------------- people and quotes

REF = re.compile(r'#(\d+)')
NOT_A_PERSON = re.compile(r'(items?|[Cc]ase study|studies)( #\d+(,| and| or|, and)?)* $')


def people_in(text):
    """(offset, person) for every '#123' that is a meditator, not a questionnaire item or a case study."""
    return [(m.start(), m[1]) for m in REF.finditer(text) if not NOT_A_PERSON.search(text[: m.start()])]


def inline_quotes(chars):
    """[(person, quoted text, page)] for each “…” (#123) in a paragraph."""
    chars = [c for c in clean(chars) if c.style != NOTE]
    text, out = ''.join(c.c for c in chars), []
    for m in re.finditer(r'[(\[]([^()\[\]]*#\d+[^()\[\]]*)[)\]]', text):
        people = [p for _, p in people_in(text[: m.end()]) if _ >= m.start()]
        if not people or re.match(r'\s*(see|cf|e\.g|for|compare|as in|like)', m[1]):
            continue
        close = re.search(r'”[^“”.;:()\w]{0,4}$', text[: m.start()])
        if not close:
            continue
        depth, at = 0, close.start()
        while at >= 0:
            depth += (text[at] == '”') - (text[at] == '“')
            if depth == 0:
                break
            at -= 1
        if at < 0:
            continue
        said = text[at + 1 : close.start()].strip()
        if len(re.findall(r'\w[\w’\'-]*', said)) < 4:
            continue
        out += [(at, p, said, chars[at].page) for p in dict.fromkeys(people)]
    # the other way round: “report #2953: “…”
    for m in re.finditer(r'#(\d+)\)?: “([^“”]*(?:“[^“”]*”[^“”]*)*)”', text):
        if people_in(text[: m.end(1)])[-1:] == [(m.start(), m[1])]:
            out.append((m.start(2), m[1], m[2].strip(), chars[m.start(2)].page))
    return [q[1:] for q in sorted(out)]


# ---------------------------------------------------------------- vocabulary

STOP = set(
    """a about above after again against all almost along already also although always am among an and another any are as
at away be became because become been before being below between both but by came can cannot could did do does doing
done down during each either else even ever every few first for from further get give given go going gone had has have
having he hence her here hers herself him himself his how however i if in indeed into is it its itself just last later
least less let like many may me might more most much must my myself namely neither never no nor not nothing now of off
often on once one only onto or other others our ourselves out over own per perhaps quite rather really said same say
see seem she should simply since so some something sometimes still such than that the their theirs them themselves then
there therefore these they thing this those though through thus to together too toward towards two three under until up
upon us very was way we well were what when where whether which while who whom whose why will with within without would
yet you your yours don didn isn wasn couldn doesn won aren t s d ll re ve m chapter figure example make take come
""".split()
)


def stem(w):
    """Enough to bring plurals and verb forms together; not a real lemmatiser."""
    if len(w) < 5:
        return w
    if w.endswith('ies'):
        return w[:-3] + 'y'
    if w.endswith('sses'):
        return w[:-2]
    if w.endswith('s') and not w.endswith(('ss', 'us', 'is')):
        w = w[:-1]
    for end in ('ing', 'ed'):
        if w.endswith(end) and len(w) - len(end) >= 4 and re.search('[aeiouy]', w[: -len(end)]):
            w = w[: -len(end)]
            if w[-1] == w[-2] and w[-1] not in 'ls':
                w = w[:-1]
            break
    return w[:-1] if w.endswith('e') and len(w) > 4 else w


def vocabulary(text):
    words = re.findall(r'[^\W\d_]{2,}', text.lower())
    return collections.Counter(stem(w) for w in words if w not in STOP)


def chapters_mentioned(text):
    """Chapter ids named in the text: 'chapter 3', 'chapters 2, 3, and 5', 'chapters 3–6', 'the epilogue'."""
    out = []
    for m in re.finditer(r'\b[Cc]hapters? (\d+(?:(?:, and |, or |, | and | or |–|-| through | to )\d+)*)', text):
        numbers = re.split(r'(–|-| through | to )|, and |, or |, | and | or ', m[1])
        numbers = [n for n in numbers if n]
        for i, n in enumerate(numbers):
            if n.isdigit():
                out.append(int(n))
            elif i + 1 < len(numbers):
                out += range(int(numbers[i - 1]) + 1, int(numbers[i + 1]))
    out = [str(n) for n in out if 1 <= n <= 34]
    out += ['epilogue'] * len(re.findall(r'\b[Ee]pilogue\b', text))
    out += ['intro'] * len(re.findall(r'\b(?:in|see) the [Ii]ntroduction\b(?! (?:of|to))', text))
    return out


# ---------------------------------------------------------------- figures


def draw_figure(page, art, lines, caption_y, folder, name_stem):
    """Crop what lies between the text above and the caption below."""
    area = pymupdf.Rect()
    for r in art + [d['rect'] for d in page.get_drawings()]:
        r = pymupdf.Rect(r) & page.rect
        if r.y0 < caption_y and r.height < 560 and (r.width > 0 or r.height > 0) and r.y1 > 30:
            area = pymupdf.Rect(r) if area.is_empty else area | r
    above = max([l.y + 4 for l in lines if l.y < caption_y - 1] + [30])
    area = pymupdf.Rect(area.x0 - 5, max(area.y0 - 5, above), area.x1 + 5, min(area.y1 + 4, caption_y - 8))
    pix = page.get_pixmap(matrix=pymupdf.Matrix(2.5, 2.5), clip=area, alpha=False)
    # PNG for drawings; photographs would be far too large that way
    name, data = name_stem + '.png', pix.tobytes('png')
    for quality in (88, 80, 70, 60):
        if len(data) < 245_000:
            break
        name, data = name_stem + '.jpg', pix.tobytes('jpg', jpg_quality=quality)
    with open(os.path.join(folder, name), 'wb') as f:
        f.write(data)
    return name, len(data)


# ---------------------------------------------------------------- the back of the book


def read_notes(doc, first, last):
    """{chapter id: [{n, html}]}. Remarks printed before note 1 (about the epigraphs) get n = 0."""
    notes, chapter, note = collections.defaultdict(list), None, None
    for p in range(first, last):
        for line in read_page(doc[p])[0]:
            if size_of(line) == 11:
                continue
            if line.sans:
                m = re.fullmatch(r'Introduction|Epilogue|Chapter (\d+)', line.text)
                chapter, note = m[1] or {'I': 'intro', 'E': 'epilogue'}[line.text[0]], None
                continue
            m = re.match(r'(\d+)\. ', line.text)
            expected = max([n['n'] for n in notes[chapter]], default=0) + 1
            if m and int(m[1]) == expected and near(line.x0, 72) and (line.gap > 15 or line.top):
                note = dict(n=expected, chars=line.chars)
                notes[chapter].append(note)
            elif note is None:
                note = dict(n=0, chars=line.chars)
                notes[chapter].append(note)
            elif line.gap > 15 or (near(line.x0, 84) and note['n']):
                note['chars'] = note['chars'] + [Ch('\n', 0, '')] * 2 + line.chars
            else:
                note['chars'] = join(note['chars'], line.chars)
    return {
        c: [dict(n=n['n'], html=re.sub(r'^\d+\. ', '', to_html(n['chars'])) if n['n'] else to_html(n['chars'])) for n in ns]
        for c, ns in notes.items()
    }


def read_glossary(doc, first, last, texts):
    entries = []
    for p in range(first, last):
        for line in read_page(doc[p])[0]:
            if size_of(line) == 11:
                continue
            if line.text.startswith('•'):
                entries.append(line.chars)
            else:
                entries[-1] = join(entries[-1], line.chars)
    def loose(s):
        """The book is not consistent about accents, capitals and double letters (Samadhi/Samādhi, Turīiya/Turīya)."""
        s = unicodedata.normalize('NFD', s.lower())
        return re.sub(r'([^\W\d_])\1', r'\1', ''.join(c for c in s if not unicodedata.combining(c)))

    texts = {c: loose(t) for c, t in texts.items()}
    out = []
    for chars in entries:
        chars = sub(r'^• ?', '', clean(chars))
        text = ''.join(c.c for c in chars)
        cut = text.index(':')
        term = unicodedata.normalize('NFC', text[:cut])
        body = to_html(chars[cut + 1 :])
        names = [re.sub(r'\s*\([^)]*\)', '', term).strip()] + re.findall(r'\(([A-Z][A-Z-]+\d*)\)', term)
        names = [loose(n) for n in names]
        used = []
        for c, t in texts.items():
            if any(re.search(r'(?<!\w)' + re.escape(n) + r'(?:s|es)?(?!\w)', t) for n in names):
                used.append(c)
        if not used:
            used = list(dict.fromkeys(chapters_mentioned(strip_html(body))))
        out.append(dict(term=term, html=body, chapters=used))
    return out


# ---------------------------------------------------------------- putting it together


def main(pdf, repo):
    doc = pymupdf.open(pdf)
    toc = doc.get_toc()
    log = []
    tops = [(t, p) for level, t, p in toc if level == 1]
    where = dict(tops)
    starts = []
    for i, (title, p) in enumerate(tops):
        end = tops[i + 1][1] if i + 1 < len(tops) else doc.page_count + 1
        m = re.match(r'(\d+)\. (.*)', title)
        cid = m[1] if m else 'intro' if title.startswith('Introduction') else 'epilogue' if title.startswith('Epilogue') else None
        if cid:
            starts.append((cid, m[2] if m else title, p - 1, end - 1))
    figures = os.path.join(repo, 'public/figures')
    os.makedirs(figures, exist_ok=True)
    # Figures 11.1 and 21.1 belong to other researchers: git ignores them and the site leaves them out.
    # Delete them after running this, so that a build does not copy them into docs/.
    os.makedirs(os.path.join(repo, 'data/chapters'), exist_ok=True)
    notes = read_notes(doc, where['Notes'] - 1, where['References'] - 1)

    chapters, quotes, files, texts, people, mentions, coverage, sizes = [], [], {}, {}, {}, {}, {}, {}
    for order, (cid, title, first, last) in enumerate(starts):
        wanted = [re.sub(r'\s+', ' ', t) for level, t, p in toc if level == 2 and first < p <= last]
        reader = Reader(log)
        for p in range(first, last):
            lines, art = read_page(doc[p])
            reader.page(lines)
            for f in reader.figures:
                if 'image' not in f:
                    f['image'], size = draw_figure(doc[p], art, lines, f['y'], figures, f'figure-{f["number"]}')
                    sizes[f['image']] = size
        reader.flush()

        blocks, sections, count = [], [dict(title='', block=0)], collections.Counter()
        cited, plain = set(), []

        def add_quote(person, kind, text, page):
            count[person] += 1
            qid = f'{person}-{cid}' + (f'-{count[person]}' if count[person] > 1 else '')
            quotes.append(
                dict(id=qid, person=person, chapter=cid, section=len(sections) - 1, kind=kind, text=text, page=page)
            )
            cited.add(person)
            return qid

        def prose(chars):
            text = clean_text(chars)
            plain.append(text)
            cited.update(p for _, p in people_in(text))
            for person, said, page in inline_quotes(chars):
                add_quote(person, 'inline', unicodedata.normalize('NFC', said), page)
            return to_html(chars)

        for b in reader.blocks:
            kind = b['type']
            if kind == 'heading':
                heading = clean_text(b['chars'])
                if heading in wanted:  # the epilogue has five smaller headings that are not in the contents
                    sections.append(dict(title=heading, block=len(blocks)))
                plain.append(heading)
                blocks.append(dict(type='heading', html=to_html(b['chars'], ignore=STRONG)))
            elif kind == 'para':
                blocks.append(dict(type='para', html=prose(b['chars'])))
            elif kind == 'list':
                items = [sub(r'^• ?', '', clean(i)) for i in b['items']]
                blocks.append(dict(type='list', items=[prose(i) for i in items]))
            elif kind == 'citation':
                blocks.append(dict(type='citation', html=prose(b['chars'])))
            elif kind == 'figure':
                blocks.append(dict(type='figure', image=b['image'], caption=prose(b['chars'])))
            elif kind == 'report':
                chars = sub(r'^\d+ ?', '', clean(b['chars']))
                text = clean_text(chars)
                plain.append(text)
                cited.update(p for _, p in people_in(text))
                qid = add_quote(b['person'], 'report', text, chars[0].page)
                blocks.append(dict(type='quote', html=to_html(chars), quote=qid, person=b['person']))
            elif kind == 'small':
                m = re.search(r'\s*\[#(\d+)\]$', clean_text(b['chars']))
                if m:
                    chars = sub(r'\s*\[#\d+\]$', '', clean(b['chars']))
                    text = clean_text(chars)
                    plain.append(text)
                    qid = add_quote(m[1], 'epigraph', text, chars[0].page)
                    blocks.append(dict(type='quote', html=to_html(chars), quote=qid, person=m[1], epigraph=True))
                else:
                    block = dict(type='citation', html=prose(b['chars']))
                    if b['source']:
                        block['source'] = to_html(sub(r'^— ?', '', clean(b['source'])))
                        plain.append(strip_html(block['source']))
                    blocks.append(block)
            else:
                raise ValueError(kind)

        text = '\n'.join(plain)
        texts[cid], people[cid], mentions[cid] = text, cited, collections.Counter(chapters_mentioned(text))
        files[cid] = dict(id=cid, blocks=blocks, notes=notes.get(cid, []))
        chapters.append(
            dict(
                id=cid,
                order=order,
                title=title,
                sections=sections,
                page=doc[first].get_label(),
                pdfPage=first + 1,
                words=len(re.findall(r'\S*\w\S*', text)),
            )
        )
        coverage[cid] = (letters_out(files[cid]), letters_in(doc, first, last))
        if [s['title'] for s in sections[1:]] != wanted:
            log.append(f'{cid}: section titles differ from the table of contents: {[s["title"] for s in sections[1:]]}')

    # links between chapters
    counts = {c: vocabulary(t) for c, t in texts.items()}
    spread = collections.Counter(w for c in counts.values() for w in c)
    vectors = {}
    for c, words in counts.items():
        v = {w: (1 + math.log(n)) * math.log(len(counts) / spread[w]) for w, n in words.items() if spread[w] < len(counts)}
        size = math.sqrt(sum(x * x for x in v.values()))
        vectors[c] = {w: x / size for w, x in v.items()}
    links, ids = [], [c['id'] for c in chapters]
    for i, a in enumerate(ids):
        for b in ids[i + 1 :]:
            links.append(
                dict(
                    a=a,
                    b=b,
                    people=sorted(people[a] & people[b], key=int),
                    words=round(sum(vectors[a][w] * vectors[b][w] for w in sorted(vectors[a].keys() & vectors[b].keys())), 4),
                    mentions=mentions[a][b] + mentions[b][a],
                )
            )

    glossary = read_glossary(doc, where['Glossary of Terms'] - 1, where['Notes'] - 1, texts)
    book = dict(
        title='The Elephant and the Blind',
        subtitle='The Experience of Pure Consciousness: Philosophy, Science, and 500+ Experiential Reports',
        author='Thomas Metzinger',
        publisher='The MIT Press',
        year=2024,
        source=SOURCE,
        chapters=chapters,
        quotes=quotes,
        glossary=glossary,
        links=links,
    )
    write(os.path.join(repo, 'data/book.json'), book)
    for cid, data in files.items():
        write(os.path.join(repo, 'data/chapters', cid + '.json'), data)
    return check(book, files, coverage, people, sizes, log)


def write(path, data):
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent='\t')
        f.write('\n')


# ---------------------------------------------------------------- self-check


def letters(s):
    return collections.Counter(c for c in unicodedata.normalize('NFD', s) if c.isalpha())


def letters_in(doc, first, last):
    """Letters on the pages, by a cruder route than read_page: all but Arial, Univers, running heads and title."""
    total = collections.Counter()
    for p in range(first, last):
        for block in doc[p].get_text('dict')['blocks']:
            for line in block.get('lines', []):
                for s in line['spans']:
                    head = s['origin'][1] < 60 and round(s['size']) == 8 and 'Sans' in s['font']
                    if head or s['font'].startswith(('Arial', 'Univers', 'Wingdings')) or round(s['size']) in (7, 11):
                        continue
                    total += letters(s['text'])
    return total


def letters_out(chapter):
    total = collections.Counter()
    for b in chapter['blocks']:
        for part in [b.get('html', ''), b.get('caption', ''), b.get('source', ''), *b.get('items', [])]:
            total += letters(strip_html(part))
    return total


def check(book, files, coverage, people, sizes, log):
    bad = list(log)
    dump = json.dumps([book, files], ensure_ascii=False)
    for what in (SHY, '\u200b', 'Downloaded from', '\\t', '. . .', '\ufffd', '\u2008'):
        if what in dump:
            bad.append(f'{what!r} is in the output {dump.count(what)} times')
    kinds = collections.Counter(q['kind'] for q in book['quotes'])
    byid = {q['id']: q for q in book['quotes']}
    if len(byid) != len(book['quotes']):
        bad.append('quote ids are not unique')
    for cid, data in files.items():
        out, source = coverage[cid]
        lost, extra = source - out, out - source
        share = 100 * (1 - sum(lost.values()) / sum(source.values()))
        if share < 99.95 or sum(extra.values()) > 5:
            bad.append(f'{cid}: {share:.2f}% of letters, lost {dict(lost.most_common(6))} extra {dict(extra.most_common(6))}')
        coverage[cid] = share
        refs = [int(n) for b in data['blocks'] for n in re.findall(r'data-note="(\d+)"', json.dumps(b).replace('\\"', '"'))]
        numbers = [n['n'] for n in data['notes'] if n['n']]
        if sorted(refs) != numbers or numbers != list(range(1, len(numbers) + 1)):
            bad.append(f'{cid}: note references {refs} but notes {numbers}')
        for b in data['blocks']:
            if b['type'] == 'quote' and (b['quote'] not in byid or strip_html(b['html']) != byid[b['quote']]['text']):
                bad.append(f'{cid}: quote block {b["quote"]} does not match its quote')
            if b['type'] in ('para', 'citation', 'quote'):
                text = strip_html(b['html'])
                if re.search(r'[\w,;—-]$', text) and b['type'] != 'citation' and not b.get('epigraph'):
                    bad.append(f'{cid}: {b["type"]} ends without punctuation: …{text[-60:]!r}')
                if b['type'] == 'para' and re.match(r'[a-z]', text):
                    bad.append(f'{cid}: paragraph starts in lower case: {text[:60]!r}')
    tags = set(re.findall(r'<[^>]*>', dump)) - {'<em>', '</em>', '<strong>', '</strong>', '</sup>'}
    if any(not re.fullmatch(r'<sup data-note=\\"\d+\\">', t) for t in tags):
        bad.append(f'unexpected tags {list(tags)[:5]}')
    if max(sizes.values()) > 250_000:
        bad.append(f'large figures: {sizes}')
    blocks = collections.Counter(b['type'] for d in files.values() for b in d['blocks'])
    print(f'{len(book["chapters"])} chapters, {sum(c["words"] for c in book["chapters"])} words, blocks {dict(blocks)}')
    print(f'{len(byid)} quotes {dict(kinds)} from {len({q["person"] for q in book["quotes"]})} people; '
          f'{len(set().union(*people.values()))} people cited')
    print(f'{sum(len(d["notes"]) for d in files.values())} notes, {len(book["glossary"])} glossary terms, '
          f'{len(book["links"])} links, figures {sizes}')
    print('letters kept, lowest:', ', '.join(f'{c} {s:.2f}%' for c, s in sorted(coverage.items(), key=lambda x: x[1])[:5]))
    print(f'{len(bad)} remarks')
    for b in bad:
        print(' -', b)
    return bad


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
