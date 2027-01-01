import React, { useState } from 'react';
import SearchModeSelector from '../components/SearchModeSelector';
import SearchInput from '../components/SearchInput';
import ProfileSearchResults, { SearchProfileUser } from '../components/ProfileSearchResults';
import DomainSearchResults from '../components/DomainSearchResults';
import JobSearchResults from '../components/JobSearchResults';
import EmptySearchState from '../components/EmptySearchState';
import TopicFilter from '../components/topics/TopicFilter';

import { domains as allDomains } from '../data/mockData';
import { categoryLabel, storyTimeLeft } from '@sinc/shared';
import type { OpportunityItem } from '../components/JobSearchResults';

// Job listings have no backend table yet. Until one exists, the Jobs tab shows an honest
// "coming soon" state instead of the fabricated listings it used to render.
const allOpportunities: OpportunityItem[] = [];
import type { FormattedPost } from '../lib/postService';
import type { UpdateRecord } from '../lib/updatesService';
import { useSearch, useSettled } from '../lib/searchService';
import LinkedStory from '../components/LinkedStory';
import { MoreResults, ResultCard, ResultsFailed, ResultsLoading } from '../components/search/Results';
import { useAuth } from '../context/AuthContext';
import {
  Users,
  Compass,
  FileText,
  Briefcase,
  CircleDashed,
  type LucideIcon
} from 'lucide-react';

export interface SearchProps {
  /** What to look for at once, for example from the quick search. */
  initialQuery?: string;
  onSelectDomain?: (domain: any) => void;
  onSelectProfile?: (user: SearchProfileUser) => void;
  onNavigateToPostView?: (postId: string, options?: { activeTab?: string; initialPost?: any }) => void;
}

