import type { QuestionType } from "@prisma/client";

/**
 * Exam Center — question import parsers.
 *
 * Dependency-free on purpose. The obvious pick for spreadsheets, SheetJS/xlsx,
 * has a history of advisories and this repo already spends effort clearing
 * Trivy findings; a CSV parser is sixty lines and a known quantity. Tutors can
 * "Save as CSV" from Excel, so nothing is actually lost.
 *
 * Every parser returns the SAME shape and never throws. A malformed row becomes
 * a row carrying its own error, because the tutor has to be able to see and fix
 * the three bad rows rather than being told the file failed.
 */

export type ParsedQuestion = {
  stem: string;
  questionType: QuestionType;
  options: unknown;
  correctAnswer: unknown;
  explanation: string | null;
  points: number;
  difficulty: "EASY" | "MEDIUM" | "HARD";
  topics: string[];
  /**
   * The shared scenario this question is asked about, if any. `key` groups the
   * questions of one import that share it; it is replaced by a real passage id
   * at commit.
   */
  passage?: ParsedPassage | null;
};

export type ParsedPassage = { key: string; title: string; body: string };

export type ParsedRow = {
  /** 1-based, and counts the header, so it matches what the tutor sees. */
  rowNumber: number;
  raw: string;
  question: Partial<ParsedQuestion>;
  errors: string[];
};

export type ImportFormat = "csv" | "paste" | "gift" | "aiken" | "paper";

// ─── CSV ─────────────────────────────────────────────────────────────────────

/**
 * RFC 4180-ish CSV reader: quoted fields, escaped quotes (""), embedded commas
 * and newlines, and CRLF.
 */
export function parseDelimited(text: string, delimiter?: string): string[][] {
  const source = text.replace(/^﻿/, ""); // strip BOM — Excel loves adding one
  const delim = delimiter ?? detectDelimiter(source);

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < source.length; i++) {
    const char = source[i];

    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === delim) {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char === "\r") {
      // handled by the \n that follows
    } else {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

/** Pick the delimiter that appears most consistently in the header line. */
function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const counts = [",", ";", "\t"].map((d) => ({
    d,
    n: firstLine.split(d).length - 1,
  }));
  counts.sort((a, b) => b.n - a.n);
  return counts[0].n > 0 ? counts[0].d : ",";
}

const TYPE_ALIASES: Record<string, QuestionType> = {
  // Keys are lowercase letters only — see normalizeType.
  mcq: "MULTIPLE_CHOICE",
  multiplechoice: "MULTIPLE_CHOICE",
  single: "MULTIPLE_CHOICE",
  choice: "MULTIPLE_CHOICE",
  truefalse: "TRUE_FALSE",
  tf: "TRUE_FALSE",
  boolean: "TRUE_FALSE",
  multiselect: "MULTI_SELECT",
  multipleanswer: "MULTI_SELECT",
  multipleresponse: "MULTI_SELECT",
  checkbox: "MULTI_SELECT",
  short: "SHORT_ANSWER",
  shortanswer: "SHORT_ANSWER",
  scenario: "ESSAY",
  essay: "ESSAY",
  longanswer: "ESSAY",
  code: "CODE",
  numeric: "NUMERIC",
  number: "NUMERIC",
  fill: "FILL_IN_BLANK",
  fillblank: "FILL_IN_BLANK",
  fillintheblank: "FILL_IN_BLANK",
  cloze: "FILL_IN_BLANK",
  matching: "MATCHING",
  match: "MATCHING",
};

/** Every type the schema actually accepts. */
const KNOWN_TYPES: QuestionType[] = [
  "MULTIPLE_CHOICE",
  "TRUE_FALSE",
  "MULTI_SELECT",
  "SHORT_ANSWER",
  "ESSAY",
  "CODE",
  "NUMERIC",
  "FILL_IN_BLANK",
  "MATCHING",
];

/**
 * Resolve a tutor's word for a question type.
 *
 * Strips every non-letter before matching, so "True/False", "Multiple-Choice"
 * and "multi select" all reduce to the same key. Returns null rather than
 * guessing when it cannot tell — an unrecognised type used to pass straight
 * through as an invalid enum value and only fail at the insert, after the
 * preview had told the tutor the row was fine.
 */
