// The shared design system for the four ECMS decks.
//
// Three Arabic rules the renders taught, on top of the pptxgenjs ones below:
//   · `charSpacing` breaks Arabic letter joining — never set it on an RTL run;
//   · Western numerals throughout, because the deck is full of version strings, HTTP codes and
//     ADR numbers that are Western anyway, and mixing the two sets in one line reads as careless;
//   · an em-dash between two Arabic words flips the run order. Use «؛» or «،».
//
// One kit, four decks (security EN/AR, lifecycle EN/AR), so a fix to a layout fixes it in all of
// them — which is the thing the first attempt did not have.
//
// Hard-won pptxgenjs rules, kept here so nobody rediscovers them:
//   · colours are hex WITHOUT the leading '#';
//   · every addText/addShape gets a FRESH options object — a shared one gets mutated;
//   · a text box needs `isTextBox: true` or the vertical centring is wrong;
//   · Arabic needs `rtlMode: true` per text run, and `align: 'right'`;
//   · it is `charSpacing`, not `letterSpacing`;
//   · never add a shape or text with w:0 or h:0 — it renders as a vertical hairline of text;
//   · leave a real gap between cards, or their shadows bleed into each other;
//   · in Arabic, an em-dash between two words flips the run order. Use «؛» or «،».

export const W = 13.333;
export const H = 7.5;

// The product's own brand scale (apps/web/src/styles.css --brand-*), so the deck and the screens
// people use are the same colour.
export const C = {
  brand: '4F46E5', // brand-600
  brandDeep: '312E81', // brand-900
  ink: '1E1B4B', // brand-950 — the dark surface
  slate900: '0F172A',
  slate800: '1E293B',
  slate700: '334155',
  slate500: '64748B',
  slate400: '94A3B8',
  slate300: 'CBD5E1',
  slate200: 'E2E8F0',
  slate100: 'F1F5F9',
  slate50: 'F8FAFC',
  white: 'FFFFFF',
  emerald: '059669',
  amber: 'D97706',
  red: 'DC2626',
};

/** Segoe UI is first in the product's real font stack and renders Arabic on every Windows machine. */
export const FONT = 'Segoe UI';

export const px = (n) => n / 96;

/**
 * One deck's writer. `rtl` flips every default alignment and sets `rtlMode` on every run, so the
 * content files never mention direction.
 */
export class Deck {
  constructor(pptx, { rtl = false } = {}) {
    this.p = pptx;
    this.rtl = rtl;
    this.slideNumber = 0;
    /** Anything that runs past the slide edge. Checked in code, because 46 renders is too many. */
    this.overflows = [];
    this.where = '';
  }

  /**
   * Roughly how tall a run of text needs to be, in inches, at this width and size.
   *
   * An estimate, deliberately pessimistic: the bounds check exists to catch text spilling out of a
   * card, and a check that is slightly too strict costs a shorter sentence, while one that is
   * slightly too loose costs a clipped word on a slide somebody is presenting.
   *
   * Arabic sets narrower per character than Latin at the same point size, so the two get different
   * widths-per-character.
   */
  textHeight(text, { w, fontSize, lineSpacing = 1.3 }) {
    const perChar = (this.rtl ? 0.52 : 0.52) * fontSize;
    const perLine = Math.max(1, Math.floor((w * 96) / perChar));
    const lines = String(text)
      .split('\n')
      .reduce((n, para) => n + Math.max(1, Math.ceil(para.length / perLine)), 0);
    return (lines * fontSize * lineSpacing) / 72;
  }

  /** Record a box and complain if it leaves the slide. Called by every helper that places one. */
  fit(what, { x, y, w, h }) {
    const bottom = y + h;
    const right = x + w;
    if (bottom > H - 0.1 || right > W + 0.01 || x < -0.01 || y < -0.01) {
      this.overflows.push(
        `${this.where} · ${what} at y=${y.toFixed(2)} h=${h.toFixed(2)} → bottom ${bottom.toFixed(2)} (limit ${(H - 0.1).toFixed(2)})`,
      );
    }
  }

  /** Mirror an x so a left-anchored layout reads right-anchored, keeping the same margins. */
  mx(x, w) {
    return this.rtl ? W - x - w : x;
  }

  get start() {
    return this.rtl ? 'right' : 'left';
  }

  get end() {
    return this.rtl ? 'left' : 'right';
  }

  /**
   * `charSpacing` is dropped in RTL: letter-spacing an Arabic run breaks the letters apart, so
   * «الصلاحيات» renders as «الصلا حيات». Latin kickers keep it; Arabic ones must not.
   */
  text(slide, content, opts) {
    const { charSpacing, ...rest } = opts;
    slide.addText(content, {
      fontFace: FONT,
      rtlMode: this.rtl,
      isTextBox: true,
      ...rest,
      ...(this.rtl || charSpacing === undefined ? {} : { charSpacing }),
    });
  }

