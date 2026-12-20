import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, '../assets');
const USERNAME = 'niloykm';
const EXCLUDED_REPOS = new Set(
  (process.env.EXCLUDED_REPOS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
);

const SANS_FONT =
  "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const MONO_FONT =
  "'JetBrains Mono', ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace";

const THEMES = {
  dark: {
    bg: '#10141B',
    surface: '#161B22',
    border: '#262C36',
    tileBorder: '#30363D',
    grid: '#1C222B',
    textPrimary: '#F0F6FC',
    textSecondary: '#9DA7B3',
    textMuted: '#8B949E',
    accent: '#34D399',
    accentDot: '#34D399',
    accentRing: '#123328',
    barTrack: '#21262D',
    jsColor: '#EAB308',
    otherColor: '#8B949E',
  },
  light: {
    bg: '#FFFFFF',
    surface: '#F6F8FA',
    border: '#D8DEE4',
    tileBorder: '#D0D7DE',
    grid: '#EEF1F4',
    textPrimary: '#0F172A',
    textSecondary: '#475569',
    textMuted: '#57606A',
    accent: '#047857',
    accentDot: '#059669',
    accentRing: '#D1FAE5',
    barTrack: '#EAECEF',
    jsColor: '#CA8A04',
    otherColor: '#6E7781',
  },
};

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function getToken() {
  return process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
}

function getHeaders(extra = {}) {
  const token = getToken();
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'niloykm-profile-svg-generator',
    'X-GitHub-Api-Version': '2022-11-28',
    ...extra,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function fetchJson(url, headers) {
  const response = await fetch(url, { headers });
  if (!response.ok) {
    throw new Error(`GitHub API ${response.status} for ${url}`);
  }
  return response.json();
}

function languageColor(lang, theme) {
  const map = {
    TypeScript: '#3178C6',
    JavaScript: theme.jsColor,
    CSS: '#0284C7',
    'C++': '#10B981',
    HTML: '#EA580C',
    Python: '#2563EB',
    Shell: '#64748B',
    Other: theme.otherColor,
  };
  return map[lang] || theme.otherColor;
}

function normalizeLanguageBreakdown(totalsMap) {
  const entries = Object.entries(totalsMap)
    .filter(([lang, bytes]) => lang !== 'TeX' && bytes > 0)
    .sort((a, b) => b[1] - a[1]);

  const grandTotal = entries.reduce((sum, [, bytes]) => sum + bytes, 0);
  if (grandTotal === 0) {
    return [
      { name: 'TypeScript', percent: 68.0 },
      { name: 'JavaScript', percent: 29.0 },
      { name: 'Other', percent: 3.0 },
    ];
  }

  const major = [];
  let otherBytes = 0;

  for (const [name, bytes] of entries) {
    const share = (bytes / grandTotal) * 100;
    if (major.length < 5 && share >= 1.5) {
      major.push({ name, bytes });
    } else {
      otherBytes += bytes;
    }
  }

  if (otherBytes > 0) {
    major.push({ name: 'Other', bytes: otherBytes });
  }

  const rawPercents = major.map((item) => (item.bytes / grandTotal) * 100);
  const rounded = rawPercents.map((p) => Math.round(p * 10) / 10);
  const diff =
    Math.round((100 - rounded.reduce((sum, val) => sum + val, 0)) * 10) / 10;
  if (rounded.length > 0 && Math.abs(diff) > 0) {
    rounded[0] = Math.round((rounded[0] + diff) * 10) / 10;
  }

  return major.map((item, idx) => ({
    name: item.name,
    percent: Math.max(0.1, rounded[idx]),
  }));
}

function getTwelveMonthStartDate() {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - 1);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

async function fetchGraphQlActivity(headers) {
  if (!getToken()) return null;

  const query = `query($login: String!) {
    user(login: $login) {
      repositories(privacy: PUBLIC, isFork: false, ownerAffiliations: OWNER) {
        totalCount
      }
      contributionsCollection {
        totalCommitContributions
        totalPullRequestContributions
      }
    }
  }`;

  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables: { login: USERNAME } }),
  });

  if (!response.ok) {
    throw new Error(`GraphQL HTTP ${response.status}`);
  }

  const payload = await response.json();
  if (payload.errors?.length || !payload.data?.user) {
    throw new Error(`GraphQL error: ${JSON.stringify(payload.errors || 'missing user')}`);
  }

  const user = payload.data.user;
  return {
    publicRepos: user.repositories.totalCount,
    recentCommits: user.contributionsCollection.totalCommitContributions,
    recentPRs: user.contributionsCollection.totalPullRequestContributions,
    activityWindowCommits: 'Commits (12 mo)',
    activityWindowPRs: 'Pull requests (12 mo)',
    source: 'graphql',
  };
}

