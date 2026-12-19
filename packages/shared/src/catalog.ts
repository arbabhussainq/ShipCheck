/**
 * Issue catalog (PRD section 8). Severity, category and the severity justification come from here,
 * never from the AI. Template text is the fallback when the AI explainer is unavailable.
 */

export const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const CATEGORIES = ['mobile', 'speed', 'accessibility', 'securityLinks'] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABEL: Record<Category, string> = {
  mobile: 'Mobile UX',
  speed: 'Speed',
  accessibility: 'Accessibility',
  securityLinks: 'Security and links',
};

export const SEVERITY_RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };

export type Difficulty = 'easy' | 'medium' | 'hard';

export interface CatalogRule {
  id: string;
  tool: string;
  category: Category;
  /** null = decided per finding (PageSpeed metrics, axe impact) */
  severity: Severity | null;
  /** Plain title used when the AI is unavailable */
  title: string;
  /** "High because …" — the deterministic severity justification */
  because: string;
  whatIsWrong: string;
  whyItMatters: string;
  howToFix: string;
  fixHint: string;
  difficulty: Difficulty;
}

const r = (rule: CatalogRule) => rule;

export const CATALOG: Record<string, CatalogRule> = Object.fromEntries(
  [
    r({ id: 'SL-001', tool: 'Crawler', category: 'securityLinks', severity: 'high', title: 'A link on your site leads to a missing page', because: 'visitors who click it hit an error page and often leave', whatIsWrong: 'A link points to a page on your own site that returns an error.', whyItMatters: 'Broken links make a site feel unfinished and send visitors to a dead end.', howToFix: 'Point the link at the right page, or remove it if the page no longer exists.', fixHint: 'Update or remove the link so it points to a page that exists.', difficulty: 'easy' }),
    r({ id: 'SL-002', tool: 'Crawler', category: 'securityLinks', severity: 'low', title: 'A link to another website is broken', because: 'it only affects visitors who follow that outside link', whatIsWrong: 'A link to another website returns an error.', whyItMatters: 'Visitors who click it land on an error page somewhere else.', howToFix: 'Update the link to a working address, or remove it.', fixHint: 'Replace the broken external link with a working address or remove it.', difficulty: 'easy' }),
    r({ id: 'SL-003', tool: 'Playwright', category: 'securityLinks', severity: 'medium', title: "An image doesn't load", because: 'visitors see an empty space or a broken-image icon', whatIsWrong: 'An image on the page fails to load.', whyItMatters: 'Missing images look broken and can hide important content like menus or products.', howToFix: 'Fix the image path, or upload the image again.', fixHint: 'Fix the image source path so the image loads.', difficulty: 'easy' }),
    r({ id: 'SL-004', tool: 'Crawler', category: 'securityLinks', severity: 'low', title: 'A link goes through too many redirects', because: 'it only slows that link down a little', whatIsWrong: 'A link bounces through more than two redirects before reaching the page.', whyItMatters: 'Each redirect adds waiting time, especially on phones.', howToFix: 'Link straight to the final address.', fixHint: 'Change the link to point directly at the final address.', difficulty: 'easy' }),
    r({ id: 'SL-005', tool: 'Playwright', category: 'securityLinks', severity: 'critical', title: "Your site isn't using a secure connection", because: 'browsers warn visitors that the site is "Not secure"', whatIsWrong: 'The site loads over plain HTTP instead of HTTPS.', whyItMatters: 'Browsers show a "Not secure" warning, which scares visitors away and hurts search ranking.', howToFix: 'Turn on HTTPS at your host and redirect all HTTP traffic to it.', fixHint: 'Enable HTTPS and redirect every HTTP request to HTTPS.', difficulty: 'medium' }),
    r({ id: 'SL-006', tool: 'Playwright', category: 'securityLinks', severity: 'high', title: 'A secure page loads insecure files', because: 'browsers may block those files or warn visitors', whatIsWrong: 'An HTTPS page loads images, scripts or styles over plain HTTP.', whyItMatters: 'Browsers block or flag these files, so parts of the page can break.', howToFix: 'Change those file addresses to start with https://.', fixHint: 'Change every http:// resource address on the page to https://.', difficulty: 'easy' }),
    r({ id: 'SL-007', tool: 'HTTP headers', category: 'securityLinks', severity: 'low', title: 'A recommended security setting is missing', because: 'it is extra protection, not a visible problem', whatIsWrong: 'The server does not send a recommended security header.', whyItMatters: 'These headers help protect visitors from common attacks.', howToFix: 'Add the header in your hosting settings.', fixHint: 'Add the missing security header in the hosting or server configuration.', difficulty: 'medium' }),
    r({ id: 'SL-008', tool: 'Regex scan', category: 'securityLinks', severity: 'critical', title: 'Something that looks like a secret key is public', because: 'anyone can copy a key that appears in public code', whatIsWrong: 'The public JavaScript contains text that looks like a secret key.', whyItMatters: 'If it is a real key, anyone can use it and run up bills or reach your data.', howToFix: 'Remove the key from front-end code, rotate it, and call the service from a server instead.', fixHint: 'Remove the key from client-side code, move the call to a server, and rotate the key.', difficulty: 'hard' }),
    r({ id: 'SL-009', tool: 'DOM text scan', category: 'securityLinks', severity: 'medium', title: 'Placeholder text was left on the page', because: 'it makes the site look unfinished', whatIsWrong: 'The page still has placeholder text like "Lorem ipsum" or "TODO".', whyItMatters: 'Visitors notice it straight away and trust the site less.', howToFix: 'Replace the placeholder with real text.', fixHint: 'Replace the placeholder text with real content.', difficulty: 'easy' }),
    r({ id: 'SL-010', tool: 'DOM', category: 'securityLinks', severity: 'medium', title: 'The page is missing its title or description', because: 'search engines and browser tabs show nothing useful', whatIsWrong: 'The page has no title or no meta description.', whyItMatters: 'Search results and browser tabs look blank or generic, so fewer people click.', howToFix: 'Add a short, specific title and a one-sentence description.', fixHint: 'Add a descriptive <title> and a <meta name="description"> to the page head.', difficulty: 'easy' }),
    r({ id: 'SL-011', tool: 'DOM', category: 'securityLinks', severity: 'low', title: 'Links to this page show no preview', because: 'it only affects how the link looks when shared', whatIsWrong: 'The page has no social preview tags (og:title, og:image).', whyItMatters: 'When shared on WhatsApp or social media, the link shows no picture or title.', howToFix: 'Add og:title, og:description and og:image tags.', fixHint: 'Add og:title, og:description and og:image meta tags to the page head.', difficulty: 'easy' }),
    r({ id: 'SL-012', tool: 'Playwright', category: 'securityLinks', severity: 'medium', title: 'The page shows a JavaScript error', because: 'errors can stop buttons, menus or forms from working', whatIsWrong: 'The browser reported a JavaScript error while loading the page.', whyItMatters: 'Parts of the page may silently stop working.', howToFix: 'Fix the code that throws the error shown in the evidence.', fixHint: 'Fix the JavaScript error shown in the evidence.', difficulty: 'medium' }),
    r({ id: 'SL-013', tool: 'Playwright', category: 'securityLinks', severity: 'medium', title: 'A file the page needs failed to load', because: 'missing files can break styling or features', whatIsWrong: 'A script, style, font or other file returned an error.', whyItMatters: 'The page may look or behave differently than intended.', howToFix: 'Fix the file path, or remove the reference if it is not needed.', fixHint: 'Fix or remove the reference to the file that failed to load.', difficulty: 'easy' }),
    r({ id: 'MU-001', tool: 'DOM', category: 'mobile', severity: 'high', title: "The page isn't set up for phones", because: 'phones show a tiny zoomed-out desktop page', whatIsWrong: 'The page has no viewport meta tag.', whyItMatters: 'Phones shrink the whole page, so visitors must pinch and zoom to read anything.', howToFix: 'Add the standard viewport tag to the page head.', fixHint: 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> to the head.', difficulty: 'easy' }),
    r({ id: 'MU-002', tool: 'Playwright', category: 'mobile', severity: 'high', title: 'Phones have to scroll sideways', because: 'visitors on phones must scroll sideways to read content', whatIsWrong: 'The page is wider than a phone screen.', whyItMatters: 'Most visitors are on phones; sideways scrolling is frustrating and many give up.', howToFix: 'Find the element that is too wide and let it shrink to fit the screen.', fixHint: 'Make the over-wide element responsive so the page fits a 375px screen.', difficulty: 'medium' }),
    r({ id: 'MU-003', tool: 'Playwright', category: 'mobile', severity: 'medium', title: 'Tablets have to scroll sideways', because: 'tablet visitors must scroll sideways, but phones are unaffected by this rule', whatIsWrong: 'The page is wider than a tablet screen.', whyItMatters: 'Tablet visitors see a cut-off page.', howToFix: 'Let the wide element shrink to fit the screen.', fixHint: 'Make the over-wide element responsive so the page fits a 768px screen.', difficulty: 'medium' }),
    r({ id: 'MU-004', tool: 'Computed style', category: 'mobile', severity: 'medium', title: 'Some text is too small to read on phones', because: 'visitors have to zoom in to read it', whatIsWrong: 'Some text is smaller than 12 pixels.', whyItMatters: 'Tiny text is hard to read, especially for older visitors.', howToFix: 'Make body text at least 16px and small print at least 12px.', fixHint: 'Increase the font size of the listed text to at least 12px (16px for body text).', difficulty: 'easy' }),
    r({ id: 'MU-005', tool: 'Computed style', category: 'mobile', severity: 'low', title: 'Some buttons or links are hard to tap', because: 'small targets cause mis-taps, but everything still works', whatIsWrong: 'Some tap targets are smaller than 44 by 44 pixels.', whyItMatters: 'People tap the wrong thing on phones.', howToFix: 'Give buttons and links more padding so they are at least 44px tall.', fixHint: 'Give the listed links and buttons at least 44x44px of tap area.', difficulty: 'easy' }),
    r({ id: 'SP-001', tool: 'PageSpeed', category: 'speed', severity: null, title: 'The main content takes too long to appear', because: 'visitors stare at a blank or half-loaded page', whatIsWrong: 'The largest piece of content is slow to show (Largest Contentful Paint).', whyItMatters: 'Slow pages lose visitors; many leave after 3 seconds.', howToFix: 'Compress the main image, load it first, and cut blocking scripts.', fixHint: 'Speed up the Largest Contentful Paint: compress and preload the main image and defer non-critical scripts.', difficulty: 'medium' }),
    r({ id: 'SP-002', tool: 'PageSpeed', category: 'speed', severity: null, title: 'Things jump around while the page loads', because: 'content moving under a visitor’s finger causes mis-clicks', whatIsWrong: 'Content shifts position while loading (Cumulative Layout Shift).', whyItMatters: 'Visitors lose their place or tap the wrong thing.', howToFix: 'Give images and embeds a fixed width and height.', fixHint: 'Reduce layout shift by setting width and height on images, embeds and ads.', difficulty: 'medium' }),
    r({ id: 'SP-003', tool: 'PageSpeed', category: 'speed', severity: null, title: 'The page freezes while it loads', because: 'taps and scrolls do nothing until scripts finish', whatIsWrong: 'Scripts block the page from responding (Total Blocking Time).', whyItMatters: 'The page looks ready but ignores taps, which feels broken.', howToFix: 'Remove unused scripts and load the rest later.', fixHint: 'Reduce Total Blocking Time by removing unused JavaScript and deferring the rest.', difficulty: 'hard' }),
    r({ id: 'SP-004', tool: 'Playwright', category: 'speed', severity: 'medium', title: 'An image is much bigger than it needs to be', because: 'it wastes data and slows the page, especially on mobile', whatIsWrong: 'An image is over 500 KB.', whyItMatters: 'Large images are the most common reason sites feel slow on phones.', howToFix: 'Resize it and save it as WebP or a compressed JPG.', fixHint: 'Resize and compress the image (WebP, under 200 KB) and set width and height.', difficulty: 'easy' }),
    r({ id: 'SP-005', tool: 'PageSpeed', category: 'speed', severity: 'low', title: 'PageSpeed found a way to load faster', because: 'it is a speed improvement, not a breakage', whatIsWrong: 'PageSpeed Insights found a speed improvement.', whyItMatters: 'Small speed wins add up, especially on slow connections.', howToFix: 'Follow the improvement described in the evidence.', fixHint: 'Apply the PageSpeed recommendation described in the evidence.', difficulty: 'medium' }),
  ].map((x) => [x.id, x]),
);

/** axe impact → severity (PRD section 8: critical→critical, serious→high, moderate→medium, minor→low). */
export const AXE_IMPACT: Record<string, Severity> = { critical: 'critical', serious: 'high', moderate: 'medium', minor: 'low' };

const AXE_BECAUSE: Record<Severity, string> = {
  critical: 'axe-core rates it critical: some visitors cannot use this part of the page at all',
  high: 'axe-core rates it serious: it blocks or seriously hinders people using assistive technology',
  medium: 'axe-core rates it moderate: it makes the page harder to use for some visitors',
  low: 'axe-core rates it minor: a small barrier for some visitors',
};

/** Catalog entry for an axe rule (AX-<axe id>), built from the axe result's own help text. */
export function axeRule(axeId: string, help: string, impact: Severity): CatalogRule {
  return {
    id: `AX-${axeId}`,
    tool: 'axe-core',
    category: 'accessibility',
    severity: impact,
    title: help,
    because: AXE_BECAUSE[impact],
    whatIsWrong: `${help}.`,
    whyItMatters: 'People who use screen readers, keyboards or have low vision may not be able to use this part of the page.',
    howToFix: 'Fix each element listed in the evidence as described.',
    fixHint: `Fix the accessibility problem "${help}" on the listed elements.`,
    difficulty: 'easy',
  };
}

/** Severity for a PageSpeed metric finding ("per audit"). */
export function metricSeverity(ruleId: 'SP-001' | 'SP-002' | 'SP-003', value: number): Severity | null {
  if (ruleId === 'SP-001') return value > 4000 ? 'high' : value > 2500 ? 'medium' : null; // LCP ms
  if (ruleId === 'SP-002') return value > 0.25 ? 'high' : value > 0.1 ? 'medium' : null; // CLS
  return value > 600 ? 'high' : value > 200 ? 'medium' : null; // TBT ms
}

export function ruleFor(ruleId: string): CatalogRule | undefined {
  return CATALOG[ruleId];
}

export function severityReason(severity: Severity, because: string) {
  const word = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' }[severity];
  return `${word} because ${because}.`;
}