  // ── Slide kinds ──────────────────────────────────────────────────────────

  /** The cover: dark, one rule, the title and a one-line subtitle. */
  cover({ kicker, title, subtitle, meta }) {
    const s = this.p.addSlide();
    s.background = { color: C.ink };
    s.addShape(this.p.ShapeType.rect, {
      x: 0,
      y: 0,
      w: W,
      h: 0.06,
      fill: { color: C.brand },
      line: { color: C.brand, width: 0 },
    });
    this.text(s, kicker, {
      x: this.mx(0.9, 11.5),
      y: 1.75,
      w: 11.5,
      h: 0.38,
      fontSize: 13,
      bold: true,
      color: C.brand,
      charSpacing: 2.5,
      align: this.start,
    });
    this.text(s, title, {
      x: this.mx(0.9, 11.5),
      y: 2.25,
      w: 11.5,
      h: 1.5,
      fontSize: 42,
      bold: true,
      color: C.white,
      lineSpacingMultiple: 1.05,
      align: this.start,
      valign: 'top',
    });
    this.text(s, subtitle, {
      x: this.mx(0.9, 10.2),
      y: 3.95,
      w: 10.2,
      h: 1.1,
      fontSize: 17,
      color: C.slate300,
      lineSpacingMultiple: 1.3,
      align: this.start,
      valign: 'top',
    });
    s.addShape(this.p.ShapeType.rect, {
      x: this.mx(0.9, 2.4),
      y: 5.35,
      w: 2.4,
      h: 0.06,
      fill: { color: C.brand },
      line: { color: C.brand, width: 0 },
    });
    this.text(s, meta, {
      x: this.mx(0.9, 11.5),
      y: 5.6,
      w: 11.5,
      h: 0.8,
      fontSize: 12,
      color: C.slate400,
      lineSpacingMultiple: 1.35,
      align: this.start,
      valign: 'top',
    });
    return s;
  }

  /** A divider between parts of a deck. */
  section({ number, title, blurb }) {
    const s = this.p.addSlide();
    s.background = { color: C.brandDeep };
    this.text(s, number, {
      x: this.mx(0.9, 2),
      y: 2.5,
      w: 2,
      h: 0.6,
      fontSize: 15,
      bold: true,
      color: C.brand,
      charSpacing: 2.5,
      align: this.start,
    });
    this.text(s, title, {
      x: this.mx(0.9, 11.5),
      y: 3.05,
      w: 11.5,
      h: 1.0,
      fontSize: 34,
      bold: true,
      color: C.white,
      align: this.start,
      valign: 'top',
    });
    if (blurb) {
      this.text(s, blurb, {
        x: this.mx(0.9, 9.6),
        y: 4.15,
        w: 9.6,
        h: 0.9,
        fontSize: 15,
        color: C.slate300,
        lineSpacingMultiple: 1.3,
        align: this.start,
        valign: 'top',
      });
    }
    return s;
  }

  /**
   * A content slide's frame: the title, an optional kicker above it, and the footer.
   *
   * The kicker sits ABOVE the title and the title box has room for two lines, because a title that
   * wrapped used to collide with it.
   */
  frame({ kicker, title, note }) {
    this.where = title;
    const s = this.p.addSlide();
    s.background = { color: C.white };
    this.slideNumber += 1;
    if (kicker) {
      this.text(s, kicker, {
        x: this.mx(0.75, 11.8),
        y: 0.42,
        w: 11.8,
        h: 0.3,
        fontSize: 11,
        bold: true,
        color: C.brand,
        charSpacing: 2,
        align: this.start,
      });
    }
    this.text(s, title, {
      x: this.mx(0.75, 11.8),
      y: kicker ? 0.74 : 0.6,
      w: 11.8,
      h: 0.9,
      fontSize: 27,
      bold: true,
      color: C.slate900,
      lineSpacingMultiple: 1.05,
      align: this.start,
      valign: 'top',
    });
    if (note) {
      this.text(s, note, {
        x: this.mx(0.75, 11.8),
        y: kicker ? 1.6 : 1.46,
        w: 11.8,
        h: 0.5,
        fontSize: 13.5,
        color: C.slate500,
        italic: true,
        lineSpacingMultiple: 1.25,
        align: this.start,
        valign: 'top',
      });
    }
    s.addShape(this.p.ShapeType.rect, {
      x: 0,
      y: H - 0.035,
      w: W,
      h: 0.025,
      fill: { color: C.slate200 },
      line: { color: C.slate200, width: 0 },
    });
    return s;
  }

