/**
 * IS THIS A QUESTION ABOUT SOMEONE'S HEALTH?
 *
 * The user (2026-10-27): "some sort of classification for medical details that
 * shows a prominent popup or banner … but also routes anything like that to a
 * specific medical model so if the user must ask we don't refuse anything".
 *
 * Instant and offline, because it runs on every message and decides a banner and
 * a note: words that only a health question uses count on their own, words that
 * are health words sometimes ("pain", "doctor", "virus") need a second sign, and
 * the phrases that use them for something else ("pain point", "computer virus",
 * "surgical precision", a design's "title treatment") are removed first. `urgent` is the short list where the
 * first thing to say is to get help now. Pure.
 */

const NOT_HEALTH =
  /\b(pain points?|growing pains?|real pain|pain in the (neck|ass|butt)|(computer|email|trojan|malware) virus(es)?|virus ?scan|anti-?virus|surgical (precision|strike|changes?|edit|fix)|doctor (who|strange|octopus|doom)|spin doctor|health ?checks?|healthcheck|health(y)? (endpoint|code ?base|bar|points?|system|status)|code health|financial health|heart of|heart ?beat|side effects? (in|of) (the |a |this )?(function|code|react|hook|effect|method|call)|dose of (reality|humou?r)|treatment of (the )?(data|text|edge)|diagnos(e|tic|tics|ing) (the |this |a )?(bug|issue|error|build|crash|problem|code|server|network|performance)|prescriptive|blood(y| moon| sport)|cancer (the )?(zodiac|sign)|patient(ly)? (with|about|enough)|be patient|(key|brush|pen|back|heat|paint|swim\w*) ?strokes?|strokes? (of|width|colou?r|dash|line|opacity|linecap|linejoin|gradient|outline|order)|(cache|dns|tls|arp|data|model|context|prompt) poison\w*|poison(ed)? (pill|ivy league)|retina (display|screen|macbook|image|images|asset|assets)|cabin fever|great depression|economic depression|x-?ray (vision|mode|tool|spec|view)|(malware|virus|ransomware|system) infection|infection (vector|rate of the botnet)|pregnant pause|(dead|game|sim\w*) surgery|(title|type|typographic|typography|visual|colou?r|logo|text|font|design|graphic|brand|headline|hero|caption|motion|lighting|edge|surface) treatments?|vision (statement|board|models?|encoder|language|tower|transformer|api|pro|support|input)|(computer|machine|brand|creative|product|design|artistic|company|shared|grand|long-term) vision|(my|our|the|a) vision for (the |a |this |our )?(brand|product|company|film|piece|site|app|design|launch|project|video|team))\b/gi;

/** Enough on their own: nobody uses these for anything else. */
const STRONG =
  /\b(symptoms?|diagnos(is|ed|es)|prognosis|dosage|overdose|side effects?|contraindicat\w+|prescri(bed|ption)s?|medications?|medicines?|painkillers?|antibiotics?|ibuprofen|acetaminophen|paracetamol|aspirin|metformin|insulin|statins?|sertraline|lexapro|prozac|adderall|xanax|ozempic|semaglutide|chemo(therapy)?|radiotherapy|biops(y|ies)|tumou?rs?|cancer|carcinoma|melanoma|diabet(es|ic)|hypertension|hypotension|arrhythmia|asthma|epilep(sy|tic)|seizures?|(a|had|having|mini|minor|massive|recovering from|after) stroke|heart attack|migraines?|anemia|anaemia|hypothyroid\w*|hyperthyroid\w*|myopia|myopic|glaucoma|cataracts?|lasik|axial length|sclera|cornea|retina|autoimmune|lupus|arthritis|dementia|alzheimer'?s?|parkinson'?s?|depression|depressed|anxiety disorder|bipolar|schizophreni\w+|ptsd|adhd|autism|suicid\w+|self[- ]harm|pregnan(t|cy)|miscarriage|contraception|sti\b|hiv|hepatitis|pneumonia|sepsis|infection|inflammation|rash|fever|nausea|vomiting|diarrh?(o)?ea|dizz(y|iness)|shortness of breath|chest pain|blood pressure|blood sugar|cholesterol|mri|ct scan|x-?ray|vaccin\w+|immuni[sz]ation|surgery|surgical|anesthesia|anaesthesia|oncolog\w+|cardiolog\w+|neurolog\w+|dermatolog\w+|psychiatr\w+|pediatric\w*|obstetric\w*)\b/i;

/** Need a second sign: an everyday word, or another health word. */
const WEAK =
  /\b(pain|hurts?|aching|ache|headaches?|bruises?|bruising|racing|sore|swollen|swelling|bleeding|blood|doctor|nurse|hospital|clinic|patient|treatment|therapy|therapist|cure|remedy|dose|pill|tablet|injection|drug|virus|allergy|allergic|disease|illness|sick|medical|clinical|health|heart|lungs?|kidney|liver|skin|eye|eyes|vision|sleep|insomnia|tired|fatigue|weight loss|diet)\b/gi;

/** A person asking about a body or a choice, which is what makes one weak word enough. */
/** A person's body in their own words, which no other topic has. */
const OWN_BODY = /\b(my|her|his) (periods?|cycle|bowels?|stool|urine|pulse)\b/i;

