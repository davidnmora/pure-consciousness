# pure-consciousness

Thomas Metzinger's *The Elephant and the Blind: The Experience of Pure Consciousness* (MIT Press,
2024) as a painted lake. Every chapter is an island; the reports of more than 500 meditators
hang in the air around them.

**https://davidnmora.github.io/pure-consciousness/**

- **On the water:** drift between islands. Quotes surface and dissolve; click one to hold it, or
  read the chapter: a short summary, then the full text.
- **Above:** scroll up to see the whole lake, coloured by theme.
- **Below:** scroll down to sink. There are no words here. Each meditator is a light; touch one
  and it carries you up to what they said, with their path from chapter to chapter.
- **Further down:** see for yourself.

## Credit

The book and all quoted text are by Thomas Metzinger and the participants of the Minimal
Phenomenal Experience Project, © 2024 Massachusetts Institute of Technology, and appear here with
permission. They are not covered by any license on this repository's code. The original is
[free to read as a PDF](https://thomasmetzinger.com/wp-content/uploads/2024/06/Metzinger_MIT_Press_2024-1.pdf).
Chapter summaries, key ideas and themes were written with AI for this site; they are not the
author's.

The painting technique comes from [redwoods](https://github.com/davidnmora/redwoods), which owes
it to [Wild](https://wild.as) and their [watercolor tree](https://tree.by.wild.builders/).

## Run

    nvm use && npm install
    npm run dev        # http://localhost:5199 ; /?tune adds sliders, /?view=plain is the bare text
    npm run build      # type-checks, then writes docs/, which GitHub Pages serves

The data in `data/` was made from the PDF by `scripts/extract.py` (Python with PyMuPDF). The PDF
itself is not in the repository.