function normalizeType(value: string | undefined): QuestionType | null {
  if (!value?.trim()) return "MULTIPLE_CHOICE";

  const raw = value.trim().toUpperCase().replace(/[^A-Z]/g, "_").replace(/_+/g, "_");
  if (KNOWN_TYPES.includes(raw as QuestionType)) return raw as QuestionType;

  const key = value.trim().toLowerCase().replace(/[^a-z]/g, "");
  if (TYPE_ALIASES[key]) return TYPE_ALIASES[key];

  // Compound labels: "Short Answer / Scenario", "Essay or Code". Tried only
  // after the whole string, so "True/False" still resolves as one type rather
  // than being split into "True" and "False".
  const parts = value.split(/[\/,;]| or | and |&/i);
  if (parts.length > 1) {
    for (const part of parts) {
      const resolved = normalizeType(part);
      if (resolved) return resolved;
    }
  }

  return null;
}

function normalizeDifficulty(value: string | undefined): "EASY" | "MEDIUM" | "HARD" {
  const v = value?.trim().toLowerCase();
  if (v === "easy" || v === "1") return "EASY";
  if (v === "hard" || v === "3") return "HARD";
  return "MEDIUM";
}

/** Split a multi-value cell on | or ; or newline — whichever the tutor used. */
function splitList(value: string | undefined): string[] {
  if (!value?.trim()) return [];
  const sep = value.includes("|") ? "|" : value.includes("\n") ? "\n" : ";";
  return value
    .split(sep)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** "A" / "a" / "1" -> index, for sheets that mark the answer by letter. */
function letterToIndex(token: string): number | null {
  const t = token.trim();
  if (/^[A-Za-z]$/.test(t)) return t.toUpperCase().charCodeAt(0) - 65;
  if (/^\d+$/.test(t)) return Number(t) - 1;
  return null;
}

const HEADER_ALIASES: Record<string, string> = {
  question: "question",
  stem: "question",
  prompt: "question",
  text: "question",
  questiontext: "question",
  type: "type",
  questiontype: "type",
  kind: "type",
  options: "options",
  choices: "options",
  answers: "options",
  correct: "correct",
  correctanswer: "correct",
  answer: "correct",
  key: "correct",
  // Names seen on real tutor exports. A master paper often carries both a terse
  // marking column ("C", "T") and a prose one ("C — A03: Injection"); the terse
  // one is the machine-readable answer, so only that is mapped. The prose column
  // is left alone rather than mangled into a correct answer that matches nothing.
  quickanswer: "correct",
  answerkey: "correct",
  correctoption: "correct",
  ans: "correct",
  solution: "correct",
  markingkey: "correct",
  explanation: "explanation",
  rationale: "explanation",
  feedback: "explanation",
  points: "points",
  marks: "points",
  score: "points",
  difficulty: "difficulty",
  level: "difficulty",
  topics: "topics",
  topic: "topics",
  tags: "topics",
  section: "topics",
  category: "topics",
  unit: "topics",
};

function canonicalHeader(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/[\s_-]/g, "");
  if (HEADER_ALIASES[key]) return HEADER_ALIASES[key];
  // option1..optionN / optiona..optionz / a..d
  const m = key.match(/^option([0-9]+|[a-z])$/);
  if (m) return `option:${m[1]}`;
  return key;
}

/**
 * Turn CSV rows into questions.
 *
 * Accommodates both shapes tutors actually have: one `options` column with
 * pipe-separated values, or separate `option1..optionN` / `optionA..` columns.
 */