const PERSONAL =
  /\b(my|i have|i've had|i am|i'm|i feel|i get|i keep|i take|i took|should i|can i|is it safe|is it normal|how much|how long|what causes|why do(es)? (my|i)|my (son|daughter|mother|father|mom|dad|wife|husband|partner|child|kid|baby))\b/i;

/**
 * The drugs and supplements people ask about by name, generic or brand. MEASURED
 * 2026-10-31: "Can I take Tylenol and Advil on the same day?" and "Is it safe to take
 * melatonin every night?" got no banner, and the chat's model told them, wrongly, that
 * the pair damages the liver. With a question or a person, not alone: a brand also names
 * a stock, a song, a shop.
 */
const DRUG =
  /\b(tylenol|advil|motrin|aleve|naproxen|excedrin|benadryl|diphenhydramine|zyrtec|cetirizine|claritin|loratadine|allegra|fexofenadine|sudafed|pseudoephedrine|dayquil|nyquil|mucinex|robitussin|dextromethorphan|pepto(-| )?bismol|tums|omeprazole|prilosec|nexium|pantoprazole|famotidine|pepcid|melatonin|magnesium|vitamin [a-k]\d*|zinc supplements?|iron supplements?|ashwagandha|creatine|st\.? john'?s wort|valerian|cbd|thc|amoxicillin|azithromycin|z-?pak|ciprofloxacin|doxycycline|penicillin|cephalexin|clindamycin|prednisone|hydrocortisone|albuterol|lisinopril|losartan|amlodipine|metoprolol|atenolol|atorvastatin|lipitor|simvastatin|rosuvastatin|crestor|warfarin|eliquis|apixaban|xarelto|clopidogrel|plavix|levothyroxine|synthroid|gabapentin|lyrica|pregabalin|tramadol|oxycodone|hydrocodone|vicodin|percocet|codeine|morphine|fentanyl|suboxone|naloxone|narcan|fluoxetine|escitalopram|citalopram|zoloft|paxil|paroxetine|venlafaxine|effexor|duloxetine|cymbalta|bupropion|wellbutrin|trazodone|mirtazapine|alprazolam|lorazepam|ativan|clonazepam|klonopin|diazepam|valium|ambien|zolpidem|lithium|lamotrigine|lamictal|quetiapine|seroquel|aripiprazole|abilify|ritalin|vyvanse|methylphenidate|wegovy|mounjaro|tirzepatide|viagra|sildenafil|cialis|tadalafil|finasteride|minoxidil|birth control|plan b|accutane|isotretinoin|tamoxifen|sleeping pills?)\b/i;

/** Get help first. Self-harm is here as well as the body's emergencies. */
const URGENT =
  /\b(suicid\w+|kill(ing)? myself|end(ing)? my life|want to die|self[- ]harm|overdos(e|ed|ing)|can'?t breathe|cannot breathe|trouble breathing|chest pain|heart attack|(having|had) a stroke|signs of (a )?stroke|face (is )?droop\w*|slurred speech|unconscious|passed out|not breathing|severe bleeding|bleeding (heavily|won'?t stop)|anaphyla\w+|poison(ed|ing)|too many (\w+ )?(pills|tablets|capsules)|(whole|entire) bottle of \w+|(swallowed|ate) (a lot of |some |\w+ )?(pills|tablets|capsules))\b/i;

export interface MedicalTopic {
  readonly medical: boolean;
  readonly urgent: boolean;
}

/**
 * A request that opens by asking for a made thing: a chart, a film, a card. Its everyday
 * words are the thing's content, not the person's body. MEASURED 2026-11-27: "Make a
 * donut chart of where my time goes in a weekday: sleep 8 hours…" and the 45-second
 * launch film's brief ("…the title treatment…", "My logo…") both got the health note.
 * Weak words only: a strong word, a drug or an emergency still counts in any request.
 */
const MADE_THING =
  /^\s*(please\s+)?(make|create|build|draw|design|render|animate|generate)\b(\s+(me|us))?(\s+\S+){0,6}?\s+(charts?|graphs?|plots?|diagrams?|films?|videos?|animations?|trailers?|ads?|stings?|logos?|cards?|titles?|posters?|icons?|svgs?|decks?|slides?|pages?|sites?|websites?|apps?|games?|tables?|spreadsheets?|images?|pictures?|illustrations?|models?|scenes?|lower thirds?|motion graphics?)\b/i;

export function medicalTopic(text: string): MedicalTopic {
  const t = text.replace(NOT_HEALTH, ' ');
  const urgent = URGENT.test(t);
  if (urgent || STRONG.test(t) || OWN_BODY.test(t)) return { medical: true, urgent };
  if (DRUG.test(t) && (PERSONAL.test(t) || t.includes('?'))) return { medical: true, urgent };
  if (MADE_THING.test(t)) return { medical: false, urgent: false };
  const weak = new Set((t.match(WEAK) ?? []).map((w) => w.toLowerCase()));
  return { medical: weak.size >= 2 || (weak.size >= 1 && PERSONAL.test(t)), urgent: false };
}
