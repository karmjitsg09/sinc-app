/**
 * Product catalog: SINC domains (communities) and the topics of posts and stories.
 * This is product configuration, not user data. It is shared so web and mobile
 * show the same communities and topics in the same order.
 */

export type DomainIcon =
  | 'tech' | 'marketing' | 'social' | 'design' | 'food' | 'ai' | 'ml'
  | 'cybersecurity' | 'finance' | 'business' | 'education' | 'research' | 'all'
  | 'development' | 'startups' | 'innovation' | 'career' | 'events' | 'projects' | 'general';

export interface DomainChannel {
  id: 'general' | 'doubt' | 'work_job';
  title: string;
  description: string;
}

export interface DomainDefinition {
  id: string;
  name: string;
  iconType: DomainIcon;
  description: string;
}

export const DOMAIN_CHANNELS: readonly DomainChannel[] = [
  { id: 'general', title: 'General', description: 'Open discussion for the community' },
  { id: 'doubt', title: 'Doubts', description: 'Ask questions and get help' },
  { id: 'work_job', title: 'Work & Jobs', description: 'Opportunities, hiring and collaboration' },
] as const;

export const DOMAINS: readonly DomainDefinition[] = [
  { id: 'tech', name: 'Tech', iconType: 'tech', description: 'Software architecture, frontend frameworks and cloud systems.' },
  { id: 'marketing', name: 'Marketing', iconType: 'marketing', description: 'Performance marketing, SEO, conversion and paid acquisition.' },
  { id: 'social_media', name: 'Social Media', iconType: 'social', description: 'Content strategy, platform algorithms and audience engagement.' },
  { id: 'design', name: 'Design', iconType: 'design', description: 'Interaction design, color, typography and design systems.' },
  { id: 'food', name: 'Food', iconType: 'food', description: 'Recipes, coffee, food businesses and culinary craft.' },
  { id: 'ai', name: 'Artificial Intelligence', iconType: 'ai', description: 'Model architectures, agents and applied AI.' },
  { id: 'ml', name: 'Machine Learning', iconType: 'ml', description: 'Pipelines, feature stores, evaluation and retrieval.' },
  { id: 'cybersecurity', name: 'Cybersecurity', iconType: 'cybersecurity', description: 'Vulnerability research, disclosure and cloud defense.' },
  { id: 'finance', name: 'Finance', iconType: 'finance', description: 'Markets, risk, fintech and venture.' },
  { id: 'business', name: 'Business', iconType: 'business', description: 'Company building, strategy and operations.' },
  { id: 'education', name: 'Education', iconType: 'education', description: 'Teaching, learning and academic milestones.' },
  { id: 'research', name: 'Research', iconType: 'research', description: 'Preprints, methods and reproducible science.' },
] as const;

export interface Topic {
  id: string;
  name: string;
  iconType: DomainIcon;
  /** Values that may appear in `posts.domain` for this topic (older posts use several spellings). */
  matchValues: readonly string[];
  /** Other words people may type when they look for this topic. */
  keywords?: string;
}

/**
 * Every topic a post (`posts.domain`) or a story (`updates.category_id`) can have. This is the only list:
 * the pickers, the filters and the labels all read it. Each domain is a topic with the same id.
 * Never remove an id or a match value: existing posts and stories keep them.
 */