  /** The content top edge, given whether the frame carried a kicker and a note. */
  top({ kicker, note }) {
    return (kicker ? 1.6 : 1.46) + (note ? 0.62 : 0.1);
  }

  /**
   * Cards in a grid. `gap` is never 0 — adjoining shadows bleed.
   * Each card: a tiny brand rule, a heading, and body text.
   */
  cards(slide, items, { y, cols = 3, gap = 0.3, h = 2.0, x = 0.75, w = 11.8, body = 11.5 }) {
    const cw = (w - gap * (cols - 1)) / cols;
    const rows = Math.ceil(items.length / cols);
    this.fit(`cards(${items.length})`, { x, y, w, h: rows * h + (rows - 1) * gap });
    items.forEach((item, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const cx = this.mx(x + col * (cw + gap), cw);
      const cy = y + row * (h + gap);
      slide.addShape(this.p.ShapeType.roundRect, {
        x: cx,
        y: cy,
        w: cw,
        h,
        rectRadius: 0.06,
        fill: { color: C.slate50 },
        line: { color: C.slate200, width: 0.75 },
      });
      slide.addShape(this.p.ShapeType.rect, {
        x: this.rtl ? cx + cw - 0.5 : cx,
        y: cy,
        w: 0.5,
        h: 0.05,
        fill: { color: C.brand },
        line: { color: C.brand, width: 0 },
      });
      this.text(slide, item.h, {
        x: cx + 0.22,
        y: cy + 0.2,
        w: cw - 0.44,
        h: 0.52,
        fontSize: 14.5,
        bold: true,
        color: C.slate900,
        align: this.start,
        valign: 'top',
        lineSpacingMultiple: 1.1,
      });
      // Does the body actually fit the card? The grid's outer bounds say nothing about this, and
      // a clipped sentence is the defect a reader notices first.
      const bodyW = cw - 0.44;
      const bodyH = h - 0.94;
      const needHead = this.textHeight(item.h, { w: bodyW, fontSize: 14.5, lineSpacing: 1.1 });
      const needBody = this.textHeight(item.b, { w: bodyW, fontSize: body });
      if (needBody > bodyH + 0.02 || needHead > 0.54) {
        this.overflows.push(
          `${this.where} · card "${item.h}" body needs ${needBody.toFixed(2)}in of ${bodyH.toFixed(2)}in`,
        );
      }
      this.text(slide, item.b, {
        x: cx + 0.22,
        y: cy + 0.74,
        w: bodyW,
        h: bodyH,
        fontSize: body,
        color: C.slate700,
        align: this.start,
        valign: 'top',
        lineSpacingMultiple: 1.3,
      });
    });
  }

  /** A two-column table with a brand header row. */
  table(slide, { y, head, rows, widths, h = null, fontSize = 12 }) {
    const total = widths.reduce((a, b) => a + b, 0);
    const cols = this.rtl ? [...widths].reverse() : widths;
    const header = this.rtl ? [...head].reverse() : head;
    slide.addTable(
      [
        header.map((cell) => ({
          text: cell,
          options: {
            bold: true,
            color: C.white,
            fill: { color: C.brand },
            fontSize: fontSize + 0.5,
            align: this.start,
            rtlMode: this.rtl,
          },
        })),
        ...rows.map((row, i) =>
          (this.rtl ? [...row].reverse() : row).map((cell) => ({
            text: cell,
            options: {
              color: C.slate800,
              fill: { color: i % 2 ? C.white : C.slate50 },
              fontSize,
              align: this.start,
              rtlMode: this.rtl,
            },
          })),
        ),
      ],
      {
        x: this.mx(0.75, total),
        y,
        w: total,
        colW: cols,
        ...(h === null ? {} : { rowH: h }),
        border: { type: 'solid', color: C.slate200, pt: 0.75 },
        fontFace: FONT,
        valign: 'middle',
        margin: 0.09,
      },
    );
    // A table's height is its rows'; `rowH` when given, else roughly a line and the margins.
    this.fit(`table(${rows.length} rows)`, {
      x: 0.75,
      y,
      w: total,
      h: (rows.length + 1) * (h ?? 0.4),
    });
  }