export function parseCsvQuestions(text: string): ParsedRow[] {
  const rows = parseDelimited(text);
  if (rows.length === 0) return [];

  const headers = rows[0].map(canonicalHeader);
  const optionCols = headers
    .map((h, i) => ({ h, i }))
    .filter((x) => x.h.startsWith("option:"))
    .map((x) => x.i);

  const out: ParsedRow[] = [];

  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r];
    const get = (name: string) => {
      const idx = headers.indexOf(name);
      return idx >= 0 ? (cells[idx] ?? "").trim() : "";
    };

    const errors: string[] = [];
    const stem = get("question");
    if (!stem) errors.push("No question text");

    const rawType = get("type");
    const questionType = normalizeType(rawType);
    if (!questionType) {
      errors.push(`"${rawType}" is not a question type we recognise`);
    }

    let options: string[] = splitList(get("options"));
    if (options.length === 0 && optionCols.length > 0) {
      options = optionCols.map((i) => (cells[i] ?? "").trim()).filter(Boolean);
    }

    const correctRaw = get("correct");
    let correctAnswer: unknown = correctRaw;

    if (questionType === "TRUE_FALSE") {
      const v = correctRaw.toLowerCase();
      if (!v) errors.push("No correct answer");
      correctAnswer = v === "true" || v === "t" || v === "yes" || v === "1";
    } else if (questionType === "MULTI_SELECT") {
      const tokens = splitList(correctRaw).length
        ? splitList(correctRaw)
        : correctRaw.split(",").map((s) => s.trim()).filter(Boolean);
      correctAnswer = tokens.map((tok) => {
        const idx = letterToIndex(tok);
        return idx !== null && options[idx] !== undefined ? options[idx] : tok;
      });
      if ((correctAnswer as string[]).length === 0) errors.push("No correct answer");
    } else if (questionType === "NUMERIC") {
      const n = Number(correctRaw);
      if (!Number.isFinite(n)) errors.push(`"${correctRaw}" is not a number`);
      correctAnswer = n;
    } else if (questionType === "FILL_IN_BLANK") {
      const accepted = splitList(correctRaw).length
        ? splitList(correctRaw)
        : correctRaw.split(",").map((s) => s.trim()).filter(Boolean);
      if (accepted.length === 0) errors.push("No accepted answers");
      correctAnswer = accepted;
    } else if (questionType === "MULTIPLE_CHOICE") {
      if (!correctRaw) {
        errors.push("No correct answer");
      } else {
        // Accept the option text, or a letter/number pointing at it.
        const idx = letterToIndex(correctRaw);
        if (idx !== null && options[idx] !== undefined) {
          correctAnswer = options[idx];
        } else if (
          options.length > 0 &&
          !options.some((o) => o.toLowerCase() === correctRaw.toLowerCase())
        ) {
          errors.push(`Correct answer "${correctRaw}" is not one of the options`);
        }
      }
      if (options.length < 2) errors.push("Needs at least two options");
    }

    const pointsRaw = get("points");
    const points = pointsRaw ? Number(pointsRaw) : 1;
    if (pointsRaw && !Number.isFinite(points)) {
      errors.push(`"${pointsRaw}" is not a valid mark`);
    }

    out.push({
      rowNumber: r + 1,
      raw: cells.join(" | "),
      question: {
        stem,
        questionType: questionType ?? undefined,
        options: options.length > 0 ? options : null,
        correctAnswer,
        explanation: get("explanation") || null,
        points: Number.isFinite(points) ? points : 1,
        difficulty: normalizeDifficulty(get("difficulty")),
        topics: splitList(get("topics")),
      },
      errors,
    });
  }

  return out;
}

// ─── Aiken ───────────────────────────────────────────────────────────────────

/**
 * Aiken:
 *
 *   What is 2 + 2?
 *   A. Three
 *   B. Four
 *   ANSWER: B
 */
