
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "admin_log": {
                  Row: {
                    "action": string,"actor_id": string | null,"actor_role": string | null,"actor_username": string | null,"created_at": string,"details": NonNullable<Json>,"id": string,"reason": string | null,"request_id": string,"result": string,"target_id": string | null,"target_username": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"actor_role"?: string | null,"actor_username"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"id"?: string,"reason"?: string | null,"request_id": string,"result"?: string,"target_id"?: string | null,"target_username"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"actor_role"?: string | null,"actor_username"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"id"?: string,"reason"?: string | null,"request_id"?: string,"result"?: string,"target_id"?: string | null,"target_username"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"admin_operations": {
                  Row: {
                    "action": string,"attempts": number,"created_at": string,"created_by": string,"details": NonNullable<Json>,"finished_at": string | null,"id": string,"kind": string,"reason": string | null,"request_id": string,"started_at": string | null,"status": string,"target_id": string | null,"target_username": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"attempts"?: number,"created_at"?: string,"created_by": string,"details"?: NonNullable<Json>,"finished_at"?: string | null,"id"?: string,"kind": string,"reason"?: string | null,"request_id": string,"started_at"?: string | null,"status"?: string,"target_id"?: string | null,"target_username"?: string | null
                  }
                  Update: {
                    "action"?: string,"attempts"?: number,"created_at"?: string,"created_by"?: string,"details"?: NonNullable<Json>,"finished_at"?: string | null,"id"?: string,"kind"?: string,"reason"?: string | null,"request_id"?: string,"started_at"?: string | null,"status"?: string,"target_id"?: string | null,"target_username"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"blocked_users": {
                  Row: {
                    "blocked_user_id": string,"blocker_user_id": string,"created_at": string,"id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "blocked_user_id": string,"blocker_user_id": string,"created_at"?: string,"id"?: string
                  }
                  Update: {
                    "blocked_user_id"?: string,"blocker_user_id"?: string,"created_at"?: string,"id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "blocked_users_blocked_fkey"
      columns: ["blocked_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "blocked_users_blocker_fkey"
      columns: ["blocker_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"comment_likes": {
                  Row: {
                    "comment_id": string,"created_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "comment_id": string,"created_at"?: string,"user_id": string
                  }
                  Update: {
                    "comment_id"?: string,"created_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "comment_likes_comment_id_fkey"
      columns: ["comment_id"]
isOneToOne: false
      referencedRelation: "post_comments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "comment_likes_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"content_reports": {
                  Row: {
                    "created_at": string,"details": string | null,"id": string,"origin": string,"raised_by": string | null,"reason": string,"reporter_id": string | null,"resolution_note": string | null,"reviewed_at": string | null,"status": string,"target_id": string,"target_type": string,"target_user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"details"?: string | null,"id"?: string,"origin"?: string,"raised_by"?: string | null,"reason": string,"reporter_id"?: string | null,"resolution_note"?: string | null,"reviewed_at"?: string | null,"status"?: string,"target_id": string,"target_type": string,"target_user_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"details"?: string | null,"id"?: string,"origin"?: string,"raised_by"?: string | null,"reason"?: string,"reporter_id"?: string | null,"resolution_note"?: string | null,"reviewed_at"?: string | null,"status"?: string,"target_id"?: string,"target_type"?: string,"target_user_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"conversation_members": {
                  Row: {
                    "conversation_id": string,"created_at": string | null,"id": string,"last_delivered_at": string | null,"last_read_at": string | null,"role": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conversation_id": string,"created_at"?: string | null,"id"?: string,"last_delivered_at"?: string | null,"last_read_at"?: string | null,"role"?: string,"user_id": string
                  }
                  Update: {
                    "conversation_id"?: string,"created_at"?: string | null,"id"?: string,"last_delivered_at"?: string | null,"last_read_at"?: string | null,"role"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversation_members_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "conversation_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"conversation_settings": {
                  Row: {
                    "archived_at": string | null,"cleared_at": string | null,"conversation_id": string,"marked_unread": boolean,"muted_until": string | null,"pinned_at": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"cleared_at"?: string | null,"conversation_id": string,"marked_unread"?: boolean,"muted_until"?: string | null,"pinned_at"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "archived_at"?: string | null,"cleared_at"?: string | null,"conversation_id"?: string,"marked_unread"?: boolean,"muted_until"?: string | null,"pinned_at"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversation_settings_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "conversation_settings_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"conversations": {
                  Row: {
                    "created_at": string | null,"created_by": string | null,"id": string,"last_message_id": string | null,"name": string | null,"type": string,"updated_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string | null,"created_by"?: string | null,"id"?: string,"last_message_id"?: string | null,"name"?: string | null,"type"?: string,"updated_at"?: string | null
                  }
                  Update: {
                    "created_at"?: string | null,"created_by"?: string | null,"id"?: string,"last_message_id"?: string | null,"name"?: string | null,"type"?: string,"updated_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversations_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "fk_conversations_last_message"
      columns: ["last_message_id"]
isOneToOne: false
      referencedRelation: "messages"
      referencedColumns: ["id"]
    }
                  ]
                },"domain_messages": {
                  Row: {
                    "channel_id": string,"content": string,"created_at": string,"domain_id": string,"id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel_id": string,"content": string,"created_at"?: string,"domain_id": string,"id"?: string,"user_id": string
                  }
                  Update: {
                    "channel_id"?: string,"content"?: string,"created_at"?: string,"domain_id"?: string,"id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "domain_messages_user_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"domains": {
                  Row: {
                    "created_at": string,"description": string | null,"icon_type": string | null,"id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string | null,"icon_type"?: string | null,"id": string,"name": string
                  }
                  Update: {
                    "created_at"?: string,"description"?: string | null,"icon_type"?: string | null,"id"?: string,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"follow_requests": {
                  Row: {
                    "accepted_at": string | null,"created_at": string | null,"follower_user_id": string,"following_user_id": string,"id": string,"status": string,"updated_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"created_at"?: string | null,"follower_user_id": string,"following_user_id": string,"id"?: string,"status": string,"updated_at"?: string | null
                  }
                  Update: {
                    "accepted_at"?: string | null,"created_at"?: string | null,"follower_user_id"?: string,"following_user_id"?: string,"id"?: string,"status"?: string,"updated_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "follow_requests_follower_user_id_fkey"
      columns: ["follower_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "follow_requests_following_user_id_fkey"
      columns: ["following_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"member_notices": {
                  Row: {
                    "content_type": string | null,"created_at": string,"created_by": string | null,"id": string,"kind": string,"message": string,"read_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "content_type"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind": string,"message": string,"read_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "content_type"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind"?: string,"message"?: string,"read_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"member_suspensions": {
                  Row: {
                    "close_reason": string | null,"closed_at": string | null,"closed_by": string | null,"created_at": string,"created_by": string | null,"created_by_role": string,"ends_at": string | null,"id": string,"reason": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "close_reason"?: string | null,"closed_at"?: string | null,"closed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"created_by_role": string,"ends_at"?: string | null,"id"?: string,"reason": string,"user_id": string
                  }
                  Update: {
                    "close_reason"?: string | null,"closed_at"?: string | null,"closed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"created_by_role"?: string,"ends_at"?: string | null,"id"?: string,"reason"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"message_reactions": {
                  Row: {
                    "created_at": string,"emoji": string,"message_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"emoji": string,"message_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"emoji"?: string,"message_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "message_reactions_message_id_fkey"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "messages"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "message_reactions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"message_status": {
                  Row: {
                    "created_at": string,"id": string,"message_id": string,"status": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"message_id": string,"status"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"message_id"?: string,"status"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "fk_message_status_message"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "messages"
      referencedColumns: ["id"]
    }
                  ]
                },"messages": {
                  Row: {
                    "attachments": NonNullable<Json>,"client_id": string | null,"content": string,"conversation_id": string,"created_at": string | null,"deleted_at": string | null,"edited_at": string | null,"forwarded": boolean,"id": string,"kind": string,"reply_to_id": string | null,"sender_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attachments"?: NonNullable<Json>,"client_id"?: string | null,"content": string,"conversation_id": string,"created_at"?: string | null,"deleted_at"?: string | null,"edited_at"?: string | null,"forwarded"?: boolean,"id"?: string,"kind"?: string,"reply_to_id"?: string | null,"sender_id": string
                  }
                  Update: {
                    "attachments"?: NonNullable<Json>,"client_id"?: string | null,"content"?: string,"conversation_id"?: string,"created_at"?: string | null,"deleted_at"?: string | null,"edited_at"?: string | null,"forwarded"?: boolean,"id"?: string,"kind"?: string,"reply_to_id"?: string | null,"sender_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "messages_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "messages_reply_to_id_fkey"
      columns: ["reply_to_id"]
isOneToOne: false
      referencedRelation: "messages"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "messages_sender_id_fkey"
      columns: ["sender_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"moderation_blocked_terms": {
                  Row: {
                    "category": string,"created_at": string,"term": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category"?: string,"created_at"?: string,"term": string
                  }
                  Update: {
                    "category"?: string,"created_at"?: string,"term"?: string
                  }
                  Relationships: [
                    
                  ]
                },"notifications": {
                  Row: {
                    "actor_id": string,"comment_id": string | null,"created_at": string,"entity_id": string | null,"entity_type": string,"id": string,"is_read": boolean,"message": string,"recipient_id": string,"title": string,"type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id": string,"comment_id"?: string | null,"created_at"?: string,"entity_id"?: string | null,"entity_type"?: string,"id"?: string,"is_read"?: boolean,"message": string,"recipient_id": string,"title": string,"type": string
                  }
                  Update: {
                    "actor_id"?: string,"comment_id"?: string | null,"created_at"?: string,"entity_id"?: string | null,"entity_type"?: string,"id"?: string,"is_read"?: boolean,"message"?: string,"recipient_id"?: string,"title"?: string,"type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_comment_id_fkey"
      columns: ["comment_id"]
isOneToOne: false
      referencedRelation: "post_comments"
      referencedColumns: ["id"]
    }
                  ]
                },"post_comments": {
                  Row: {
                    "content": string,"created_at": string,"edited_at": string | null,"id": string,"parent_id": string | null,"post_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "content": string,"created_at"?: string,"edited_at"?: string | null,"id"?: string,"parent_id"?: string | null,"post_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "content"?: string,"created_at"?: string,"edited_at"?: string | null,"id"?: string,"parent_id"?: string | null,"post_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "post_comments_parent_id_fkey"
      columns: ["parent_id"]
isOneToOne: false
      referencedRelation: "post_comments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "post_comments_post_id_fkey"
      columns: ["post_id"]
isOneToOne: false
      referencedRelation: "posts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "post_comments_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"post_likes": {
                  Row: {
                    "created_at": string,"id": string,"post_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"post_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"post_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "post_likes_post_id_fkey"
      columns: ["post_id"]
isOneToOne: false
      referencedRelation: "posts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "post_likes_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"post_media": {
                  Row: {
                    "created_at": string,"display_order": number | null,"id": string,"media_type": string | null,"media_url": string,"post_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"display_order"?: number | null,"id"?: string,"media_type"?: string | null,"media_url": string,"post_id": string
                  }
                  Update: {
                    "created_at"?: string,"display_order"?: number | null,"id"?: string,"media_type"?: string | null,"media_url"?: string,"post_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "post_media_post_fkey"
      columns: ["post_id"]
isOneToOne: false
      referencedRelation: "posts"
      referencedColumns: ["id"]
    }
                  ]
                },"post_saves": {
                  Row: {
                    "created_at": string,"id": string,"post_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"post_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"post_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "post_saves_post_id_fkey"
      columns: ["post_id"]
isOneToOne: false
      referencedRelation: "posts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "post_saves_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"post_shares": {
                  Row: {
                    "created_at": string,"id": string,"post_id": string,"recipient_id": string,"sender_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"post_id": string,"recipient_id": string,"sender_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"post_id"?: string,"recipient_id"?: string,"sender_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "post_shares_post_id_fkey"
      columns: ["post_id"]
isOneToOne: false
      referencedRelation: "posts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "post_shares_recipient_id_fkey"
      columns: ["recipient_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "post_shares_sender_id_fkey"
      columns: ["sender_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"posts": {
                  Row: {
                    "allow_download": boolean,"allow_sharing": boolean,"code_language": string | null,"code_snippet": string | null,"comments_from": string,"content": string,"created_at": string,"domain": string | null,"edited_at": string | null,"hide_like_count": boolean,"id": string,"image_url": string | null,"is_private": boolean,"link_url": string | null,"location": string | null,"media_alt": (string)[],"media_hash": (string)[],"only_me": boolean,"post_type": string,"updated_at": string,"user_id": string,"video_cover": string | null,"video_url": string | null,"may_comment": boolean | null
                  }
                  ComputedFields: "may_comment"
                  Insert: {
                    "allow_download"?: boolean,"allow_sharing"?: boolean,"code_language"?: string | null,"code_snippet"?: string | null,"comments_from"?: string,"content"?: string,"created_at"?: string,"domain"?: string | null,"edited_at"?: string | null,"hide_like_count"?: boolean,"id"?: string,"image_url"?: string | null,"is_private"?: boolean,"link_url"?: string | null,"location"?: string | null,"media_alt"?: (string)[],"media_hash"?: (string)[],"only_me"?: boolean,"post_type"?: string,"updated_at"?: string,"user_id": string,"video_cover"?: string | null,"video_url"?: string | null
                  }
                  Update: {
                    "allow_download"?: boolean,"allow_sharing"?: boolean,"code_language"?: string | null,"code_snippet"?: string | null,"comments_from"?: string,"content"?: string,"created_at"?: string,"domain"?: string | null,"edited_at"?: string | null,"hide_like_count"?: boolean,"id"?: string,"image_url"?: string | null,"is_private"?: boolean,"link_url"?: string | null,"location"?: string | null,"media_alt"?: (string)[],"media_hash"?: (string)[],"only_me"?: boolean,"post_type"?: string,"updated_at"?: string,"user_id"?: string,"video_cover"?: string | null,"video_url"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "posts_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profile_achievements": {
                  Row: {
                    "created_at": string,"credential_id": string | null,"credential_url": string | null,"date": string | null,"description": string | null,"id": string,"image_url": string | null,"organization": string | null,"skills": (string)[],"title": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"credential_id"?: string | null,"credential_url"?: string | null,"date"?: string | null,"description"?: string | null,"id"?: string,"image_url"?: string | null,"organization"?: string | null,"skills"?: (string)[],"title": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"credential_id"?: string | null,"credential_url"?: string | null,"date"?: string | null,"description"?: string | null,"id"?: string,"image_url"?: string | null,"organization"?: string | null,"skills"?: (string)[],"title"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profile_achievements_user_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profile_certifications": {
                  Row: {
                    "created_at": string,"credential_id": string | null,"credential_url": string | null,"does_not_expire": boolean,"expiry_date": string | null,"id": string,"issue_date": string | null,"issuer": string,"media_url": string | null,"name": string,"skills": (string)[],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"credential_id"?: string | null,"credential_url"?: string | null,"does_not_expire"?: boolean,"expiry_date"?: string | null,"id"?: string,"issue_date"?: string | null,"issuer": string,"media_url"?: string | null,"name": string,"skills"?: (string)[],"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"credential_id"?: string | null,"credential_url"?: string | null,"does_not_expire"?: boolean,"expiry_date"?: string | null,"id"?: string,"issue_date"?: string | null,"issuer"?: string,"media_url"?: string | null,"name"?: string,"skills"?: (string)[],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profile_certifications_user_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profile_education": {
                  Row: {
                    "activities": string | null,"created_at": string,"degree": string | null,"description": string | null,"end_year": string | null,"field_of_study": string | null,"grade": string | null,"id": string,"institution": string,"is_current": boolean,"skills": (string)[],"start_year": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activities"?: string | null,"created_at"?: string,"degree"?: string | null,"description"?: string | null,"end_year"?: string | null,"field_of_study"?: string | null,"grade"?: string | null,"id"?: string,"institution": string,"is_current"?: boolean,"skills"?: (string)[],"start_year"?: string | null,"user_id": string
                  }
                  Update: {
                    "activities"?: string | null,"created_at"?: string,"degree"?: string | null,"description"?: string | null,"end_year"?: string | null,"field_of_study"?: string | null,"grade"?: string | null,"id"?: string,"institution"?: string,"is_current"?: boolean,"skills"?: (string)[],"start_year"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profile_education_user_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profile_experience": {
                  Row: {
                    "company": string,"created_at": string,"description": string | null,"employment_type": string | null,"end_date": string | null,"id": string,"is_current": boolean | null,"location": string | null,"role": string,"skills": (string)[],"start_date": string | null,"updated_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company": string,"created_at"?: string,"description"?: string | null,"employment_type"?: string | null,"end_date"?: string | null,"id"?: string,"is_current"?: boolean | null,"location"?: string | null,"role": string,"skills"?: (string)[],"start_date"?: string | null,"updated_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "company"?: string,"created_at"?: string,"description"?: string | null,"employment_type"?: string | null,"end_date"?: string | null,"id"?: string,"is_current"?: boolean | null,"location"?: string | null,"role"?: string,"skills"?: (string)[],"start_date"?: string | null,"updated_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profile_experience_user_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profile_item_updates": {
                  Row: {
                    "content": string | null,"created_at": string,"id": string,"image_url": string | null,"item_id": string,"item_type": string,"status": string,"title": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "content"?: string | null,"created_at"?: string,"id"?: string,"image_url"?: string | null,"item_id": string,"item_type": string,"status"?: string,"title"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "content"?: string | null,"created_at"?: string,"id"?: string,"image_url"?: string | null,"item_id"?: string,"item_type"?: string,"status"?: string,"title"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profile_item_updates_user_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profile_projects": {
                  Row: {
                    "created_at": string,"description": string | null,"id": string,"project_url": string | null,"repo_url": string | null,"role": string | null,"skills": (string)[] | null,"title": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string | null,"id"?: string,"project_url"?: string | null,"repo_url"?: string | null,"role"?: string | null,"skills"?: (string)[] | null,"title": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"description"?: string | null,"id"?: string,"project_url"?: string | null,"repo_url"?: string | null,"role"?: string | null,"skills"?: (string)[] | null,"title"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profile_projects_user_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "appearance": string,"avatar_url": string | null,"bio": string | null,"community_terms_accepted_at": string | null,"created_at": string | null,"domains": (string)[] | null,"first_name": string | null,"github_url": string | null,"id": string,"is_private": boolean,"is_verified": boolean,"languages": (string)[] | null,"last_name": string | null,"linkedin_url": string | null,"location": string | null,"location_city": string | null,"location_country": string | null,"location_state": string | null,"name": string,"onboarding_completed": boolean,"other_links": NonNullable<Json>,"portfolio_url": string | null,"profession_type": string | null,"professional_photo_url": string | null,"profile_setup_completed_steps": (number)[],"role": string | null,"skills": (string)[] | null,"skills_expertise": (string)[] | null,"skills_languages": (string)[] | null,"skills_soft": (string)[] | null,"skills_technical": (string)[] | null,"skills_technologies": (string)[] | null,"skills_tools": (string)[] | null,"updated_at": string | null,"username": string,"verification_status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "appearance"?: string,"avatar_url"?: string | null,"bio"?: string | null,"community_terms_accepted_at"?: string | null,"created_at"?: string | null,"domains"?: (string)[] | null,"first_name"?: string | null,"github_url"?: string | null,"id": string,"is_private"?: boolean,"is_verified"?: boolean,"languages"?: (string)[] | null,"last_name"?: string | null,"linkedin_url"?: string | null,"location"?: string | null,"location_city"?: string | null,"location_country"?: string | null,"location_state"?: string | null,"name": string,"onboarding_completed"?: boolean,"other_links"?: NonNullable<Json>,"portfolio_url"?: string | null,"profession_type"?: string | null,"professional_photo_url"?: string | null,"profile_setup_completed_steps"?: (number)[],"role"?: string | null,"skills"?: (string)[] | null,"skills_expertise"?: (string)[] | null,"skills_languages"?: (string)[] | null,"skills_soft"?: (string)[] | null,"skills_technical"?: (string)[] | null,"skills_technologies"?: (string)[] | null,"skills_tools"?: (string)[] | null,"updated_at"?: string | null,"username": string,"verification_status"?: string
                  }
                  Update: {
                    "appearance"?: string,"avatar_url"?: string | null,"bio"?: string | null,"community_terms_accepted_at"?: string | null,"created_at"?: string | null,"domains"?: (string)[] | null,"first_name"?: string | null,"github_url"?: string | null,"id"?: string,"is_private"?: boolean,"is_verified"?: boolean,"languages"?: (string)[] | null,"last_name"?: string | null,"linkedin_url"?: string | null,"location"?: string | null,"location_city"?: string | null,"location_country"?: string | null,"location_state"?: string | null,"name"?: string,"onboarding_completed"?: boolean,"other_links"?: NonNullable<Json>,"portfolio_url"?: string | null,"profession_type"?: string | null,"professional_photo_url"?: string | null,"profile_setup_completed_steps"?: (number)[],"role"?: string | null,"skills"?: (string)[] | null,"skills_expertise"?: (string)[] | null,"skills_languages"?: (string)[] | null,"skills_soft"?: (string)[] | null,"skills_technical"?: (string)[] | null,"skills_technologies"?: (string)[] | null,"skills_tools"?: (string)[] | null,"updated_at"?: string | null,"username"?: string,"verification_status"?: string
                  }
                  Relationships: [
                    
                  ]
                },"push_idempotency_keys": {
                  Row: {
                    "created_at": string,"expires_at": string,"idempotency_key": string,"result": Json | null,"state": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"expires_at": string,"idempotency_key": string,"result"?: Json | null,"state": string
                  }
                  Update: {
                    "created_at"?: string,"expires_at"?: string,"idempotency_key"?: string,"result"?: Json | null,"state"?: string
                  }
                  Relationships: [
                    
                  ]
                },"push_subscriptions": {
                  Row: {
                    "auth": string,"created_at": string,"endpoint": string,"id": string,"is_active": boolean | null,"p256dh": string,"updated_at": string,"user_agent": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auth": string,"created_at"?: string,"endpoint": string,"id"?: string,"is_active"?: boolean | null,"p256dh": string,"updated_at"?: string,"user_agent"?: string | null,"user_id": string
                  }
                  Update: {
                    "auth"?: string,"created_at"?: string,"endpoint"?: string,"id"?: string,"is_active"?: boolean | null,"p256dh"?: string,"updated_at"?: string,"user_agent"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "push_subscriptions_user_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"removed_content": {
                  Row: {
                    "body": string | null,"content_id": string,"content_type": string,"delete_after": string,"file_count": number,"id": string,"removed_at": string,"removed_by": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string | null,"content_id": string,"content_type": string,"delete_after"?: string,"file_count"?: number,"id"?: string,"removed_at"?: string,"removed_by"?: string | null,"user_id": string
                  }
                  Update: {
                    "body"?: string | null,"content_id"?: string,"content_type"?: string,"delete_after"?: string,"file_count"?: number,"id"?: string,"removed_at"?: string,"removed_by"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"team_members": {
                  Row: {
                    "accepted_at": string | null,"added_by": string | null,"authenticator_verified_at": string | null,"created_at": string,"revoked_at": string | null,"role": string,"setup_expires_at": string | null,"status": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"added_by"?: string | null,"authenticator_verified_at"?: string | null,"created_at"?: string,"revoked_at"?: string | null,"role": string,"setup_expires_at"?: string | null,"status"?: string,"user_id": string
                  }
                  Update: {
                    "accepted_at"?: string | null,"added_by"?: string | null,"authenticator_verified_at"?: string | null,"created_at"?: string,"revoked_at"?: string | null,"role"?: string,"setup_expires_at"?: string | null,"status"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"update_views": {
                  Row: {
                    "id": string,"update_id": string,"viewed_at": string,"viewer_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"update_id": string,"viewed_at"?: string,"viewer_id": string
                  }
                  Update: {
                    "id"?: string,"update_id"?: string,"viewed_at"?: string,"viewer_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "update_views_update_id_fkey"
      columns: ["update_id"]
isOneToOne: false
      referencedRelation: "updates"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "update_views_viewer_id_fkey"
      columns: ["viewer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"updates": {
                  Row: {
                    "category_id": string,"content": string | null,"created_at": string,"expires_at": string,"id": string,"media_type": string,"media_url": string | null,"more_media": (string)[],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category_id": string,"content"?: string | null,"created_at"?: string,"expires_at"?: string,"id"?: string,"media_type"?: string,"media_url"?: string | null,"more_media"?: (string)[],"user_id": string
                  }
                  Update: {
                    "category_id"?: string,"content"?: string | null,"created_at"?: string,"expires_at"?: string,"id"?: string,"media_type"?: string,"media_url"?: string | null,"more_media"?: (string)[],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "updates_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"user_domains": {
                  Row: {
                    "created_at": string,"domain_id": string,"id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"domain_id": string,"id"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"domain_id"?: string,"id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_domains_user_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"user_presence": {
                  Row: {
                    "last_seen_at": string,"online": boolean,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "last_seen_at"?: string,"online"?: boolean,"user_id": string
                  }
                  Update: {
                    "last_seen_at"?: string,"online"?: boolean,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_presence_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"user_private_details": {
                  Row: {
                    "created_at": string,"date_of_birth": string | null,"email": string | null,"gender": string | null,"gender_custom": string | null,"location": string | null,"location_address": string | null,"location_area": string | null,"location_city": string | null,"location_country": string | null,"location_data": Json | null,"location_landmark": string | null,"location_latitude": number | null,"location_longitude": number | null,"location_pincode": string | null,"location_place_name": string | null,"location_state": string | null,"notification_preferences": NonNullable<Json>,"phone": string | null,"preferences": Json | null,"preferred_work_location": (string)[] | null,"privacy_settings": Json | null,"profession_details": Json | null,"show_last_seen": boolean,"show_online_status": boolean,"terms_accepted_at": string | null,"terms_required": boolean,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"date_of_birth"?: string | null,"email"?: string | null,"gender"?: string | null,"gender_custom"?: string | null,"location"?: string | null,"location_address"?: string | null,"location_area"?: string | null,"location_city"?: string | null,"location_country"?: string | null,"location_data"?: Json | null,"location_landmark"?: string | null,"location_latitude"?: number | null,"location_longitude"?: number | null,"location_pincode"?: string | null,"location_place_name"?: string | null,"location_state"?: string | null,"notification_preferences"?: NonNullable<Json>,"phone"?: string | null,"preferences"?: Json | null,"preferred_work_location"?: (string)[] | null,"privacy_settings"?: Json | null,"profession_details"?: Json | null,"show_last_seen"?: boolean,"show_online_status"?: boolean,"terms_accepted_at"?: string | null,"terms_required"?: boolean,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"date_of_birth"?: string | null,"email"?: string | null,"gender"?: string | null,"gender_custom"?: string | null,"location"?: string | null,"location_address"?: string | null,"location_area"?: string | null,"location_city"?: string | null,"location_country"?: string | null,"location_data"?: Json | null,"location_landmark"?: string | null,"location_latitude"?: number | null,"location_longitude"?: number | null,"location_pincode"?: string | null,"location_place_name"?: string | null,"location_state"?: string | null,"notification_preferences"?: NonNullable<Json>,"phone"?: string | null,"preferences"?: Json | null,"preferred_work_location"?: (string)[] | null,"privacy_settings"?: Json | null,"profession_details"?: Json | null,"show_last_seen"?: boolean,"show_online_status"?: boolean,"terms_accepted_at"?: string | null,"terms_required"?: boolean,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_private_details_user_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"verification_events": {
                  Row: {
                    "actor_id": string | null,"actor_kind": string,"actor_username": string | null,"assigned_to": string | null,"assigned_username": string | null,"created_at": string,"event": string,"from_status": string | null,"id": string,"internal_note": string | null,"message": string | null,"request_id": string,"to_status": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"actor_kind": string,"actor_username"?: string | null,"assigned_to"?: string | null,"assigned_username"?: string | null,"created_at"?: string,"event": string,"from_status"?: string | null,"id"?: string,"internal_note"?: string | null,"message"?: string | null,"request_id": string,"to_status"?: string | null
                  }
                  Update: {
                    "actor_id"?: string | null,"actor_kind"?: string,"actor_username"?: string | null,"assigned_to"?: string | null,"assigned_username"?: string | null,"created_at"?: string,"event"?: string,"from_status"?: string | null,"id"?: string,"internal_note"?: string | null,"message"?: string | null,"request_id"?: string,"to_status"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "verification_events_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "verification_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"verification_preferences": {
                  Row: {
                    "automatic": boolean,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "automatic": boolean,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "automatic"?: boolean,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "verification_preferences_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"verification_requests": {
                  Row: {
                    "assigned_to": string | null,"consent_at": string | null,"created_at": string,"decided_at": string | null,"decided_by": string | null,"document_url": string | null,"id": string,"info_sent_at": string | null,"info_text": string | null,"member_message": string | null,"notes": string | null,"source": string,"status": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_to"?: string | null,"consent_at"?: string | null,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"document_url"?: string | null,"id"?: string,"info_sent_at"?: string | null,"info_text"?: string | null,"member_message"?: string | null,"notes"?: string | null,"source"?: string,"status"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "assigned_to"?: string | null,"consent_at"?: string | null,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"document_url"?: string | null,"id"?: string,"info_sent_at"?: string | null,"info_text"?: string | null,"member_message"?: string | null,"notes"?: string | null,"source"?: string,"status"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "verification_requests_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "account_deletion_blocked":
{ Args: { "p_user_id": string }; Returns: boolean
                           },
"add_group_members":
{ Args: { "p_conversation_id": string,"p_member_ids": (string)[] }; Returns: number
                           },
"admin_act_on_member":
{ Args: { "p_days"?: number,"p_measure": string,"p_reason": string,"p_user_id": string }; Returns: Json
                           },
"admin_activity":
{ Args: { "p_action"?: string,"p_actor"?: string,"p_before"?: string,"p_before_id"?: string,"p_from"?: string,"p_member"?: string,"p_result"?: string,"p_to"?: string }; Returns: Json
                           },
"admin_add_word":
{ Args: { "p_category": string,"p_term": string }; Returns: Json
                           },
"admin_bootstrap_owner":
{ Args: { "p_username": string }; Returns: string
                           },
"admin_change_role":
{ Args: { "p_reason": string,"p_role": string,"p_user_id": string }; Returns: Json
                           },
"admin_claim_operation":
{ Args: { "p_id": string }; Returns: Json
                           },
"admin_confirm_authenticator":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_dashboard":
{ Args: { "p_zone"?: string }; Returns: Json
                           },
"admin_decide_report":
{ Args: { "p_days"?: number,"p_decision": string,"p_id": string,"p_reason": string,"p_remove"?: boolean,"p_type": string }; Returns: Json
                           },
"admin_file_place":
{ Args: { "p_id": string,"p_n": number,"p_type": string }; Returns: Json
                           },
"admin_finish_operation":
{ Args: { "p_actor": string,"p_error"?: string,"p_id": string,"p_ok": boolean }; Returns: undefined
                           },
"admin_has_owner":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"admin_invite":
{ Args: { "p_role": string,"p_username": string }; Returns: Json
                           },
"admin_lift_suspension":
{ Args: { "p_reason": string,"p_user_id": string }; Returns: Json
                           },
"admin_member":
{ Args: { "p_user_id": string }; Returns: Json
                           },
"admin_members":
{ Args: { "p_before"?: string,"p_before_id"?: string,"p_search"?: string }; Returns: Json
                           },
"admin_open_file":
{ Args: { "p_id": string,"p_n": number,"p_type": string }; Returns: Json
                           },
"admin_open_operations":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_open_website_login":
{ Args: { "p_secret_hash": string,"p_session_id": string,"p_user_id": string }; Returns: boolean
                           },
"admin_operation_work":
{ Args: { "p_id": string }; Returns: Json
                           },
"admin_passed_reports":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_raise_report":
{ Args: { "p_note": string,"p_reason": string,"p_user_id": string }; Returns: Json
                           },
"admin_remove_team_member":
{ Args: { "p_reason": string,"p_user_id": string }; Returns: Json
                           },
"admin_remove_word":
{ Args: { "p_term": string }; Returns: Json
                           },
"admin_report":
{ Args: { "p_id": string,"p_type": string }; Returns: Json
                           },
"admin_reports":
{ Args: { "p_before"?: string,"p_before_id"?: string,"p_tab": string }; Returns: Json
                           },
"admin_reset_authenticator":
{ Args: { "p_reason": string,"p_user_id": string }; Returns: Json
                           },
"admin_send_email":
{ Args: { "p_kind": string,"p_reason": string,"p_user_id": string }; Returns: Json
                           },
"admin_session":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_set_verified":
{ Args: { "p_reason": string,"p_user_id": string,"p_verified": boolean }; Returns: Json
                           },
"admin_team":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_verification_assign":
{ Args: { "p_id": string,"p_user_id": string }; Returns: Json
                           },
"admin_verification_decide":
{ Args: { "p_decision": string,"p_id": string,"p_message"?: string,"p_note"?: string }; Returns: Json
                           },
"admin_verification_figures":
{ Args: { "p_zone"?: string }; Returns: Json
                           },
"admin_verification_mode":
{ Args: { "p_mode": string }; Returns: Json
                           },
"admin_verification_news":
{ Args: { "p_seen"?: boolean }; Returns: Json
                           },
"admin_verification_note":
{ Args: { "p_id": string,"p_note": string }; Returns: Json
                           },
"admin_verification_request":
{ Args: { "p_id": string }; Returns: Json
                           },
"admin_verification_requests":
{ Args: { "p_filter"?: string,"p_page"?: number,"p_search"?: string,"p_sort"?: string }; Returns: Json
                           },
"admin_verification_team":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_words":
{ Args: { "p_category"?: string,"p_search"?: string }; Returns: Json
                           },
"answer_verification":
{ Args: { "p_text": string }; Returns: Json
                           },
"assert_group_admin":
{ Args: { "_conversation_id": string }; Returns: undefined
                           },
"can_comment_on_post":
{ Args: { "_post_id": string,"_viewer_id": string }; Returns: boolean
                           },
"can_hear_admin_news":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"can_read_chat_attachment":
{ Args: { "_path": string }; Returns: boolean
                           },
"can_see_post_likes":
{ Args: { "_post_id": string,"_viewer_id": string }; Returns: boolean
                           },
"can_send_to_conversation":
{ Args: { "_conversation_id": string }; Returns: boolean
                           },
"can_share_post":
{ Args: { "_post_id": string,"_viewer_id": string }; Returns: boolean
                           },
"can_use_chat_topic":
{ Args: { "_topic": string,"_write": boolean }; Returns: boolean
                           },
"can_view_post":
{ Args: { "_post_id": string,"_viewer_id": string }; Returns: boolean
                           },
"can_view_post_media":
{ Args: { "p_name": string }; Returns: boolean
                           },
"can_view_update_media":
{ Args: { "p_name": string }; Returns: boolean
                           },
"can_view_user_content":
{ Args: { "_author_id": string,"_viewer_id": string }; Returns: boolean
                           },
"can_write_chat_attachment":
{ Args: { "_path": string }; Returns: boolean
                           },
"chat_message_json":
{ Args: { "_viewer"?: string,"m": Omit<Database["public"]['Tables']["messages"]['Row'], Database["public"]['Tables']["messages"]['ComputedFields']> }; Returns: Json
                           },
"clear_conversation":
{ Args: { "p_conversation_id": string }; Returns: undefined
                           },
"confirm_notice":
{ Args: { "p_id": string }; Returns: undefined
                           },
"confirm_signup_terms":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"contains_blocked_terms":
{ Args: { "p_text": string }; Returns: boolean
                           },
"create_group_conversation":
{ Args: { "p_member_ids": (string)[],"p_name": string }; Returns: string
                           },
"delete_message":
{ Args: { "p_message_id": string }; Returns: (string)[]
                           },
"edit_message":
{ Args: { "p_content": string,"p_message_id": string }; Returns: Json
                           },
"effective_location_visibility":
{ Args: { "p_is_private": boolean,"p_settings": Json }; Returns: string
                           },
"get_blocked_accounts":
{ Args: Record<PropertyKey, never>; Returns: {
              "avatar_url": string,"blocked_at": string,"id": string,"name": string,"username": string
            }[]
                           },
"get_conversations":
{ Args: { "p_conversation_id"?: string,"p_limit"?: number }; Returns: Json
                           },
"get_follow_counts":
{ Args: { "p_user_id": string }; Returns: {
              "followers": number,"following": number
            }[]
                           },
"get_follow_list":
{ Args: { "p_kind": string,"p_user_id": string }; Returns: {
              "avatar_url": string,"followed_at": string,"id": string,"name": string,"role": string,"username": string
            }[]
                           },
"get_messages":
{ Args: { "p_before"?: string,"p_conversation_id": string,"p_limit"?: number }; Returns: Json
                           },
"get_my_blocked_users":
{ Args: Record<PropertyKey, never>; Returns: {
              "avatar_url": string,"id": string,"name": string,"username": string
            }[]
                           },
"get_or_create_direct_conversation":
{ Args: { "p_other_user_id": string }; Returns: string
                           },
"get_presence":
{ Args: { "p_user_ids": (string)[] }; Returns: {
              "last_seen_at": string | null,"online": boolean,"user_id": string
            }[]
                           },
"get_profile_activity_status":
{ Args: { "p_user_id": string }; Returns: {
              "last_seen_at": string | null,"online": boolean
            }[]
                           },
"get_profile_location":
{ Args: { "p_user_id": string }; Returns: {
              "location": string,"location_city": string,"location_country": string,"location_state": string
            }[]
                           },
"has_accepted_community_terms":
{ Args: { "p_user_id": string }; Returns: boolean
                           },
"is_blocked":
{ Args: { "_user_a": string,"_user_b": string }; Returns: boolean
                           },
"is_member_of":
{ Args: { "_conversation_id": string,"_user_id": string }; Returns: boolean
                           },
"is_suspended":
{ Args: { "member_id": string }; Returns: boolean
                           },
"is_valid_notification_event":
{ Args: { "p_actor_id": string,"p_entity_id": string,"p_entity_type": string,"p_recipient_id": string,"p_type": string }; Returns: boolean
                           },
"mark_conversation_read":
{ Args: { "p_conversation_id": string }; Returns: undefined
                           },
"mark_messages_delivered":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"may_comment":
{ Args: { "": Database["public"]['Tables']["posts"]['Row'] }; Returns: { error: true } & "the function public.may_comment with parameter or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache"
                           },
"my_notices":
{ Args: Record<PropertyKey, never>; Returns: {
              "content_type": string,"created_at": string,"id": string,"kind": string,"message": string
            }[]
                           },
"my_suspension":
{ Args: Record<PropertyKey, never>; Returns: {
              "created_at": string,"ends_at": string,"reason": string
            }[]
                           },
"my_verification":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"not_suspended":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"notify_conversation":
{ Args: { "_actor": string,"_conversation_id": string,"_event": string,"_payload": Json }; Returns: undefined
                           },
"owns_profile_item":
{ Args: { "_item_id": string,"_item_type": string }; Returns: boolean
                           },
"post_group_event":
{ Args: { "_conversation_id": string,"_text": string }; Returns: undefined
                           },
"purge_expired_updates":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"purge_removed_content":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"push_to_send":
{ Args: { "p_actor": string,"p_entity_id": string,"p_event_id": string,"p_recipients": (string)[],"p_type": string }; Returns: Json
                           },
"remove_group_member":
{ Args: { "p_conversation_id": string,"p_user_id": string }; Returns: undefined
                           },
"rename_group":
{ Args: { "p_conversation_id": string,"p_name": string }; Returns: undefined
                           },
"request_verification":
{ Args: { "p_consent": boolean }; Returns: Json
                           },
"save_push_subscription":
{ Args: { "p_auth": string,"p_endpoint": string,"p_p256dh": string,"p_user_agent": string }; Returns: undefined
                           },
"search_messages":
{ Args: { "p_conversation_id"?: string,"p_limit"?: number,"p_query": string }; Returns: Json
                           },
"search_queue_everything":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"search_queue_finish":
{ Args: { "p_items": Json }; Returns: undefined
                           },
"search_queue_state":
{ Args: Record<PropertyKey, never>; Returns: {
              "failing": number,"last_error": string,"oldest": string,"waiting": number
            }[]
                           },
"search_queue_take":
{ Args: { "p_limit"?: number }; Returns: {
              "changed_at": string,"document": Json,"item_id": string,"item_type": string
            }[]
                           },
"send_typing":
{ Args: { "p_conversation_id": string,"p_typing": boolean }; Returns: undefined
                           },
"set_group_admin":
{ Args: { "p_admin": boolean,"p_conversation_id": string,"p_user_id": string }; Returns: undefined
                           },
"set_message_reaction":
{ Args: { "p_emoji": string,"p_message_id": string }; Returns: undefined
                           },
"set_verification_preference":
{ Args: { "p_automatic": boolean }; Returns: Json
                           },
"storage_objects_for_user":
{ Args: { "p_user_id": string }; Returns: {
              "bucket_id": string,"name": string
            }[]
                           },
"suggest_username":
{ Args: { "p_name": string }; Returns: string
                           },
"touch_presence":
{ Args: { "p_online"?: boolean }; Returns: undefined
                           },
"username_available":
{ Args: { "p_username": string }; Returns: boolean
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
