import { createPost } from './postService';

export const ITEM_TYPE_LABELS: Record<string, string> = {
  project: 'Shared a project',
  experience: 'Shared an experience',
  education: 'Shared an education milestone',
  certification: 'Shared a certification',
  achievement: 'Shared an achievement'
};

export const ITEM_TYPE_ICONS: Record<string, string> = {
  project: '📁',
  experience: '💼',
  education: '🎓',
  certification: '📜',
  achievement: '🏆'
};

export interface ExtractedItemDetails {
  title: string;
  subtitle: string;
  description: string;
  tags: string[];
  link: string | null;
  imageUrl: string | null;
  date: string;
}

/**
 * Format item details into a standardized metadata snapshot
 */
export function extractItemDetails(itemType: string, item: any): ExtractedItemDetails {
  if (!item) {
    return {
      title: '',
      subtitle: '',
      description: '',
      tags: [],
      link: null,
      imageUrl: null,
      date: ''
    };
  }

  switch (itemType) {
    case 'project':
      return {
        title: item.title || 'Untitled Project',
        subtitle: item.project_url || item.projectUrl || '',
        description: item.description || '',
        tags: Array.isArray(item.technologies) ? item.technologies : [],
        link: item.project_url || item.projectUrl || null,
        imageUrl: item.image_url || item.imageUrl || null,
        date: item.is_current ? 'In Progress' : (item.end_date || item.start_date || '')
      };

    case 'experience':
      return {
        title: item.role || item.job_title || 'Position',
        subtitle: `${item.organization || item.company || ''}${item.location ? ` • ${item.location}` : ''}`,
        description: item.description || '',
        tags: Array.isArray(item.skills) ? item.skills : [],
        link: null,
        imageUrl: null,
        date: item.is_current ? 'Present' : (item.end_date || item.start_date || '')
      };

    case 'education':
      return {
        title: `${item.degree || 'Degree'}${item.field_of_study ? ` in ${item.field_of_study}` : ''}`,
        subtitle: `${item.institution || 'Institution'}${item.location ? ` • ${item.location}` : ''}`,
        description: item.description || '',
        tags: Array.isArray(item.skills) ? item.skills : [],
        link: null,
        imageUrl: null,
        date: item.is_current ? 'Currently Studying' : (item.end_date || item.start_date || '')
      };

    case 'certification':
      return {
        title: item.name || 'Certification',
        subtitle: `Issued by ${item.issuer || 'Issuer'}`,
        description: item.credential_id ? `Credential ID: ${item.credential_id}` : '',
        tags: Array.isArray(item.skills) ? item.skills : [],
        link: item.credential_url || item.credentialUrl || null,
        imageUrl: item.image_url || item.imageUrl || null,
        date: item.issue_date || item.issueDate || ''
      };

    case 'achievement':
      return {
        title: item.title || 'Achievement',
        subtitle: item.organization ? `Conferred by ${item.organization}` : '',
        description: item.description || '',
        tags: Array.isArray(item.skills) ? item.skills : [],
        link: item.credential_url || item.proof_url || null,
        imageUrl: item.image_url || item.imageUrl || null,
        date: item.achievement_date || item.date || ''
      };

    default:
      return {
        title: item.title || item.name || 'Profile Item',
        subtitle: '',
        description: item.description || '',
        tags: [],
        link: null,
        imageUrl: null,
        date: ''
      };
  }
}

/** What a post says about the profile item it shares. The author wrote it, so every field is checked before it is shown. */
export interface ProfileItemRef {
  source_type: string;
  share_label: string;
  icon: string;
  title: string;
  subtitle: string;
  description: string;
  status: string;
  tags: string[];
  link: string | null;
  image_url: string | null;
}

export interface ParsedProfileItemRef {
  caption: string;
  itemRef: ProfileItemRef | null;
}

const MARKER = /<!--SYNC_ITEM_REF:([\s\S]*?)-->/;
const text = (v: unknown, max = 5000): string => (typeof v === 'string' ? v.slice(0, max) : '');
const webAddress = (v: unknown): string | null => (typeof v === 'string' && /^https?:\/\/\S+$/i.test(v.trim()) ? v.trim() : null);

/** "<", ">" and "&" are written as JSON escapes, so a description that contains "-->" cannot end the marker early. */
export const profileItemMarker = (ref: Record<string, unknown>): string =>
  `<!--SYNC_ITEM_REF:${JSON.stringify(ref).replace(/[<>&]/g, (c) => `\\u00${c.charCodeAt(0).toString(16)}`)}-->`;

/**
 * Parse a post content string to check for an attached profile item snapshot
 */