export function parseAiken(text: string): ParsedRow[] {
  const lines = text.split(/\r?\n/);
  const out: ParsedRow[] = [];

  let stem = "";
  let options: string[] = [];
  let startLine = 1;

  const flush = (answerLine: string | null, lineNo: number) => {
    if (!stem && options.length === 0) return;

    const errors: string[] = [];
    if (!stem) errors.push("No question text");
    if (options.length < 2) errors.push("Needs at least two options");

    let correct: unknown = null;
    if (!answerLine) {
      errors.push("No ANSWER line");
    } else {
      const token = answerLine.replace(/^ANSWER:/i, "").trim();
      const idx = letterToIndex(token);
      if (idx === null || options[idx] === undefined) {
        errors.push(`ANSWER "${token}" does not match any option`);
      } else {
        correct = options[idx];
      }
    }

    out.push({
      rowNumber: startLine,
      raw: [stem, ...options, answerLine ?? ""].join(" / "),
      question: {
        stem,
        questionType: "MULTIPLE_CHOICE",
        options: [...options],
        correctAnswer: correct,
        explanation: null,
        points: 1,
        difficulty: "MEDIUM",
        topics: [],
      },
      errors,
    });

    stem = "";
    options = [];
    startLine = lineNo + 1;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (/^ANSWER:/i.test(line)) {
      flush(line, i);
      continue;
    }

    const option = line.match(/^([A-Za-z])[.)]\s+(.*)$/);
    if (option && stem) {
      options.push(option[2].trim());
      continue;
    }

    if (!stem) {
      stem = line;
      startLine = i + 1;
    } else if (options.length === 0) {
      stem += ` ${line}`;
    }
  }
  flush(null, lines.length);

  return out.filter((r) => r.question.stem || r.errors.length > 0);
}

// ─── GIFT ────────────────────────────────────────────────────────────────────

/**
 * Moodle GIFT, the common subset:
 *
 *   ::Title:: Stem { =Right ~Wrong ~Wrong }
 *   Stem {T}
 *   Stem {#42:0.5}
 *   Stem {=one =uno}
 */
export function parseGift(text: string): ParsedRow[] {
  const blocks = text
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter((b) => b && !b.startsWith("//"));

  return blocks.map((block, i) => {
    const errors: string[] = [];
    const withoutTitle = block.replace(/^::[^:]*::/, "").trim();
    const open = withoutTitle.indexOf("{");
    const close = withoutTitle.lastIndexOf("}");

    if (open === -1 || close === -1 || close < open) {
      return {
        rowNumber: i + 1,
        raw: block,
        question: { stem: withoutTitle },
        errors: ["Missing the { } answer block"],
      };
    }

    const stem = withoutTitle.slice(0, open).trim();
    const body = withoutTitle.slice(open + 1, close).trim();

    if (!stem) errors.push("No question text");

    let questionType: QuestionType = "MULTIPLE_CHOICE";
    let options: string[] | null = null;
    let correctAnswer: unknown = null;

    if (/^(T|TRUE|F|FALSE)$/i.test(body)) {
      questionType = "TRUE_FALSE";
      correctAnswer = /^(T|TRUE)$/i.test(body);
    } else if (body.startsWith("#")) {
      questionType = "NUMERIC";
      const spec = body.slice(1).trim();
      const [value, tolerance] = spec.split(":").map((s) => Number(s.trim()));
      if (!Number.isFinite(value)) {
        errors.push(`"${spec}" is not a number`);
      }
      correctAnswer = Number.isFinite(tolerance) ? { value, tolerance } : value;
    } else {
      // = correct, ~ wrong. Only "=" answers and no "~" means short answer.
      const tokens = body.match(/[=~][^=~]*/g) ?? [];
      const rights: string[] = [];
      const wrongs: string[] = [];

      for (const token of tokens) {
        // Strip any %50% weighting and #feedback GIFT allows.
        const value = token
          .slice(1)
          .replace(/^%-?\d+%/, "")
          .split("#")[0]
          .trim();
        if (!value) continue;
        if (token.startsWith("=")) rights.push(value);
        else wrongs.push(value);
      }

      if (rights.length === 0) {
        errors.push("No correct answer marked with =");
      }

      if (wrongs.length === 0) {
        questionType = "FILL_IN_BLANK";
        correctAnswer = rights;
      } else {
        questionType = "MULTIPLE_CHOICE";
        options = [...rights, ...wrongs];
        correctAnswer = rights[0] ?? null;
        if (options.length < 2) errors.push("Needs at least two options");
      }
    }

    return {
      rowNumber: i + 1,
      raw: block,
      question: {
        stem,
        questionType,
        options,
        correctAnswer,
        explanation: null,
        points: 1,
        difficulty: "MEDIUM" as const,
        topics: [],
      },
      errors,
    };
  });
}

// ─── Paper ───────────────────────────────────────────────────────────────────

