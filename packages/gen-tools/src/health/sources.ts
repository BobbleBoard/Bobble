/**
 * WHERE A HEALTH ANSWER'S FACTS COME FROM.
 *
 * The user (2026-10-27): "strive to be factually correct and ground in citable
 * reliable research at all times". A small model's memory cannot do that: MEASURED
 * 2026-10-31, MedGemma 1.5 4B alone gave 600 mg as a single ibuprofen dose, where
 * the OTC label says 200 to 400. So the facts are looked up first, in three public
 * services with no key: MedlinePlus (NLM's plain-language pages), the FDA's drug
 * labels (openFDA) and PubMed, reviews and guidelines only.
 *
 * Only search terms leave the Mac, never the person's sentence. A service that is
 * down or slow is skipped: the answer says what it could not check.
 */

export interface HealthSource {
  readonly title: string;
  readonly url: string;
  /** Who publishes it, as the reply names it. */
  readonly publisher: string;
  readonly text: string;
}

type Get = (url: string) => Promise<string>;

const TEXT_CHARS = 1600;

const unescapeXml = (s: string): string =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, '&');

/** Markup out, spaces settled, at most `chars` to the end of a sentence. */
export function plainText(s: string, chars = TEXT_CHARS): string {
  const flat = s
    .replace(/<\/(p|li|ul|ol|h\d)>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (flat.length <= chars) return flat;
  const cut = flat.slice(0, chars);
  const end = cut.lastIndexOf('. ');
  return end > chars / 2 ? cut.slice(0, end + 1) : cut;
}

/** MedlinePlus's search reply: `<document url><content name="title">…`. */
export function parseMedlinePlus(xml: string): HealthSource[] {
  const out: HealthSource[] = [];
  for (const doc of xml.matchAll(/<document\b[^>]*\burl="([^"]+)"[^>]*>([\s\S]*?)<\/document>/g)) {
    const field = (name: string): string =>
      doc[2]?.match(new RegExp(`<content name="${name}">([\\s\\S]*?)</content>`))?.[1] ?? '';
    const title = plainText(unescapeXml(unescapeXml(field('title'))), 160);
    const text = plainText(unescapeXml(unescapeXml(field('FullSummary'))));
    if (doc[1] !== undefined && title !== '' && text !== '') {
      out.push({ title, url: unescapeXml(doc[1]), publisher: 'MedlinePlus (NIH)', text });
    }
  }
  return out;
}

const LABEL_FIELDS = [
  'dosage_and_administration',
  'do_not_use',
  'warnings',
  'adverse_reactions',
  'stop_use',
] as const;

/** One drug label from openFDA, the sections a question about a drug turns on. */
export function parseFdaLabel(json: string): HealthSource | null {
  let body: { results?: Record<string, unknown>[] };
  try {
    body = JSON.parse(json) as typeof body;
  } catch {
    return null;
  }
  const r = body.results?.[0];
  if (r === undefined) return null;
  const openfda = (r.openfda ?? {}) as { generic_name?: string[]; brand_name?: string[] };
  const name = openfda.generic_name?.[0] ?? openfda.brand_name?.[0];
  const setId = typeof r.set_id === 'string' ? r.set_id : undefined;
  if (name === undefined || setId === undefined) return null;
  const sections = LABEL_FIELDS.map((f) => (r[f] as string[] | undefined)?.[0])
    .filter((s): s is string => typeof s === 'string')
    .map((s) => plainText(s, 700));
  if (sections.length === 0) return null;
  return {
    title: `${name.toLowerCase()}: drug label`,
    url: `https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=${setId}`,
    publisher: 'US FDA label',
    text: plainText(sections.join(' '), TEXT_CHARS),
  };
}

/** PubMed's efetch reply: each article's title and abstract. */
export function parsePubmed(xml: string): HealthSource[] {
  const out: HealthSource[] = [];
  for (const a of xml.matchAll(/<PubmedArticle>([\s\S]*?)<\/PubmedArticle>/g)) {
    const art = a[1] ?? '';
    const pmid = art.match(/<PMID[^>]*>(\d+)<\/PMID>/)?.[1];
    const title = art.match(/<ArticleTitle>([\s\S]*?)<\/ArticleTitle>/)?.[1];
    const year = art.match(/<PubDate>\s*<Year>(\d{4})/)?.[1];
    const abstract = [...art.matchAll(/<AbstractText[^>]*>([\s\S]*?)<\/AbstractText>/g)]
      .map((m) => m[1])
      .join(' ');
    if (pmid === undefined || title === undefined || abstract === '') continue;
    out.push({
      title: plainText(unescapeXml(title), 200),
      url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
      publisher: `PubMed${year !== undefined ? `, ${year}` : ''}`,
      text: plainText(unescapeXml(abstract)),
    });
  }
  return out;
}

const q = encodeURIComponent;

/**
 * The sources for these search terms, the plainest first. `terms` is the health
 * model's own short list (route.ts); the first is the main subject.
 */
export async function lookUpHealth(
  terms: readonly string[],
  get: Get,
  limit = 4,
): Promise<HealthSource[]> {
  const safely = async <T>(work: () => Promise<T>, none: T): Promise<T> => {
    try {
      return await work();
    } catch {
      return none;
    }
  };
  const subject = terms[0] ?? '';
  if (subject === '') return [];
  const [topics, label, papers] = await Promise.all([
    // MedlinePlus requires every word, so the subject first, then the whole list.
    safely(async () => {
      const first = parseMedlinePlus(
        await get(
          `https://wsearch.nlm.nih.gov/ws/query?db=healthTopics&retmax=2&term=${q(subject)}`,
        ),
      );
      return first;
    }, []),
    safely(async () => {
      const search = `openfda.generic_name:"${subject}"+openfda.brand_name:"${subject}"`.replace(
        /"([^"]*)"/g,
        (_, w: string) => `"${q(w)}"`,
      );
      return parseFdaLabel(
        await get(`https://api.fda.gov/drug/label.json?limit=1&search=${search}`),
      );
    }, null),
    safely(async () => {
      const term = q(`(${terms.join(' ')}) AND (systematic[sb] OR guideline[pt])`);
      const found = JSON.parse(
        await get(
          `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=2&sort=relevance&term=${term}`,
        ),
      ) as { esearchresult?: { idlist?: string[] } };
      const ids = found.esearchresult?.idlist ?? [];
      if (ids.length === 0) return [];
      return parsePubmed(
        await get(
          `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&retmode=xml&id=${ids.join(',')}`,
        ),
      );
    }, []),
  ]);
  return [...(label !== null ? [label] : []), ...topics, ...papers].slice(0, limit);
}