function formatTimeAgo(isoString?: string | null): string {
  if (!isoString) return 'Just now';
  const diffMs = Date.now() - new Date(isoString).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

/** How many of each kind the overview shows. */
const OVERVIEW = 4;

function Section({ icon: Icon, title, more, onMore, children }: { icon: LucideIcon; title: string; more: string | false; onMore: () => void; children: React.ReactNode }) {
  return (
    <section className="search-overview-section">
      <div className="overview-section-header">
        <div className="header-left">
          <Icon size={16} className="text-blue" aria-hidden="true" />
          <h3>{title}</h3>
        </div>
        {more && <button type="button" className="see-all-link" onClick={onMore}>{more}</button>}
      </div>
      {children}
    </section>
  );
}

export default function Search({ initialQuery = '', onSelectDomain, onSelectProfile, onNavigateToPostView }: SearchProps) {
  const { user: currentUser } = useAuth();
  const currentUserId = currentUser?.id;

  const [searchMode, setSearchMode] = useState<'all' | 'profile' | 'post' | 'update' | 'domain' | 'job'>('all');
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [selectedJob, setSelectedJob] = useState<any>(null);
  const [topic, setTopic] = useState('all');
  const [openUpdate, setOpenUpdate] = useState<string | null>(null);

  const settled = useSettled(searchQuery.trim());
  const wants = (mode: string) => ({ enabled: searchMode === mode || searchMode === 'all', limit: searchMode === 'all' ? OVERVIEW : 20, userId: currentUserId });
  const people = useSearch('profile', settled, wants('profile'));
  const posts = useSearch('post', settled, { ...wants('post'), topic: searchMode === 'post' ? topic : 'all' });
  const updates = useSearch('update', settled, wants('update'));

  const handleModeChange = (mode: string) => {
    setSearchMode(mode as any);
    setSelectedJob(null);
  };

  const getPlaceholder = () => {
    switch (searchMode) {
      case 'profile':
        return 'Search people by name, @username, skill, or role...';
      case 'post':
        return 'Search posts by word, author, topic or code language...';
      case 'update':
        return 'Search updates by word, author or topic...';
      case 'domain':
        return 'Search domains & hubs...';
      case 'job':
        return 'Search jobs, internships, or roles...';
      default:
        return 'Search people, posts, updates and domains...';
    }
  };

  const qClean = searchQuery.replace(/^@/, '').toLowerCase().trim();

  const postCard = (post: FormattedPost) => (
    <ResultCard
      key={post.id}
      tag={categoryLabel(post.domain) ?? undefined}
      time={formatTimeAgo(post.created_at)}
      title={post.title}
      text={post.content || post.code_snippet || post.link_url || (post.media_type === 'video' ? 'Video' : 'Photo')}
      author={post.author}
      authorId={post.user_id}
      action="Open post"
      onOpen={() => onNavigateToPostView?.(post.id, { activeTab: 'search', initialPost: post })}
    />
  );
  const updateCard = (update: UpdateRecord) => (
    <ResultCard
      key={update.id}
      tag={categoryLabel(update.category_id) ?? undefined}
      time={storyTimeLeft(update.expires_at)}
      text={update.content || (update.media_type === 'video' ? 'Video' : 'Photo')}
      author={update.profile?.name ?? 'Member'}
      authorId={update.user_id}
      action="Open update"
      onOpen={() => setOpenUpdate(update.id)}
    />
  );

  // Filter domains
  const filteredDomains = allDomains.filter((d) => {
    if (!qClean) return true;
    const matchName = d.name.toLowerCase().includes(qClean);
    const matchDesc = d.feed?.descriptionTop?.toLowerCase().includes(qClean);
    return matchName || matchDesc;
  });

  // Filter jobs
  const filteredOpportunities = allOpportunities.filter((j: any) => {
    if (!qClean) return true;
    const matchTitle = j.title?.toLowerCase().includes(qClean);
    const matchRole = j.role?.toLowerCase().includes(qClean);
    const matchPos = j.position?.toLowerCase().includes(qClean);
    const matchDomain = j.domainName?.toLowerCase().includes(qClean);
    const matchCompany = j.company?.toLowerCase().includes(qClean);
    const matchSkill = j.skills?.some((s: string) => s.toLowerCase().includes(qClean));
    const matchDesc = j.description?.toLowerCase().includes(qClean);
    return (
      matchTitle ||
      matchRole ||
      matchPos ||
      matchDomain ||
      matchCompany ||
      matchSkill ||
      matchDesc
    );
  });

  const renderContent = () => {
    if (searchMode === 'job' && selectedJob) {
      return (
        <JobSearchResults
          selectedJob={selectedJob}
          onBackToResults={() => setSelectedJob(null)}
        />
      );
    }

    // ALL RESULTS OVERVIEW TAB
    if (searchMode === 'all') {
      const found = [people, posts, updates];
      const loading = found.some((r) => r.isPending);
      const hasDomains = filteredDomains.length > 0;
      const hasJobs = filteredOpportunities.length > 0;

      if (found.every((r) => r.isError)) return <ResultsFailed onRetry={() => found.forEach((r) => void r.refetch())} />;
      if (!loading && !hasDomains && !hasJobs && found.every((r) => !r.items.length) && searchQuery.trim()) {
        return <EmptySearchState isNoResults query={searchQuery} mode={searchMode} onClear={() => setSearchQuery('')} />;
      }

      return (
        <div className="search-overview-container" aria-busy={found.some((r) => r.isPlaceholderData)}>
          {people.items.length > 0 && (
            <Section icon={Users} title="People" more={people.hasNextPage && 'See all people'} onMore={() => setSearchMode('profile')}>
              <ProfileSearchResults users={people.items.slice(0, OVERVIEW)} onSelectProfile={onSelectProfile} currentUserId={currentUserId} />
            </Section>
          )}
          {posts.items.length > 0 && (
            <Section icon={FileText} title="Posts" more={posts.hasNextPage && 'See all posts'} onMore={() => setSearchMode('post')}>
              <div className="search-posts-grid">{posts.items.slice(0, OVERVIEW).map(postCard)}</div>
            </Section>
          )}
          {updates.items.length > 0 && (
            <Section icon={CircleDashed} title="Updates" more={updates.hasNextPage && 'See all updates'} onMore={() => setSearchMode('update')}>
              <div className="search-posts-grid">{updates.items.slice(0, OVERVIEW).map(updateCard)}</div>
            </Section>
          )}
          {loading && <ResultsLoading label="Searching" rows={3} />}

          {/* Top Domains Matches */}
          {hasDomains && (
            <section className="search-overview-section">
              <div className="overview-section-header">
                <div className="header-left">
                  <Compass size={16} className="text-blue" />
                  <h3>Domains & Hubs ({filteredDomains.length})</h3>
                </div>
                {filteredDomains.length > 3 && (
                  <button type="button" className="see-all-link" onClick={() => setSearchMode('domain')}>
                    See all domains
                  </button>
                )}
              </div>
              <DomainSearchResults
                domains={filteredDomains.slice(0, 4)}
                onSelectDomain={onSelectDomain}
              />
            </section>
          )}

          {/* Top Jobs Matches */}
          {hasJobs && (
            <section className="search-overview-section">
              <div className="overview-section-header">
                <div className="header-left">
                  <Briefcase size={16} className="text-blue" />
                  <h3>Opportunities ({filteredOpportunities.length})</h3>
                </div>
                {filteredOpportunities.length > 3 && (
                  <button type="button" className="see-all-link" onClick={() => setSearchMode('job')}>
                    See all jobs
                  </button>
                )}
              </div>
              <JobSearchResults
                opportunities={filteredOpportunities.slice(0, 3)}
                onSelectJob={(job) => setSelectedJob(job)}
              />
            </section>
          )}
        </div>
      );
    }

    if (searchMode === 'profile' || searchMode === 'post' || searchMode === 'update') {
      const list = { profile: people, post: posts, update: updates }[searchMode];
      const inTopic = searchMode === 'post' && topic !== 'all' && !searchQuery.trim();
      // The filter stays in one place, so the keyboard stays on the chosen topic while posts load.
      return (
        <div className="search-posts-stream" aria-busy={list.isPlaceholderData}>
          {searchMode === 'post' && <TopicFilter value={topic} onChange={setTopic} />}
          {list.isPending && <ResultsLoading label="Searching" />}
          {list.isError && !list.items.length && <ResultsFailed onRetry={() => void list.refetch()} />}
          {list.isSuccess && !list.items.length && (inTopic ? (
            <div className="search-empty-state">
              <p className="empty-title">No posts in {categoryLabel(topic)} yet</p>
              <p className="empty-subtitle">Choose another topic, or write the first one.</p>
            </div>
          ) : searchMode === 'update' && !searchQuery.trim() ? (
            <div className="search-empty-state">
              <p className="empty-title">No updates right now</p>
              <p className="empty-subtitle">Updates can be seen for 24 hours.</p>
            </div>
          ) : (
            <EmptySearchState isNoResults query={searchQuery} mode={searchMode} onClear={() => setSearchQuery('')} />
          ))}
          {searchMode === 'profile' && people.items.length > 0 && <ProfileSearchResults users={people.items} onSelectProfile={onSelectProfile} currentUserId={currentUserId} />}
          {searchMode === 'post' && posts.items.map(postCard)}
          {searchMode === 'update' && updates.items.map(updateCard)}
          {list.items.length > 0 && <MoreResults {...list} />}
        </div>
      );
    }

    if (searchMode === 'domain') {
      if (!searchQuery.trim()) {
        return <DomainSearchResults domains={filteredDomains} onSelectDomain={onSelectDomain} />;
      }
      if (filteredDomains.length === 0) {
        return <EmptySearchState isNoResults query={searchQuery} mode={searchMode} onClear={() => setSearchQuery('')} />;
      }
      return (
        <DomainSearchResults
          domains={filteredDomains}
          onSelectDomain={onSelectDomain}
        />
      );
    }

    if (searchMode === 'job') {
      if (allOpportunities.length === 0) {
        return (
          <div className="sinc-empty-state" role="status">
            <h3 className="sinc-empty-state-title">Job listings are coming soon</h3>
            <p className="sinc-empty-state-body">
              Opportunities are shared in each domain&rsquo;s <strong>Work &amp; Jobs</strong> channel for now.
            </p>
          </div>
        );
      }
      if (!searchQuery.trim()) {
        return (
          <JobSearchResults
            opportunities={filteredOpportunities}
            onSelectJob={(job) => setSelectedJob(job)}
          />
        );
      }
      if (filteredOpportunities.length === 0) {
        return <EmptySearchState isNoResults query={searchQuery} mode={searchMode} onClear={() => setSearchQuery('')} />;
      }
      return (
        <JobSearchResults
          opportunities={filteredOpportunities}
          onSelectJob={(job) => setSelectedJob(job)}
        />
      );
    }

    return null;
  };

  return (
    <div className="search-page-container">
      <div className="search-panel-card">
        {/* Search Header Bar */}
        <div className="search-header-area">
          <div className="search-page-heading-row">
            <h1 className="search-title">Search</h1>
          </div>

          <SearchModeSelector
            activeMode={searchMode}
            onSelectMode={handleModeChange}
          />

          <SearchInput
            value={searchQuery}
            onChange={(val) => {
              setSearchQuery(val);
              if (selectedJob) setSelectedJob(null);
            }}
            onClear={() => {
              setSearchQuery('');
              if (selectedJob) setSelectedJob(null);
            }}
            placeholder={getPlaceholder()}
          />
        </div>

        {/* Search Results Area */}
        <div className="search-body-area">{renderContent()}</div>
      </div>
      {openUpdate && <LinkedStory id={openUpdate} onClose={() => setOpenUpdate(null)} />}
    </div>
  );
}
