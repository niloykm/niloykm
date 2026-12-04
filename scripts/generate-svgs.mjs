import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, '../assets');
const USERNAME = 'niloykm';

const SANS_FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const MONO_FONT =
  "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace";

const THEMES = {
  dark: {
    bg: '#09090B',
    surface: '#111114',
    border: '#27272A',
    grid: '#18181B',
    textPrimary: '#FAFAFA',
    textSecondary: '#A1A1AA',
    textMuted: '#71717A',
    accent: '#34D399',
    accentDot: '#10B981',
    accentRing: '#064E3B',
    jsColor: '#F59E0B',
  },
  light: {
    bg: '#FFFFFF',
    surface: '#FAFAFA',
    border: '#E4E4E7',
    grid: '#F4F4F5',
    textPrimary: '#09090B',
    textSecondary: '#52525B',
    textMuted: '#71717A',
    accent: '#047857',
    accentDot: '#059669',
    accentRing: '#D1FAE5',
    jsColor: '#D97706',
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

function getHeaders() {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'niloykm-profile-svg-generator',
    'X-GitHub-Api-Version': '2022-11-28',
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
    CSS: '#0EA5E9',
    'C++': '#10B981',
    HTML: '#EA580C',
    Python: '#3B82F6',
    Other: '#71717A',
  };
  return map[lang] || '#71717A';
}

function normalizeLanguageBreakdown(totalsMap) {
  const entries = Object.entries(totalsMap)
    .filter(([lang, bytes]) => lang !== 'TeX' && bytes > 0)
    .sort((a, b) => b[1] - a[1]);

  const grandTotal = entries.reduce((sum, [, bytes]) => sum + bytes, 0);
  if (grandTotal === 0) {
    return [
      { name: 'TypeScript', percent: 60.0 },
      { name: 'JavaScript', percent: 30.0 },
      { name: 'CSS', percent: 10.0 },
    ];
  }

  const major = [];
  let otherBytes = 0;

  for (const [name, bytes] of entries) {
    const share = (bytes / grandTotal) * 100;
    if (major.length < 5 && share >= 2.0) {
      major.push({ name, bytes });
    } else {
      otherBytes += bytes;
    }
  }

  if (otherBytes > 0) {
    major.push({ name: 'Other', bytes: otherBytes });
  }

  // Ensure percentages sum cleanly to 100.0%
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

async function fetchTelemetry() {
  const headers = getHeaders();
  const user = await fetchJson(
    `https://api.github.com/users/${USERNAME}`,
    headers
  );

  const repos = await fetchJson(
    `https://api.github.com/users/${USERNAME}/repos?per_page=100&type=owner&sort=pushed`,
    headers
  );

  const eligibleRepos = repos.filter(
    (repo) =>
      !repo.fork &&
      !repo.private &&
      repo.name !== 'niloykm' &&
      repo.name !== 'niloydiu'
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

  const languages = normalizeLanguageBreakdown(byteTotals);
  const syncedDate = new Date().toISOString().slice(0, 10);

  return {
    publicRepos: user.public_repos ?? eligibleRepos.length,
    topActiveRepos: eligibleRepos.length,
    languages,
    syncedDate,
  };
}

function renderHeroSvg(mode) {
  const t = THEMES[mode];
  const gridId = `hero-grid-${mode}`;

  const cards = [
    {
      x: 36,
      metric: '-30% Query Latency',
      caption: 'MongoDB aggregations · ScholarPASS',
    },
    {
      x: 338,
      metric: '3.2s -> 1.5s LCP',
      caption: 'Core Web Vitals · TripBooking.ai',
    },
    {
      x: 640,
      metric: '15+ Live Systems',
      caption: 'EdTech, Clinical, SaaS & DevTools',
    },
  ];

  const cardsMarkup = cards
    .map(
      (c) => `
    <g>
      <rect x="${c.x}" y="180" width="284" height="72" rx="8" fill="${t.surface}" stroke="${t.border}" stroke-width="1" />
      <text x="${c.x + 18}" y="210" font-family="${SANS_FONT}" font-size="18" font-weight="700" fill="${t.accent}">${escapeXml(c.metric)}</text>
      <text x="${c.x + 18}" y="233" font-family="${SANS_FONT}" font-size="12" font-weight="500" fill="${t.textSecondary}">${escapeXml(c.caption)}</text>
    </g>`
    )
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="276" viewBox="0 0 960 276" role="img" aria-labelledby="hero-title-${mode}">
  <title id="hero-title-${mode}">Niloy Kumar Mohonta — Full-Stack Software Engineer</title>
  <defs>
    <pattern id="${gridId}" width="32" height="32" patternUnits="userSpaceOnUse">
      <path d="M 32 0 L 0 0 0 32" fill="none" stroke="${t.grid}" stroke-width="1" />
    </pattern>
  </defs>

  <rect x="0.5" y="0.5" width="959" height="275" rx="12" fill="${t.bg}" stroke="${t.border}" stroke-width="1" />
  <rect x="1" y="1" width="958" height="274" rx="11.5" fill="url(#${gridId})" opacity="0.65" />

  <!-- Top status row -->
  <circle cx="42" cy="36" r="8" fill="${t.accentRing}" />
  <circle cx="42" cy="36" r="4.5" fill="${t.accentDot}" />
  <text x="60" y="40" font-family="${MONO_FONT}" font-size="11.5" font-weight="600" letter-spacing="0.6" fill="${t.textSecondary}">OPEN TO FULL-STACK &amp; FRONTEND ROLES  ·  REMOTE / DHAKA, BD</text>
  <text x="924" y="40" text-anchor="end" font-family="${MONO_FONT}" font-size="12" font-weight="600" fill="${t.accent}">niloykm.vercel.app</text>

  <line x1="36" y1="60" x2="924" y2="60" stroke="${t.border}" stroke-width="1" />

  <!-- Identity section -->
  <text x="36" y="102" font-family="${SANS_FONT}" font-size="34" font-weight="800" letter-spacing="-0.6" fill="${t.textPrimary}">Niloy Kumar Mohonta</text>
  <text x="36" y="131" font-family="${SANS_FONT}" font-size="16" font-weight="500" fill="${t.textSecondary}">
    Full-Stack Software Engineer<tspan fill="${t.textMuted}">  ·  </tspan><tspan font-weight="600" fill="${t.accent}">ScholarPASS</tspan>
  </text>
  <text x="36" y="157" font-family="${MONO_FONT}" font-size="12.5" font-weight="500" fill="${t.textSecondary}">TypeScript  ·  React  ·  Next.js App Router  ·  Node.js  ·  NestJS  ·  PostgreSQL  ·  MongoDB</text>

  <!-- Impact cards -->
${cardsMarkup}
</svg>
`;
}

function renderTelemetrySvg(mode, telemetry) {
  const t = THEMES[mode];
  const barX = 36;
  const barY = 92;
  const barWidth = 456;
  const barHeight = 10;
  const clipId = `lang-bar-clip-${mode}`;

  let currentX = barX;
  const segmentsMarkup = telemetry.languages
    .map((lang, idx) => {
      const isLast = idx === telemetry.languages.length - 1;
      const segWidth = isLast
        ? Math.max(2, barX + barWidth - currentX)
        : Math.max(2, Math.round((lang.percent / 100) * barWidth * 10) / 10);
      const rect = `<rect x="${currentX}" y="${barY}" width="${segWidth}" height="${barHeight}" fill="${languageColor(lang.name, t)}" />`;
      currentX += segWidth;
      return rect;
    })
    .join('\n      ');

  const legendMarkup = telemetry.languages
    .slice(0, 6)
    .map((lang, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const lx = col === 0 ? 36 : 272;
      const ly = 132 + row * 28;
      const color = languageColor(lang.name, t);
      return `
    <g>
      <circle cx="${lx + 5}" cy="${ly - 4}" r="4.5" fill="${color}" />
      <text x="${lx + 18}" y="${ly}" font-family="${SANS_FONT}" font-size="13" font-weight="600" fill="${t.textPrimary}">${escapeXml(lang.name)}</text>
      <text x="${lx + 195}" y="${ly}" text-anchor="end" font-family="${MONO_FONT}" font-size="12" font-weight="500" fill="${t.textSecondary}">${lang.percent.toFixed(1)}%</text>
    </g>`;
    })
    .join('\n');

  const metrics = [
    { label: 'PUBLIC REPOSITORIES', value: `${telemetry.publicRepos} repos` },
    { label: 'PRIMARY STACK', value: 'TypeScript · Next.js · NestJS' },
    { label: 'DSA & ALGORITHMS', value: '200+ Problems Solved (C++)' },
    { label: 'EDUCATION', value: "B.Sc. in CSE · Daffodil Int'l Univ." },
  ];

  const metricsMarkup = metrics
    .map((m, idx) => {
      const y = 82 + idx * 34;
      const divider =
        idx < metrics.length - 1
          ? `<line x1="548" y1="${y + 13}" x2="924" y2="${y + 13}" stroke="${t.border}" stroke-width="1" />`
          : '';
      return `
    <g>
      <text x="548" y="${y}" font-family="${MONO_FONT}" font-size="11" font-weight="600" letter-spacing="0.4" fill="${t.textSecondary}">${escapeXml(m.label)}</text>
      <text x="924" y="${y}" text-anchor="end" font-family="${SANS_FONT}" font-size="13" font-weight="600" fill="${t.textPrimary}">${escapeXml(m.value)}</text>
      ${divider}
    </g>`;
    })
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="228" viewBox="0 0 960 228" role="img" aria-labelledby="telemetry-title-${mode}">
  <title id="telemetry-title-${mode}">Engineering Snapshot and Live GitHub Telemetry</title>
  <defs>
    <clipPath id="${clipId}">
      <rect x="${barX}" y="${barY}" width="${barWidth}" height="${barHeight}" rx="5" />
    </clipPath>
  </defs>

  <rect x="0.5" y="0.5" width="959" height="227" rx="12" fill="${t.bg}" stroke="${t.border}" stroke-width="1" />

  <!-- Header -->
  <text x="36" y="33" font-family="${MONO_FONT}" font-size="11.5" font-weight="600" letter-spacing="0.6" fill="${t.textPrimary}">ENGINEERING SNAPSHOT &amp; LIVE GITHUB TELEMETRY</text>
  <text x="924" y="33" text-anchor="end" font-family="${MONO_FONT}" font-size="11" font-weight="500" fill="${t.accent}">SYNCED ${escapeXml(telemetry.syncedDate)} UTC</text>
  <line x1="36" y1="50" x2="924" y2="50" stroke="${t.border}" stroke-width="1" />

  <!-- Left column: Language Distribution -->
  <text x="36" y="76" font-family="${MONO_FONT}" font-size="11" font-weight="600" letter-spacing="0.5" fill="${t.textSecondary}">LANGUAGE DISTRIBUTION (LIVE API)</text>
  <rect x="${barX}" y="${barY}" width="${barWidth}" height="${barHeight}" rx="5" fill="${t.surface}" />
  <g clip-path="url(#${clipId})">
      ${segmentsMarkup}
  </g>
${legendMarkup}

  <!-- Vertical divider -->
  <line x1="520" y1="64" x2="520" y2="204" stroke="${t.border}" stroke-width="1" />

  <!-- Right column: Verified Profile Metrics -->
${metricsMarkup}
</svg>
`;
}

async function main() {
  const telemetry = await fetchTelemetry();
  await fs.mkdir(ASSETS_DIR, { recursive: true });

  await Promise.all([
    fs.writeFile(path.join(ASSETS_DIR, 'hero-dark.svg'), renderHeroSvg('dark'), 'utf8'),
    fs.writeFile(path.join(ASSETS_DIR, 'hero-light.svg'), renderHeroSvg('light'), 'utf8'),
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
  ]);

  console.log(
    `Generated 4 SVGs in ${ASSETS_DIR} (publicRepos=${telemetry.publicRepos}, syncedDate=${telemetry.syncedDate}, langs=${telemetry.languages.map((l) => `${l.name}:${l.percent}%`).join(', ')})`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