/**
 * The "paper" format: an exam written the way tutors already write one.
 * A superset of Aiken, so every Aiken file is also a valid paper.
 *
 *   # Section A: Multiple choice          -> topic tag
 *   ## The OSI Model                      -> topic tag
 *
 *   4. ARP spoofing targets which layer?  (the number is optional)
 *   A. Layer 3
 *   B. Layer 2
 *   ANSWER: B
 *   EXPLANATION: ARP maps IP to MAC on the local segment.   (optional)
 *   POINTS: 2                                               (optional)
 *
 *   === SCENARIO: PayLink Africa
 *   Markdown body. ```fenced``` code keeps its layout.
 *   === QUESTIONS
 *   58. Which hosts may you test?
 *   ...
 *   === END SCENARIO                      (optional; a heading also ends it)
 *
 * Lines starting with // are comments.
 *
 * Stems and options are markdown. Inside a ``` fence nothing is interpreted,
 * so a line like "A. foo" in a log is never mistaken for an option.
 */
const DIRECTIVE = /^(ANSWER|EXPLANATION|POINTS|MARKS|TYPE|DIFFICULTY):\s*(.*)$/i;
const OPTION_LINE = /^\(?([A-Za-z])[.)]\s+(.*)$/;
const SCENARIO_START = /^===\s*(?:SCENARIO|PASSAGE|CASE\s*STUDY)\b\s*:?\s*(.*)$/i;
const SCENARIO_QUESTIONS = /^===\s*QUESTIONS\s*$/i;
const SCENARIO_END = /^===\s*END(?:\s+(?:SCENARIO|PASSAGE|CASE\s*STUDY))?\s*$/i;