export const TOPICS: readonly Topic[] = [
  { id: 'tech', name: 'Tech', iconType: 'tech', matchValues: ['tech', 'technology'], keywords: 'technology software hardware cloud' },
  { id: 'development', name: 'Programming & Development', iconType: 'development', matchValues: ['development', 'programming'], keywords: 'coding code developer web app' },
  { id: 'ai', name: 'Artificial Intelligence', iconType: 'ai', matchValues: ['ai', 'artificial intelligence', 'artificial_intelligence'], keywords: 'ai agents llm' },
  { id: 'ml', name: 'Machine Learning', iconType: 'ml', matchValues: ['ml', 'machine learning', 'machine_learning'], keywords: 'ml data science models' },
  { id: 'cybersecurity', name: 'Cybersecurity', iconType: 'cybersecurity', matchValues: ['cybersecurity', 'security', 'infosec'], keywords: 'security infosec privacy' },
  { id: 'design', name: 'Design', iconType: 'design', matchValues: ['design'], keywords: 'creativity creative ui ux art' },
  { id: 'startups', name: 'Startups & Entrepreneurship', iconType: 'startups', matchValues: ['startups', 'startup', 'entrepreneurship'], keywords: 'founder funding venture' },
  { id: 'business', name: 'Business', iconType: 'business', matchValues: ['business'], keywords: 'strategy company operations' },
  { id: 'finance', name: 'Finance', iconType: 'finance', matchValues: ['finance'], keywords: 'money markets investing' },
  { id: 'marketing', name: 'Marketing', iconType: 'marketing', matchValues: ['marketing'], keywords: 'seo brand ads growth' },
  { id: 'social_media', name: 'Social Media', iconType: 'social', matchValues: ['social_media', 'social', 'social media'], keywords: 'content creator audience' },
  { id: 'education', name: 'Education', iconType: 'education', matchValues: ['education'], keywords: 'learning study teaching school college' },
  { id: 'research', name: 'Research', iconType: 'research', matchValues: ['research'], keywords: 'science papers study' },
  { id: 'innovation', name: 'Innovation', iconType: 'innovation', matchValues: ['innovation'], keywords: 'ideas invention future' },
  { id: 'career', name: 'Career & Opportunities', iconType: 'career', matchValues: ['career', 'careers'], keywords: 'jobs internship hiring work' },
  { id: 'events', name: 'Events & Community', iconType: 'events', matchValues: ['events'], keywords: 'meetup hackathon conference' },
  { id: 'projects', name: 'Projects & Showcases', iconType: 'projects', matchValues: ['projects'], keywords: 'portfolio showcase launch demo' },
  { id: 'food', name: 'Food', iconType: 'food', matchValues: ['food', 'food & lifestyle'], keywords: 'recipes coffee cooking lifestyle' },
  { id: 'general', name: 'General Discussion', iconType: 'general', matchValues: ['general'], keywords: 'other anything chat' },
] as const;

/** The topics as a filter, with "All" in front. */
export const FEED_CATEGORIES: readonly Topic[] = [{ id: 'all', name: 'All', iconType: 'all', matchValues: ['all'] }, ...TOPICS];

/** Topics whose name or keywords contain every word typed. */
export function searchTopics(query: string): Topic[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return TOPICS.filter((t) => {
    const text = `${t.name} ${t.matchValues.join(' ')} ${t.keywords ?? ''}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/** All case variants of the stored values for a category, for `.in('domain', ...)` filters. */
export function getCategoryMatchValues(categoryId?: string | null): string[] {
  if (!categoryId || categoryId === 'all') return [];
  const found = FEED_CATEGORIES.find((c) => c.id.toLowerCase() === categoryId.toLowerCase());
  const base = found?.matchValues ?? [categoryId];
  const variants = new Set<string>();
  for (const v of base) {
    variants.add(v.toLowerCase());
    variants.add(v.charAt(0).toUpperCase() + v.slice(1));
    variants.add(v.toUpperCase());
  }
  return [...variants];
}

/** Maps a stored `posts.domain` or `updates.category_id` value back to its topic, if any. */
export function categoryForDomainValue(value?: string | null): Topic | undefined {
  if (!value) return undefined;
  const v = value.toLowerCase().trim();
  return TOPICS.find((c) => c.id === v || c.matchValues.includes(v));
}

export function getDomain(id: string): DomainDefinition | undefined {
  return DOMAINS.find((d) => d.id === id);
}

/** Display label for a stored topic value, or null when there is no known topic. */
export function categoryLabel(value?: string | null): string | null {
  return categoryForDomainValue(value)?.name ?? null;
}