async function fetchRestSearchActivity(headers) {
  const since = getTwelveMonthStartDate();
  const [commitsRes, prsRes] = await Promise.all([
    fetchJson(
      `https://api.github.com/search/commits?q=author:${USERNAME}+committer-date:>=${since}&per_page=1`,
      getHeaders({ Accept: 'application/vnd.github.cloak-preview+json, application/vnd.github+json' })
    ),
    fetchJson(
      `https://api.github.com/search/issues?q=author:${USERNAME}+type:pr+created:>=${since}&per_page=1`,
      headers
    ),
  ]);

  return {
    recentCommits: commitsRes.total_count ?? 0,
    recentPRs: prsRes.total_count ?? 0,
    activityWindowCommits: 'Commits (12 mo)',
    activityWindowPRs: 'Pull requests (12 mo)',
    source: 'rest-search',
  };
}

async function fetchPublicEventsActivity(headers) {
  const events = await fetchJson(
    `https://api.github.com/users/${USERNAME}/events/public?per_page=100`,
    headers
  );

  let commits = 0;
  let prs = 0;
  const seenPrNumbers = new Set();

  for (const event of events) {
    if (event.type === 'PushEvent') {
      const size =
        event.payload?.size ??
        event.payload?.distinct_size ??
        event.payload?.commits?.length ??
        0;
      commits += size;
    } else if (event.type === 'PullRequestEvent' && event.payload?.pull_request) {
      const key = `${event.repo?.name}#${event.payload.pull_request.number}`;
      if (!seenPrNumbers.has(key)) {
        seenPrNumbers.add(key);
        prs += 1;
      }
    }
  }

  return {
    recentCommits: commits,
    recentPRs: prs,
    activityWindowCommits: 'Commits (recent 90d)',
    activityWindowPRs: 'Pull requests (recent 90d)',
    source: 'events',
  };
}

async function fetchActivity(headers) {
  // Tier 1: Authenticated GraphQL
  try {
    const gql = await fetchGraphQlActivity(headers);
    if (gql) return gql;
  } catch (err) {
    console.warn(`GraphQL telemetry fallback: ${err.message}`);
  }

  // Tier 2: Public REST Search
  try {
    return await fetchRestSearchActivity(headers);
  } catch (err) {
    console.warn(`REST search telemetry fallback: ${err.message}`);
  }

  // Tier 3: Public Events (90d)
  try {
    return await fetchPublicEventsActivity(headers);
  } catch (err) {
    console.warn(`Events telemetry fallback: ${err.message}`);
    return {
      recentCommits: 0,
      recentPRs: 0,
      activityWindowCommits: 'Commits (12 mo)',
      activityWindowPRs: 'Pull requests (12 mo)',
      source: 'fallback',
    };
  }
}

async function fetchTelemetry() {
  const headers = getHeaders();
  const [user, repos, activity] = await Promise.all([
    fetchJson(`https://api.github.com/users/${USERNAME}`, headers),
    fetchJson(
      `https://api.github.com/users/${USERNAME}/repos?per_page=100&type=owner&sort=pushed`,
      headers
    ),
    fetchActivity(headers),
  ]);

  const eligibleRepos = repos.filter(
    (repo) =>
      !repo.fork &&
      !repo.private &&
      !EXCLUDED_REPOS.has(repo.name.toLowerCase())
  );

  const recentRepos = eligibleRepos.slice(0, 25);
  const byteTotals = {};
  let languageBytesFetched = false;

  const batchSize = 5;
  for (let i = 0; i < recentRepos.length; i += batchSize) {
    const batch = recentRepos.slice(i, i + batchSize);
    const results = await Promise.allSettled(
      batch.map((repo) => fetchJson(repo.languages_url, headers))
    );
    for (const result of results) {
      if (result.status === 'fulfilled' && result.value) {
        languageBytesFetched = true;
        for (const [lang, bytes] of Object.entries(result.value)) {
          byteTotals[lang] = (byteTotals[lang] || 0) + bytes;
        }
      }
    }
  }

  if (!languageBytesFetched || Object.keys(byteTotals).length === 0) {
    for (const repo of eligibleRepos) {
      if (repo.language) {
        byteTotals[repo.language] = (byteTotals[repo.language] || 0) + 1;
      }
    }
  }

  return {
    publicRepos:
      activity.publicRepos ?? user.public_repos ?? eligibleRepos.length,
    recentCommits: activity.recentCommits,
    recentPRs: activity.recentPRs,
    activityWindowCommits: activity.activityWindowCommits,
    activityWindowPRs: activity.activityWindowPRs,
    activitySource: activity.source,
    languages: normalizeLanguageBreakdown(byteTotals),
  };
}