export function parsePaper(text: string): ParsedRow[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const out: ParsedRow[] = [];

  let section = "";
  let topic = "";
  let passage: ParsedPassage | null = null;
  let passageCount = 0;
  /** Collecting a scenario body until "=== QUESTIONS". */
  let inPassageBody = false;
  let passageTitle = "";
  let passageLines: string[] = [];

  type Draft = {
    startLine: number;
    stemLines: string[];
    options: string[];
    answer: string | null;
    explanation: string | null;
    points: string | null;
    type: string | null;
    difficulty: string | null;
    rawLines: string[];
  };
  let q: Draft | null = null;
  let inFence = false;

  const newDraft = (lineNo: number): Draft => ({
    startLine: lineNo,
    stemLines: [],
    options: [],
    answer: null,
    explanation: null,
    points: null,
    type: null,
    difficulty: null,
    rawLines: [],
  });

  const flush = () => {
    if (!q) return;
    const d = q;
    q = null;
    inFence = false;

    const stem = trimBlankLines(d.stemLines)
      .join("\n")
      .replace(/^\s*(?:Q(?:uestion)?\s*)?\d+[.):]\s+/i, "")
      .trim();
    if (!stem && d.options.length === 0 && !d.answer) return;

    const errors: string[] = [];
    if (!stem) errors.push("No question text");

    const declared = d.type ? normalizeType(d.type) : null;
    if (d.type && !declared) errors.push(`"${d.type}" is not a question type we recognise`);

    const options = d.options.map((o) => o.trim()).filter(Boolean);
    let questionType: QuestionType = declared ?? "MULTIPLE_CHOICE";
    let correctAnswer: unknown = null;
    const answer = d.answer?.trim() ?? "";

    if (!declared && options.length === 0 && /^(true|false|t|f)$/i.test(answer)) {
      questionType = "TRUE_FALSE";
    }

    if (!answer && questionType !== "ESSAY" && questionType !== "SHORT_ANSWER" && questionType !== "CODE") {
      errors.push("No ANSWER line");
    } else if (questionType === "TRUE_FALSE") {
      correctAnswer = /^(true|t|yes|1)$/i.test(answer);
    } else if (questionType === "MULTI_SELECT" || (!declared && /^[A-Za-z](\s*[,;|]\s*[A-Za-z])+$/.test(answer))) {
      questionType = "MULTI_SELECT";
      const picks = answer.split(/[,;|]/).map((t) => t.trim()).filter(Boolean);
      const resolved: string[] = [];
      for (const pick of picks) {
        const idx = letterToIndex(pick);
        if (idx === null || options[idx] === undefined) {
          errors.push(`ANSWER "${pick}" does not match any option`);
        } else {
          resolved.push(options[idx]);
        }
      }
      correctAnswer = resolved;
    } else if (questionType === "MULTIPLE_CHOICE") {
      const idx = letterToIndex(answer);
      if (idx === null || options[idx] === undefined) {
        errors.push(`ANSWER "${answer}" does not match any option`);
      } else {
        correctAnswer = options[idx];
      }
    } else if (questionType === "NUMERIC") {
      const n = Number(answer);
      if (!Number.isFinite(n)) errors.push(`"${answer}" is not a number`);
      correctAnswer = n;
    } else if (questionType === "FILL_IN_BLANK") {
      correctAnswer = answer.split(/[|;]/).map((s) => s.trim()).filter(Boolean);
    } else {
      // Essay, short answer, code: marked by hand. Any ANSWER text is a model
      // answer for the marker, so it travels as the explanation.
      correctAnswer = {};
      if (answer && !d.explanation) d.explanation = `Model answer: ${answer}`;
    }

    if ((questionType === "MULTIPLE_CHOICE" || questionType === "MULTI_SELECT") && options.length < 2) {
      errors.push("Needs at least two options");
    }

    const points = d.points ? Number(d.points) : 1;
    if (d.points && !Number.isFinite(points)) errors.push(`"${d.points}" is not a valid mark`);

    out.push({
      rowNumber: d.startLine,
      raw: d.rawLines.join("\n"),
      question: {
        stem,
        questionType,
        options: options.length > 0 ? options : null,
        correctAnswer,
        explanation: d.explanation?.trim() || null,
        points: Number.isFinite(points) ? points : 1,
        difficulty: normalizeDifficulty(d.difficulty ?? undefined),
        topics: [section, topic].filter(Boolean),
        passage,
      },
      errors,
    });
  };

  const startPassage = () => {
    passageCount++;
    passage = {
      key: `p${passageCount}`,
      title: passageTitle || `Scenario ${passageCount}`,
      body: trimBlankLines(passageLines).join("\n"),
    };
    inPassageBody = false;
    passageLines = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const rawLine = lines[i];
    const line = rawLine.trim();

    // ── Scenario body: verbatim until "=== QUESTIONS" ──
    if (inPassageBody) {
      if (SCENARIO_QUESTIONS.test(line)) {
        startPassage();
      } else if (SCENARIO_END.test(line)) {
        // A scenario with no questions under it: drop it rather than guess.
        inPassageBody = false;
        passageLines = [];
      } else {
        passageLines.push(rawLine);
      }
      continue;
    }

    // ── Inside a code fence in a stem: verbatim ──
    if (q && inFence) {
      q.stemLines.push(rawLine);
      q.rawLines.push(rawLine);
      if (/^\s*```/.test(rawLine)) inFence = false;
      continue;
    }

    // ── Structure: headings and scenario markers close the open question ──
    const scenario = line.match(SCENARIO_START);
    if (scenario) {
      flush();
      passage = null;
      passageTitle = scenario[1].trim();
      passageLines = [];
      inPassageBody = true;
      continue;
    }
    if (SCENARIO_END.test(line)) {
      flush();
      passage = null;
      continue;
    }
    if (SCENARIO_QUESTIONS.test(line)) continue;
    if (line.startsWith("//")) continue;

    // Only # and ## are structure; ### and below stay in the stem as markdown.
    const heading = line.match(/^(#{1,2})\s+(.*)$/);
    if (heading) {
      flush();
      passage = null;
      if (heading[1].length === 1) {
        section = heading[2].trim();
        topic = "";
      } else {
        topic = heading[2].trim();
      }
      continue;
    }

    // ── Directives ──
    const directive = line.match(DIRECTIVE);
    if (directive && q) {
      const [, name, value] = directive;
      q.rawLines.push(rawLine);
      switch (name.toUpperCase()) {
        case "ANSWER":
          q.answer = value;
          break;
        case "EXPLANATION":
          q.explanation = value;
          break;
        case "POINTS":
        case "MARKS":
          q.points = value;
          break;
        case "TYPE":
          q.type = value;
          break;
        case "DIFFICULTY":
          q.difficulty = value;
          break;
      }
      continue;
    }

    if (!line) {
      if (q && q.options.length === 0 && !q.answer) q.stemLines.push("");
      continue;
    }

    // A new question starts after the previous one's ANSWER, or from nothing.
    // Directives after ANSWER (EXPLANATION, POINTS) were handled above.
    if (!q || q.answer !== null) {
      flush();
      q = newDraft(lineNo);
    }

    const option = line.match(OPTION_LINE);
    if (option && q.stemLines.some((l) => l.trim())) {
      q.options.push(option[2].trim());
      q.rawLines.push(rawLine);
      continue;
    }

    if (q.options.length > 0) {
      // A wrapped option: the PDF-to-text case, where a long option runs on.
      q.options[q.options.length - 1] += ` ${line}`;
      q.rawLines.push(rawLine);
      continue;
    }

    q.stemLines.push(rawLine);
    q.rawLines.push(rawLine);
    if (/^\s*```/.test(rawLine)) inFence = true;
  }

  if (inPassageBody) startPassage();
  flush();

  return out;
}