export function parseProfileItemRef(content: string | null | undefined): ParsedProfileItemRef {
  if (!content || typeof content !== 'string') return { caption: '', itemRef: null };
  const match = content.match(MARKER);
  if (!match) return { caption: content.trim(), itemRef: null };

  const caption = content.replace(MARKER, '').trim();
  let raw: unknown;
  try {
    raw = JSON.parse(match[1]);
  } catch {
    return { caption, itemRef: null };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { caption, itemRef: null };
  const ref = raw as Record<string, unknown>;
  return {
    caption,
    itemRef: {
      source_type: text(ref.source_type, 60),
      share_label: text(ref.share_label, 120),
      icon: text(ref.icon, 16),
      title: text(ref.title, 300),
      subtitle: text(ref.subtitle, 300),
      description: text(ref.description),
      status: text(ref.status, 60),
      tags: Array.isArray(ref.tags) ? ref.tags.filter((t): t is string => typeof t === 'string').slice(0, 30) : [],
      link: webAddress(ref.link),
      image_url: webAddress(ref.image_url)
    }
  };
}

/** The same post with other words; a shared profile item stays attached. */
export const replaceCaption = (content: string, caption: string): string =>
  [caption.trim(), content.match(MARKER)?.[0]].filter(Boolean).join('\n\n');

export interface CreateProfileItemPostParams {
  /** See createPost. */
  id: string;
  userId: string;
  itemType: string;
  item: any;
  caption?: string;
  domain: string;
}

/**
 * Create a real Supabase feed post based on a profile item
 */
export async function createProfileItemPost({
  id,
  userId,
  itemType,
  item,
  caption = '',
  domain
}: CreateProfileItemPostParams) {
  if (!userId || !itemType || !item?.id) {
    throw new Error('User ID, item type, and valid item record are required to create a post.');
  }

  const details = extractItemDetails(itemType, item);
  const shareLabel = ITEM_TYPE_LABELS[itemType] || 'Shared a profile item';

  const metadata = {
    source_type: itemType,
    source_id: item.id,
    owner_id: userId,
    share_label: shareLabel,
    icon: ITEM_TYPE_ICONS[itemType] || '📌',
    title: details.title,
    subtitle: details.subtitle,
    description: details.description,
    tags: details.tags,
    link: details.link,
    image_url: details.imageUrl,
    date: details.date,
    created_at: new Date().toISOString()
  };

  const userCaption = caption ? caption.trim() : '';
  const postTitle = `${shareLabel}: ${details.title}`;
  const serializedMetadata = profileItemMarker(metadata);

  // Content includes the user caption (or announcement fallback) + metadata comment
  const contentString = userCaption
    ? `${userCaption}\n\n${serializedMetadata}`
    : `${shareLabel}: ${details.title}\n\n${serializedMetadata}`;

  const postPayload = {
    id,
    authorId: userId,
    domain,
    title: postTitle,
    content: contentString,
    imageUrl: details.imageUrl || null
  };

  const createdPost = await createPost(postPayload);
  return createdPost;
}

export interface ShareUpdateToFeedParams {
  /** See createPost. */
  id: string;
  userId: string;
  update: any;
  itemType: string;
  item: any;
  caption?: string;
  domain: string;
}

/**
 * Share a specific progress update to the main Feed
 */
export async function shareUpdateToFeed({
  id,
  userId,
  update,
  itemType,
  item,
  caption = '',
  domain
}: ShareUpdateToFeedParams) {
  if (!userId || !update?.id || !item?.id) {
    throw new Error('User ID, update record, and parent item record are required to share an update.');
  }

  const details = extractItemDetails(itemType, item);
  const shareLabel = `Shared an update on ${itemType}`;

  const metadata = {
    source_type: `${itemType}_update`,
    source_id: update.id,
    parent_id: item.id,
    owner_id: userId,
    share_label: shareLabel,
    icon: ITEM_TYPE_ICONS[itemType] || '📌',
    title: update.title || `Update on ${details.title}`,
    subtitle: `${details.title} (${update.status || 'Updated'})`,
    description: update.content || '',
    status: update.status || 'In Progress',
    image_url: update.image_url || null,
    date: update.created_at || new Date().toISOString()
  };

  const userCaption = caption ? caption.trim() : '';
  const postTitle = `Update: ${metadata.title}`;
  const serializedMetadata = profileItemMarker(metadata);

  const contentString = userCaption
    ? `${userCaption}\n\n${serializedMetadata}`
    : `📢 ${shareLabel}: ${metadata.title}\n\n${serializedMetadata}`;

  const postPayload = {
    id,
    authorId: userId,
    domain,
    title: postTitle,
    content: contentString,
    imageUrl: update.image_url || null
  };

  const createdPost = await createPost(postPayload);
  return createdPost;
}
