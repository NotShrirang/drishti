// The Help pages of the web app (/docs).
//
// Each page is one markdown file in this folder, named <slug>.md. To add a page, write the
// file and add a line to GROUPS below. To change a page, edit its .md file.
//
// Markdown extras that the Help page understands:
//   {{SERVER}}          is replaced with the address of this server, for example
//                       https://drishti.example.com
//   [text](/docs/slug)  links to another help page without a page reload
//   > **Note:** ...     is shown as a blue note box
//   > **Warning:** ...  is shown as an amber warning box

const files = import.meta.glob("./*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});

export const GROUPS = [
  {
    title: "Start here",
    pages: [
      { slug: "overview", title: "What Drishti is" },
      { slug: "sign-in", title: "Sign in and server address" },
      { slug: "workflow", title: "How a batch moves from start to end" },
      { slug: "roles", title: "Roles and what each can do" },
    ],
  },
  {
    title: "Install the apps",
    pages: [
      { slug: "install-windows", title: "Install on Windows" },
      { slug: "install-linux", title: "Install on Linux" },
      { slug: "install-android", title: "Install on Android" },
    ],
  },
  {
    title: "Web app",
    pages: [
      { slug: "web-dashboard", title: "Dashboard and My Work" },
      { slug: "web-batches", title: "Projects and batches" },
      { slug: "web-batch-detail", title: "Inside a batch" },
      { slug: "web-assign", title: "Classes and assigning work" },
      { slug: "web-annotate", title: "Annotate in the browser" },
      { slug: "web-classify", title: "Classification projects" },
      { slug: "web-crops", title: "Classification data from boxes" },
      { slug: "web-review", title: "Review, flags and quality checks" },
      { slug: "web-ai-admin", title: "AI Verification (AI admin)" },
      { slug: "web-export", title: "Export and download" },
      { slug: "web-models", title: "Models and auto annotation" },
      { slug: "web-training", title: "Model training" },
      { slug: "web-users", title: "Users" },
      { slug: "web-analytics", title: "Analytics" },
      { slug: "web-trash", title: "Trash and Profile" },
    ],
  },
  {
    title: "Desktop app",
    pages: [
      { slug: "desktop-overview", title: "Desktop app: screens" },
      { slug: "desktop-annotate", title: "Desktop app: annotate" },
      { slug: "desktop-offline", title: "Desktop app: offline and sync" },
      { slug: "desktop-review", title: "Desktop app: review for admins" },
      { slug: "desktop-updates", title: "Desktop app: updates" },
      { slug: "desktop-troubleshooting", title: "Desktop app: fix problems" },
    ],
  },
  {
    title: "Android app",
    pages: [
      { slug: "android-overview", title: "Android app: screens" },
      { slug: "android-annotate", title: "Android app: annotate" },
      { slug: "android-offline", title: "Android app: offline and sync" },
      { slug: "android-admin", title: "Android app: admin tools" },
      { slug: "android-settings", title: "Android app: settings and problems" },
    ],
  },
  {
    title: "Reference",
    pages: [
      { slug: "shortcuts", title: "All keyboard shortcuts" },
      { slug: "faq", title: "Common questions" },
      { slug: "mcp", title: "Use Drishti from Claude (MCP)" },
    ],
  },
];

export const PAGES = GROUPS.flatMap((group) =>
  group.pages.map((page) => ({
    ...page,
    group: group.title,
    body: files[`./${page.slug}.md`] || "",
  })),
);

export const FIRST_SLUG = PAGES[0].slug;

export function getPage(slug) {
  return PAGES.find((page) => page.slug === slug) || null;
}

/** Turn heading text into an id for links, for example "Save and sync" -> "save-and-sync". */
export function headingId(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The "## " headings of a page, for the "On this page" list. */
export function pageSections(body) {
  const sections = [];
  let inCode = false;
  for (const line of body.split("\n")) {
    if (line.startsWith("```")) inCode = !inCode;
    if (!inCode && line.startsWith("## ")) {
      const text = line.slice(3).trim();
      sections.push({ text, id: headingId(text) });
    }
  }
  return sections;
}

/**
 * Find pages that contain every word of the query. Title matches come first.
 * Returns [{slug, title, group, snippet}].
 */
export function searchPages(query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const results = [];
  for (const page of PAGES) {
    const title = page.title.toLowerCase();
    const body = page.body.toLowerCase();
    if (!words.every((w) => title.includes(w) || body.includes(w))) continue;
    const at = body.indexOf(words[0]);
    let snippet = "";
    if (at >= 0) {
      const start = Math.max(0, at - 50);
      snippet = page.body
        .slice(start, at + 110)
        .replace(/[#*`|>[\]]/g, "")
        .replace(/\s+/g, " ")
        .trim();
      if (start > 0) snippet = `...${snippet}`;
      snippet = `${snippet}...`;
    }
    results.push({
      slug: page.slug,
      title: page.title,
      group: page.group,
      snippet,
      inTitle: words.every((w) => title.includes(w)),
    });
  }
  return results.sort((a, b) => Number(b.inTitle) - Number(a.inTitle));
}