function trimBlankLines(lines: string[]): string[] {
  let start = 0;
  let end = lines.length;
  while (start < end && !lines[start].trim()) start++;
  while (end > start && !lines[end - 1].trim()) end--;
  return lines.slice(start, end).map((l) => l.replace(/\s+$/, ""));
}

// ─── Auto-detect ─────────────────────────────────────────────────────────────

/**
 * Work out what the tutor actually pasted.
 *
 * They will paste whatever their old tool exported without telling us which
 * format it is, so guessing well matters more than being strict.
 */
export function detectFormat(text: string): ImportFormat {
  const sample = text.trim();
  if (/^ANSWER:/im.test(sample)) {
    // The paper format is a superset of Aiken: headings, scenarios, numbered
    // questions or code fences mean the richer parser is needed. Plain Aiken
    // still parses identically under it, but keeps its own label.
    const paperMarkers =
      /^#{1,2}\s+\S/m.test(sample) ||
      /^===\s*(SCENARIO|PASSAGE|CASE STUDY)/im.test(sample) ||
      /^```/m.test(sample) ||
      /^\d+[.)]\s+\S/m.test(sample) ||
      /^(EXPLANATION|POINTS|MARKS|TYPE):/im.test(sample);
    return paperMarkers ? "paper" : "aiken";
  }
  if (/\{[^}]*[=~#][^}]*\}/.test(sample) || /^::/m.test(sample)) return "gift";

  const firstLine = sample.split(/\r?\n/, 1)[0] ?? "";
  if (/(,|;|\t)/.test(firstLine) && /question|stem|prompt/i.test(firstLine)) {
    return "csv";
  }
  if (/(,|;|\t)/.test(firstLine)) return "csv";
  return "paste";
}

/**
 * Newline-separated plain questions with no structure at all — the "I just have
 * a list of questions" case. Everything imports as an essay for the tutor to
 * classify, which beats rejecting the paste.
 */
export function parsePlainList(text: string): ParsedRow[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line, i) => ({
      rowNumber: i + 1,
      raw: line,
      question: {
        stem: line.replace(/^\d+[.)]\s*/, ""),
        questionType: "ESSAY" as QuestionType,
        options: null,
        correctAnswer: {},
        explanation: null,
        points: 1,
        difficulty: "MEDIUM" as const,
        topics: [],
      },
      errors: [] as string[],
    }));
}

/** Parse using an explicit format, or auto-detect. */
export function parseQuestions(
  text: string,
  format?: ImportFormat,
): { format: ImportFormat; rows: ParsedRow[] } {
  const chosen = format ?? detectFormat(text);
  switch (chosen) {
    case "aiken":
      return { format: chosen, rows: parseAiken(text) };
    case "paper":
      return { format: chosen, rows: parsePaper(text) };
    case "gift":
      return { format: chosen, rows: parseGift(text) };
    case "csv":
      return { format: chosen, rows: parseCsvQuestions(text) };
    default:
      return { format: "paste", rows: parsePlainList(text) };
  }
}

/** The downloadable CSV template. */
export const CSV_TEMPLATE = [
  "question,type,options,correct,explanation,points,difficulty,topics",
  '"Which protocol guarantees ordered delivery?",multiple_choice,"TCP|UDP|ICMP|ARP",TCP,"TCP is connection-oriented.",10,medium,"networking|transport"',
  '"UDP performs a handshake before sending data.",true_false,,false,,5,easy,networking',
  '"Select every transport-layer protocol.",multi_select,"TCP|UDP|HTTP|IP","TCP|UDP",,10,medium,networking',
  '"What is the default port for HTTPS?",numeric,,443,,5,easy,networking',
  '"The ____ layer is responsible for routing.",fill_in_blank,,"network|layer 3",,5,medium,osi',
  '"Explain why TCP suits file transfer.",essay,,,,20,hard,networking',
].join("\n");

/**
 * The downloadable paper template. Written as a real (short) exam so a tutor
 * can see every feature in use and copy the shape, rather than read a spec.
 */
export const PAPER_TEMPLATE = `// PalmTechnIQ exam paper template. Lines starting with // are ignored.
//
// "# Section ..."   starts a section; "## Topic" starts a topic inside it.
//                   Both become tags you can filter on when building an exam.
// A question is its text, then options A. B. C. D., then an ANSWER: line.
// Every question ends with ANSWER: (leave it empty for an essay).
// Optional lines after ANSWER:  EXPLANATION:  POINTS:  DIFFICULTY:  TYPE:
// Put code, commands and logs between \`\`\` fences so they keep their layout,
// and wrap a command used as an option in backticks: \`like this\`.
// A scenario shared by several questions goes between "=== SCENARIO: title"
// and "=== QUESTIONS". Its questions follow; "=== END SCENARIO" closes it.
// Students see the scenario pinned beside its questions.

# Section A: Multiple choice

## The OSI Model

1. ARP spoofing primarily targets which layer of the OSI model?
A. Layer 3 (Network)
B. Layer 2 (Data Link)
C. Layer 4 (Transport)
D. Layer 7 (Application)
ANSWER: B
EXPLANATION: ARP resolves IP addresses to MAC addresses on the local segment, which is Layer 2.

## Linux Fundamentals

2. Which command lists listening ports together with the process that owns each one?
A. \`ss -tulpn\`
B. \`ps aux\`
C. \`df -h\`
D. \`uname -a\`
ANSWER: A
DIFFICULTY: easy

3. Which of these are private (RFC 1918) addresses? Select all that apply.
A. 10.250.1.9
B. 172.32.0.10
C. 192.168.100.5
D. 8.8.8.8
ANSWER: A, C
POINTS: 2

4. What does this command print?

\`\`\`
$ echo $((16 * 4))
\`\`\`

A. 20
B. 64
C. 164
D. An error
ANSWER: B

# Section B: Scenarios

=== SCENARIO: A web server compromise
During an authorised test you obtain a shell as **www-data**. Your enumeration shows:

\`\`\`
$ sudo -l
(ALL) NOPASSWD: /usr/bin/find

$ ls -la /opt/backup.sh
-rwxrwxrwx 1 root root 45 /opt/backup.sh
\`\`\`
=== QUESTIONS

5. Which command turns the sudo permission into a root shell?
A. \`find / -perm -4000 2>/dev/null\`
B. \`sudo -l find\`
C. \`sudo find / -exec /bin/bash \\; -quit\`
D. \`find . -exec /bin/bash -p \\;\`
ANSWER: C

6. What is the correct fix for the writable script?
A. \`chmod 777\` so cron can always read it
B. Move it into /tmp
C. Keep it owned by root and remove write access for everyone else
D. Run the job less often
ANSWER: C

=== END SCENARIO

# Section C: Written answers

7. Explain, in your own words, why a WAF cannot stop an IDOR flaw.
TYPE: essay
POINTS: 5
ANSWER:
EXPLANATION: Look for: a WAF matches attack patterns; IDOR is valid-looking traffic; the fix is a server-side ownership check.
`;