function renderHeroSvg(mode) {
  const t = THEMES[mode];
  const gridId = `hero-grid-${mode}`;
  const maskId = `hero-grid-mask-${mode}`;
  const gradId = `hero-grid-fade-${mode}`;
  const clipId = `hero-card-clip-${mode}`;

  const tiles = [
    {
      x: 32,
      value: '-30%',
      label: ' Query Latency',
      caption: 'MongoDB aggregations · ScholarPASS',
    },
    {
      x: 310,
      value: '3.2s → 1.9s',
      label: ' LCP',
      caption: 'Core Web Vitals · TripBooking.ai',
    },
    {
      x: 588,
      value: '10+',
      label: ' Live Systems',
      caption: 'EdTech, Clinical, ATS & SaaS',
    },
  ];

  const tilesMarkup = tiles
    .map(
      (tile) => `
    <g>
      <rect x="${tile.x}" y="152" width="260" height="72" rx="8" fill="${t.surface}" stroke="${t.tileBorder}" stroke-width="1" />
      <text x="${tile.x + 18}" y="182" font-family="${SANS_FONT}" font-size="16.5" font-weight="700" letter-spacing="-0.2" style="font-variant-numeric: tabular-nums;"><tspan fill="${t.accent}">${escapeXml(tile.value)}</tspan><tspan fill="${t.textPrimary}">${escapeXml(tile.label)}</tspan></text>
      <text x="${tile.x + 18}" y="205" font-family="${SANS_FONT}" font-size="11.5" font-weight="500" fill="${t.textSecondary}">${escapeXml(tile.caption)}</text>
    </g>`
    )
    .join('\n');

  // Understated 3x2 geometric accent matrix on top-right of identity block
  const accentMark = [
    { cx: 794, cy: 84, r: 2.2, fill: t.border },
    { cx: 818, cy: 84, r: 2.2, fill: t.border },
    { cx: 842, cy: 84, r: 2.6, fill: t.accentDot },
    { cx: 794, cy: 108, r: 2.2, fill: t.border },
    { cx: 818, cy: 108, r: 2.2, fill: t.tileBorder },
    { cx: 842, cy: 108, r: 2.2, fill: t.border },
  ]
    .map(
      (dot) =>
        `  <circle cx="${dot.cx}" cy="${dot.cy}" r="${dot.r}" fill="${dot.fill}" />`
    )
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="880" height="252" viewBox="0 0 880 252" role="img" aria-labelledby="hero-title-${mode}">
  <title id="hero-title-${mode}">Niloy Kumar Mohonta — Full-Stack Software Engineer at ScholarPASS</title>
  <defs>
    <pattern id="${gridId}" width="32" height="32" patternUnits="userSpaceOnUse">
      <path d="M 32 0 L 0 0 0 32" fill="none" stroke="${t.grid}" stroke-width="1" />
    </pattern>
    <linearGradient id="${gradId}" x1="1" y1="0" x2="0.15" y2="1">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.95" />
      <stop offset="55%" stop-color="#FFFFFF" stop-opacity="0.35" />
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0" />
    </linearGradient>
    <mask id="${maskId}">
      <rect x="0" y="0" width="880" height="252" fill="url(#${gradId})" />
    </mask>
    <clipPath id="${clipId}">
      <rect x="1" y="1" width="878" height="250" rx="11.5" />
    </clipPath>
  </defs>

  <rect x="0.5" y="0.5" width="879" height="251" rx="12" fill="${t.bg}" stroke="${t.border}" stroke-width="1" />
  <g clip-path="url(#${clipId})">
    <rect x="0" y="0" width="880" height="252" fill="url(#${gridId})" mask="url(#${maskId})" />
  </g>

  <!-- Top status bar -->
  <circle cx="38" cy="30" r="6.5" fill="${t.accentRing}" />
  <circle cx="38" cy="30" r="3.2" fill="${t.accentDot}" />
  <text x="54" y="34" font-family="${MONO_FONT}" font-size="11.5" font-weight="500" fill="${t.textSecondary}">Open to Full-Stack &amp; Frontend roles  ·  Remote / Dhaka</text>
  <text x="848" y="34" text-anchor="end" font-family="${MONO_FONT}" font-size="11.5" font-weight="600" fill="${t.accent}">niloykm.vercel.app</text>
  <line x1="32" y1="52" x2="848" y2="52" stroke="${t.border}" stroke-width="1" />

  <!-- Identity block -->
  <text x="32" y="96" font-family="${SANS_FONT}" font-size="32" font-weight="700" letter-spacing="-0.8" fill="${t.textPrimary}">Niloy Kumar Mohonta</text>
  <text x="32" y="124" font-family="${SANS_FONT}" font-size="15.5" font-weight="500" fill="${t.textSecondary}">Full-Stack Software Engineer<tspan fill="${t.textMuted}">  ·  </tspan><tspan font-weight="600" fill="${t.accent}">ScholarPASS</tspan></text>

  <!-- Minimal geometric accent motif -->
  <line x1="794" y1="84" x2="842" y2="84" stroke="${t.border}" stroke-width="1" />
  <line x1="794" y1="108" x2="842" y2="108" stroke="${t.border}" stroke-width="1" />
  <line x1="842" y1="84" x2="842" y2="108" stroke="${t.border}" stroke-width="1" />
${accentMark}

  <!-- Metric tiles -->
${tilesMarkup}
</svg>
`;
}

function renderTelemetrySvg(mode, telemetry) {
  const t = THEMES[mode];
  const barX = 32;
  const barY = 90;
  const barWidth = 412;
  const barHeight = 10;
  const clipId = `telemetry-bar-clip-${mode}`;

  let currentX = barX;
  const segments = [];
  const dividers = [];

  telemetry.languages.forEach((lang, idx) => {
    const isLast = idx === telemetry.languages.length - 1;
    const segWidth = isLast
      ? Math.max(2, barX + barWidth - currentX)
      : Math.max(2, Math.round((lang.percent / 100) * barWidth * 10) / 10);
    segments.push(
      `<rect x="${currentX}" y="${barY}" width="${segWidth}" height="${barHeight}" fill="${languageColor(lang.name, t)}" />`
    );
    if (!isLast && segWidth > 4) {
      const divX = Math.round((currentX + segWidth) * 10) / 10;
      dividers.push(
        `<rect x="${divX - 0.75}" y="${barY}" width="1.5" height="${barHeight}" fill="${t.bg}" />`
      );
    }
    currentX += segWidth;
  });

  const legendMarkup = telemetry.languages
    .slice(0, 6)
    .map((lang, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const lx = col === 0 ? 32 : 244;
      const rightX = col === 0 ? 224 : 444;
      const ly = 128 + row * 28;
      const color = languageColor(lang.name, t);
      return `
    <g>
      <circle cx="${lx + 4.5}" cy="${ly - 4}" r="4" fill="${color}" />
      <text x="${lx + 16}" y="${ly}" font-family="${SANS_FONT}" font-size="12.5" font-weight="600" fill="${t.textPrimary}">${escapeXml(lang.name)}</text>
      <text x="${rightX}" y="${ly}" text-anchor="end" font-family="${MONO_FONT}" font-size="12" font-weight="500" fill="${t.textSecondary}" style="font-variant-numeric: tabular-nums;">${lang.percent.toFixed(1)}%</text>
    </g>`;
    })
    .join('\n');

  const commitsFormatted = telemetry.recentCommits.toLocaleString('en-US');
  const prsFormatted = telemetry.recentPRs.toLocaleString('en-US');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="880" height="236" viewBox="0 0 880 236" role="img" aria-labelledby="telemetry-title-${mode}">
  <title id="telemetry-title-${mode}">Engineering Telemetry — GitHub Language Breakdown, Recent Activity, and Active Stack</title>
  <defs>
    <clipPath id="${clipId}">
      <rect x="${barX}" y="${barY}" width="${barWidth}" height="${barHeight}" rx="5" />
    </clipPath>
  </defs>

  <rect x="0.5" y="0.5" width="879" height="235" rx="12" fill="${t.bg}" stroke="${t.border}" stroke-width="1" />

  <!-- Header -->
  <circle cx="38" cy="30" r="6" fill="${t.accentRing}" />
  <circle cx="38" cy="30" r="2.8" fill="${t.accentDot}" />
  <text x="53" y="34" font-family="${SANS_FONT}" font-size="13" font-weight="700" letter-spacing="-0.1" fill="${t.textPrimary}">Engineering Telemetry<tspan fill="${t.textMuted}" font-weight="400">  ·  </tspan><tspan font-size="12" font-weight="500" fill="${t.textSecondary}">GitHub Activity &amp; Stack</tspan></text>
  <text x="848" y="34" text-anchor="end" font-family="${MONO_FONT}" font-size="11" font-weight="500" fill="${t.accent}">Live via GitHub Actions</text>
  <line x1="32" y1="52" x2="848" y2="52" stroke="${t.border}" stroke-width="1" />

  <!-- Left column: Language breakdown -->
  <text x="32" y="76" font-family="${MONO_FONT}" font-size="11" font-weight="600" fill="${t.textMuted}">Language breakdown</text>
  <rect x="${barX}" y="${barY}" width="${barWidth}" height="${barHeight}" rx="5" fill="${t.barTrack}" />
  <g clip-path="url(#${clipId})">
    ${segments.join('\n    ')}
    ${dividers.join('\n    ')}
  </g>
${legendMarkup}
  <text x="32" y="210" font-family="${MONO_FONT}" font-size="11" font-weight="400" fill="${t.textMuted}" style="font-variant-numeric: tabular-nums;">Measured across ${telemetry.publicRepos} public repositories</text>

  <!-- Vertical divider -->
  <line x1="468" y1="68" x2="468" y2="214" stroke="${t.border}" stroke-width="1" />

  <!-- Right column: Recent commits/PRs & active stack -->
  <text x="492" y="76" font-family="${MONO_FONT}" font-size="11" font-weight="600" fill="${t.textMuted}">Recent activity &amp; active stack</text>

  <g>
    <rect x="492" y="90" width="172" height="58" rx="8" fill="${t.surface}" stroke="${t.tileBorder}" stroke-width="1" />
    <text x="508" y="117" font-family="${SANS_FONT}" font-size="20" font-weight="700" letter-spacing="-0.4" fill="${t.textPrimary}" style="font-variant-numeric: tabular-nums;">${escapeXml(commitsFormatted)}</text>
    <text x="508" y="136" font-family="${SANS_FONT}" font-size="11" font-weight="500" fill="${t.textSecondary}">${escapeXml(telemetry.activityWindowCommits)}</text>
  </g>

  <g>
    <rect x="676" y="90" width="172" height="58" rx="8" fill="${t.surface}" stroke="${t.tileBorder}" stroke-width="1" />
    <text x="692" y="117" font-family="${SANS_FONT}" font-size="20" font-weight="700" letter-spacing="-0.4" fill="${t.textPrimary}" style="font-variant-numeric: tabular-nums;">${escapeXml(prsFormatted)}</text>
    <text x="692" y="136" font-family="${SANS_FONT}" font-size="11" font-weight="500" fill="${t.textSecondary}">${escapeXml(telemetry.activityWindowPRs)}</text>
  </g>

  <g>
    <text x="492" y="178" font-family="${MONO_FONT}" font-size="11" font-weight="500" fill="${t.textMuted}">Core stack</text>
    <text x="848" y="178" text-anchor="end" font-family="${SANS_FONT}" font-size="12.5" font-weight="600" fill="${t.textPrimary}">TypeScript · Next.js · NestJS</text>
    <line x1="492" y1="191" x2="848" y2="191" stroke="${t.border}" stroke-width="1" />
    <text x="492" y="210" font-family="${MONO_FONT}" font-size="11" font-weight="500" fill="${t.textMuted}">Data &amp; QA</text>
    <text x="848" y="210" text-anchor="end" font-family="${SANS_FONT}" font-size="12.5" font-weight="600" fill="${t.textPrimary}">PostgreSQL · MongoDB · Playwright</text>
  </g>
</svg>
`;
}

