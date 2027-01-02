# SINC Platform — Testing & Quality Assurance Suite

This directory contains the automated test suites, end-to-end verification scripts, performance runners, and integration tests for the SINC platform.

---

## 1. Directory Structure

```text
tests/
├── e2e/                               # End-to-End Browser Automation Tests (Playwright)
│   ├── verify_auth_welcome_flow.cjs   # Login, signup, password validation
│   ├── verify_sidebar_bottom_nav_master.cjs # Left sidebar desktop/mobile toggle and bottom nav
│   ├── verify_transparent_logo.cjs    # Official logo transparency and color blending
│   ├── verify_zoom_and_motion.cjs     # Accessibility, browser zoom (100%-200%), reduced motion
│   ├── verify_avatar_only_header.cjs  # Header layout and avatar dropdown interactions
│   ├── verify_master_ui_ux_optimization.cjs # Master UX, responsive layout across all breakpoints
│   ├── verify_master_auth_experience.cjs    # Master authentication transition tests
│   ├── auth-entry.mjs                 # Opening the site, sign-in, reload and sign-out
│   ├── messaging.mjs                  # Messaging on the website: two and three accounts, every screen size
│   ├── messaging-mobile.mjs           # Messaging between the mobile app and the website
│   ├── e2e_two_accounts_test.js       # Cross-account live interaction test
│   └── playwright.config.js           # Playwright runner configuration
│
├── performance/                       # Query Benchmarks & Bundle Optimization Runners
│   ├── benchmark_queries.cjs          # Supabase SQL PostgREST query latency benchmarks
│   ├── perf_audit_runner.cjs          # Audit runner for real-time channels and query counts
│   └── perf_remediation_runner.cjs    # Remediation runner verifying sub-100ms render targets
│
├── integration/                       # Service & Database Integration Tests
│   ├── check_table_counts.cjs         # Database table row counts & integrity
│   ├── check_auth_counts.cjs          # Supabase auth users count
│   ├── setup_test_notifications.js    # Test notification fixture generator
│   ├── test_batch_interactions.cjs    # Batch like/bookmark PostgREST queries
│   └── test_post_service_direct.cjs   # Direct post creation and pagination
│
└── README.md                          # This guide
```

---

## 2. Prerequisites

The test suites run using Node.js and Playwright against the local development server:

```bash
# 1. Start the local development server
npm run dev
# The dev server will listen on http://localhost:3000
```

---

## 3. Running Key Verification Suites

### A. Opening, Sign-in & Sign-out
Checks that the site opens straight to the page with no intro, that signing in returns to the page first asked for, and that reload, a wrong password and signing out behave. Needs the website running as in B.
```bash
node tests/e2e/auth-entry.mjs
```

### B. Messaging
Against the local Supabase stack only (`npm run db:start`). Start the two apps first, each in its own terminal.
```bash
node scripts/web-local.mjs dev        # website on port 3100
node scripts/mobile-web-local.mjs     # mobile app in a browser on port 8090
node tests/e2e/messaging.mjs
node tests/e2e/messaging-mobile.mjs
node tests/e2e/hub-channels.mjs       # who may write in a hub, website and app
node tests/e2e/posts.mjs              # posts, and who can open their pictures
node tests/e2e/feed.mjs               # writing, likes, comments, replies, sharing
node tests/e2e/reels.mjs              # videos in the feed and the Reels view, on a computer, tablet and phones
node tests/e2e/post-settings.mjs      # who sees, comments, likes and shares a post; @names; links to a comment
node tests/e2e/interactions.mjs       # placeholders, undo, shortcuts, sheets, touch areas, notches, photos, retries after a lost answer
node tests/e2e/realtime.mjs           # posts, likes, follows, hubs: live, and after a lost connection
node tests/e2e/admin-access.mjs       # who gets into the admin area, on the website and in the app
```
`feed`, `reels`, `post-settings`, `chat-sharing`, `interactions`, `instant-updates` and `realtime` publish posts and watch for new ones, and the `admin-*` suites share one team: run these one after the other.

`push-delivery.mjs` sends a real push message to Chrome. It needs the internet and a pair of test keys; see the top of the file.

### C. Sidebar & Bottom Navigation Verification
```bash
node tests/e2e/verify_sidebar_bottom_nav_master.cjs
```

### D. Logo Transparency Verification
```bash
node tests/e2e/verify_transparent_logo.cjs
```

### E. Performance & Query Latency Benchmarks
```bash
node tests/performance/perf_remediation_runner.cjs
```
