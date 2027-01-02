import { ArrowLeft } from 'lucide-react';
import React, { useState, useEffect, useRef } from 'react';
import ReportDialog from '../components/moderation/ReportDialog';
import ChatInput from '../components/ChatInput';
import { useAuth } from '../context/AuthContext';
import { checkIsDomainMember } from '../lib/domainUtils';
import {
  getDomainMessages,
  sendDomainMessage,
  subscribeToDomainChannel,
  FormattedDomainMessage
} from '../messaging/services/domainMessageService';
import VerifiedBadge from '@/components/common/VerifiedBadge';

export interface DomainChatProps {
  onBack?: () => void;
  domain?: {
    id?: string;
    name?: string;
    [key: string]: any;
  } | null;
  channel?: {
    id?: string;
    title?: string;
    [key: string]: any;
  } | null;
  channelTitle?: string;
}

export default function DomainChat({ onBack, domain, channel, channelTitle }: DomainChatProps) {
  const { user: currentUser } = useAuth();
  const [messages, setMessages] = useState<FormattedDomainMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [sendError, setSendError] = useState<string | null>(null);
  const [reportMessageId, setReportMessageId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const domainName = domain ? domain.name || 'Domain' : 'Domain';
  const domainId = domain?.id || 'tech';
  const rawChannelTitle = channel ? (channel.title || 'General').replace(/^[^a-zA-Z0-9]+/, '') : 'General';
  const channelId = channel?.id || 'general';
  const displayTitle = channelTitle || `${domainName} / ${rawChannelTitle}`;

  // Only members of the hub take part in its conversations.
  const isMember = checkIsDomainMember((currentUser as any)?.domains || [], domainId, domainName);

  // Load existing persistent messages & subscribe to realtime delivery
  useEffect(() => {
    let isMounted = true;
    setLoading(true);
    setSendError(null);

    // 1. Fetch persistent messages
    async function fetchHistory() {
      const { messages: historyMessages, error } = await getDomainMessages(
        domainId,
        channelId,
        currentUser?.id
      );

      if (isMounted) {
        setMessages(historyMessages);
        setLoadFailed(!!error);
        setLoading(false);
      }
    }

    fetchHistory();

    // 2. Realtime subscription (saved rows)
    const unsubscribe = subscribeToDomainChannel({
      domainId,
      channelId,
      currentUserId: currentUser?.id,
      onMessage: (newMsg: FormattedDomainMessage) => {
        if (!isMounted) return;
        setMessages((prev) => {
          if (prev.some((m) => m.id === newMsg.id)) return prev;
          return [...prev, newMsg];
        });
      },
      // Sent while the connection was lost: added to what is on the screen.
      onMissed: () => void getDomainMessages(domainId, channelId, currentUser?.id).then(({ messages: latest }) => {
        if (!isMounted) return;
        setMessages((prev) => {
          const have = new Set(prev.map((m) => m.id));
          return [...prev, ...latest.filter((m) => !have.has(m.id))].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
        });
      })
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [domainId, channelId, currentUser?.id, attempt]);

  // Auto-scroll on new messages
  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  const handleSendMessage = async (text: string) => {
    if (!text || !text.trim() || !currentUser?.id) return;
    setSendError(null);

    const { success, message, error } = await sendDomainMessage({
      domainId,
      channelId,
      userId: currentUser.id,
      content: text,
      senderProfile: currentUser
    });

    if (message) {
      // The saved row may have arrived over the live connection already.
      setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]));
    }
    if (!success) {
      console.warn('[DomainChat] Message not sent:', error?.message || error);
      setSendError(error?.code === '42501' ? `Join ${domainName} to write here.` : error?.message || 'The message could not be sent.');
    }
  };

  const handleRetry = (msg: FormattedDomainMessage) => {
    setMessages((prev) => prev.filter((m) => m.id !== msg.id));
    void handleSendMessage(msg.text);
  };

  // Domain Security Enforcement UI
  if (!isMember) {
    return (
      <div className="main-content">
        <div className="content-card" style={{ textAlign: 'center', padding: '40px 20px' }}>
          {onBack && (
            <button type="button" className="back-btn sinc-back-link" onClick={onBack}>
              <ArrowLeft size={18} aria-hidden="true" />
              <span>Channels</span>
            </button>
          )}
          <div style={{ fontSize: '36px', marginBottom: '12px' }}>🔒</div>
          <h2 style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text-primary)', margin: '0 0 8px 0' }}>
            Domain Membership Required
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '13.5px', maxWidth: '420px', margin: '0 auto 16px auto', lineHeight: '1.5' }}>
            You must be a member of the <strong>{domainName}</strong> domain to access this conversation channel.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="main-content">
      <div className="content-card" style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: '520px' }}>
        {onBack && (
          <button type="button" className="back-btn sinc-back-link" onClick={onBack}>
            <ArrowLeft size={18} aria-hidden="true" />
            <span>Channels</span>
          </button>
        )}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px', marginBottom: '12px' }}>
          <div>
            <h2 className="page-title" style={{ margin: 0, fontSize: '17px' }}>{displayTitle}</h2>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
              Real-time member discussions & announcements
            </div>
          </div>
          <span style={{ fontSize: '11.5px', color: 'var(--text-link)', backgroundColor: 'var(--sinc-brand-surface)', padding: '3px 8px', borderRadius: '6px', fontWeight: 700 }}>
            Member Channel
          </span>
        </div>

        {sendError && (
          <div
            style={{
              padding: '8px 12px',
              backgroundColor: 'var(--sinc-danger-surface)',
              color: 'var(--sinc-danger)',
              borderRadius: '8px',
              fontSize: '12.5px',
              marginBottom: '10px'
            }}
          >
            {sendError}
          </div>
        )}

        <div className="chat-messages-area" style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px', padding: '10px 0' }}>
          {loading ? (
            <div className="chat-stream-skeleton" role="status" aria-label="Loading messages">{[56, 38, 64, 30].map((w) => <span key={w} className="chat-skeleton" style={{ width: `${w}%` }} />)}</div>
          ) : loadFailed ? (
            <div role="alert" style={{ padding: '24px', color: 'var(--text-muted)', fontSize: '13px', textAlign: 'center' }}>
              The messages could not be loaded.{' '}
              <button type="button" className="sinc-inline-action" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
            </div>
          ) : messages.length === 0 ? (
            <div style={{ padding: '24px', color: 'var(--text-muted)', fontSize: '13px', textAlign: 'center' }}>
              Welcome to the <strong>{displayTitle}</strong> domain group conversation! Send the first message.
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`message-bubble ${msg.type}`}
                style={{
                  maxWidth: '75%',
                  alignSelf: msg.type === 'sent' ? 'flex-end' : 'flex-start',
                  backgroundColor: msg.type === 'sent' ? 'var(--sinc-brand)' : 'var(--bg-surface-secondary)',
                  color: msg.type === 'sent' ? '#ffffff' : 'var(--text-primary)',
                  borderRadius: msg.type === 'sent' ? '14px 14px 2px 14px' : '14px 14px 14px 2px',
                  padding: '10px 14px',
                  fontSize: '13.5px',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
                }}
              >
                {msg.type === 'received' && (
                  <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '4px' }}>
                    {msg.senderName} <VerifiedBadge userId={msg.userId} size={13} />
                  </div>
                )}
                <div>{msg.text}</div>
                {!msg.isPersisted && (
                  <div style={{ fontSize: '11px', marginTop: '4px' }}>
                    Not sent.{' '}
                    <button type="button" onClick={() => handleRetry(msg)} style={{ background: 'none', border: 'none', padding: 0, color: 'inherit', font: 'inherit', textDecoration: 'underline', cursor: 'pointer' }}>Try again</button>
                  </div>
                )}
                {msg.isPersisted && msg.createdAt && (
                  <div
                    style={{
                      fontSize: '10px',
                      opacity: 0.7,
                      textAlign: 'right',
                      marginTop: '4px'
                    }}
                  >
                    {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                )}
                {msg.type === 'received' && /^[0-9a-f-]{36}$/i.test(String(msg.id)) && (
                  <button
                    type="button"
                    className="sinc-inline-action"
                    onClick={() => setReportMessageId(String(msg.id))}
                    aria-label={`Report message from ${msg.senderName || 'this member'}`}
                  >
                    Report
                  </button>
                )}
              </div>
            ))
          )}
          <div ref={messagesEndRef} />
        </div>

        <div style={{ marginTop: 'auto', paddingTop: '10px' }}>
          <ChatInput placeholder={`Message in ${rawChannelTitle}...`} onSendMessage={handleSendMessage} />
        </div>
      </div>
      {reportMessageId && (
        <ReportDialog open targetType="domain_message" targetId={reportMessageId} onClose={() => setReportMessageId(null)} />
      )}
    </div>
  );
}