  /** The big-number row. Each tile is its own box with its own caption. */
  stats(slide, items, { y, h = 1.55 }) {
    this.fit(`stats(${items.length})`, { x: 0.75, y, w: 11.8, h });
    const gap = 0.26;
    const cw = (11.8 - gap * (items.length - 1)) / items.length;
    items.forEach((item, i) => {
      const cx = this.mx(0.75 + i * (cw + gap), cw);
      slide.addShape(this.p.ShapeType.roundRect, {
        x: cx,
        y,
        w: cw,
        h,
        rectRadius: 0.06,
        fill: { color: C.ink },
        line: { color: C.ink, width: 0 },
      });
      this.text(slide, item.v, {
        x: cx + 0.12,
        y: y + 0.2,
        w: cw - 0.24,
        h: 0.72,
        fontSize: item.v.length > 9 ? 25 : 31,
        bold: true,
        color: C.white,
        align: 'center',
        valign: 'middle',
      });
      this.text(slide, item.k, {
        x: cx + 0.12,
        y: y + 0.93,
        w: cw - 0.24,
        h: h - 1.05,
        fontSize: 10.5,
        color: C.slate300,
        align: 'center',
        valign: 'top',
        lineSpacingMultiple: 1.2,
      });
    });
  }

  /** A flow of steps, left to right (mirrored in RTL), each a rounded box with an arrow after it. */
  flow(slide, steps, { y, h = 1.15 }) {
    this.fit(`flow(${steps.length})`, { x: 0.75, y, w: 11.8, h });
    const arrow = 0.34;
    const cw = (11.8 - arrow * (steps.length - 1)) / steps.length;
    steps.forEach((step, i) => {
      const at = 0.75 + i * (cw + arrow);
      const cx = this.mx(at, cw);
      slide.addShape(this.p.ShapeType.roundRect, {
        x: cx,
        y,
        w: cw,
        h,
        rectRadius: 0.06,
        fill: { color: i === steps.length - 1 ? C.brand : C.slate100 },
        line: { color: i === steps.length - 1 ? C.brand : C.slate200, width: 0.75 },
      });
      this.text(slide, step, {
        x: cx + 0.1,
        y: y + 0.1,
        w: cw - 0.2,
        h: h - 0.2,
        fontSize: 11.5,
        bold: true,
        color: i === steps.length - 1 ? C.white : C.slate800,
        align: 'center',
        valign: 'middle',
        lineSpacingMultiple: 1.15,
      });
      if (i < steps.length - 1) {
        const ax = this.mx(at + cw, arrow);
        this.text(slide, this.rtl ? '◀' : '▶', {
          x: ax,
          y: y + h / 2 - 0.18,
          w: arrow,
          h: 0.36,
          fontSize: 12,
          color: C.slate400,
          align: 'center',
          valign: 'middle',
        });
      }
    });
  }

  /**
   * A list of labelled lines: a coloured dot, a bold label, and the rest.
   * `tone` picks the dot colour, so "shipped / conditional / not built" reads at a glance.
   */
  lines(slide, items, { y, gap = 0.1, h = 0.58, x = 0.75, w = 11.8 }) {
    this.fit(`lines(${items.length})`, { x, y, w, h: items.length * h + (items.length - 1) * gap });
    const tones = { ok: C.emerald, warn: C.amber, no: C.slate400, brand: C.brand };
    items.forEach((item, i) => {
      const ly = y + i * (h + gap);
      const lx = this.mx(x, w);
      slide.addShape(this.p.ShapeType.ellipse, {
        x: this.rtl ? lx + w - 0.17 : lx,
        y: ly + 0.19,
        w: 0.17,
        h: 0.17,
        fill: { color: tones[item.tone ?? 'brand'] },
        line: { color: tones[item.tone ?? 'brand'], width: 0 },
      });
      this.text(
        slide,
        [
          { text: item.h, options: { bold: true, color: C.slate900 } },
          {
            text: item.b ? (this.rtl ? '، ' : ' — ') + item.b : '',
            options: { color: C.slate700 },
          },
        ],
        {
          x: this.rtl ? lx : lx + 0.3,
          y: ly,
          w: w - 0.3,
          h,
          fontSize: 12.5,
          align: this.start,
          valign: 'middle',
          lineSpacingMultiple: 1.25,
        },
      );
    });
  }

  /** A pull-quote band: the one sentence a slide is really about. */
  band(slide, text, { y, h = 0.95, tone = 'ink' }) {
    this.fit('band', { x: 0.75, y, w: 11.8, h });
    const fill = tone === 'ink' ? C.ink : tone === 'amber' ? C.amber : C.brand;
    slide.addShape(this.p.ShapeType.roundRect, {
      x: this.mx(0.75, 11.8),
      y,
      w: 11.8,
      h,
      rectRadius: 0.06,
      fill: { color: fill },
      line: { color: fill, width: 0 },
    });
    this.text(slide, text, {
      x: this.mx(1.05, 11.2),
      y: y + 0.1,
      w: 11.2,
      h: h - 0.2,
      fontSize: 14,
      bold: true,
      color: C.white,
      align: this.start,
      valign: 'middle',
      lineSpacingMultiple: 1.25,
    });
  }
}