async function main() {
  const telemetryOnly = process.argv.includes('--telemetry-only');
  const telemetry = await fetchTelemetry();
  await fs.mkdir(ASSETS_DIR, { recursive: true });

  const writes = [
    fs.writeFile(
      path.join(ASSETS_DIR, 'telemetry-dark.svg'),
      renderTelemetrySvg('dark', telemetry),
      'utf8'
    ),
    fs.writeFile(
      path.join(ASSETS_DIR, 'telemetry-light.svg'),
      renderTelemetrySvg('light', telemetry),
      'utf8'
    ),
  ];

  if (!telemetryOnly) {
    writes.push(
      fs.writeFile(
        path.join(ASSETS_DIR, 'hero-dark.svg'),
        renderHeroSvg('dark'),
        'utf8'
      ),
      fs.writeFile(
        path.join(ASSETS_DIR, 'hero-light.svg'),
        renderHeroSvg('light'),
        'utf8'
      )
    );
  }

  await Promise.all(writes);

  console.log(
    `Generated ${writes.length} SVG(s) in ${ASSETS_DIR} (source=${telemetry.activitySource}, repos=${telemetry.publicRepos}, commits=${telemetry.recentCommits}, prs=${telemetry.recentPRs}, langs=${telemetry.languages.map((l) => `${l.name}:${l.percent}%`).join(', ')})`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
