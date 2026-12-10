import { Children, isValidElement, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Info,
  Search,
  X,
} from "lucide-react";
import {
  FIRST_SLUG,
  GROUPS,
  PAGES,
  getPage,
  headingId,
  pageSections,
  searchPages,
} from "../docs";

// The plain text inside React children, for heading ids and for spotting note boxes.
function textOf(children) {
  return Children.toArray(children)
    .map((child) => {
      if (typeof child === "string" || typeof child === "number") return String(child);
      if (isValidElement(child)) return textOf(child.props.children);
      return "";
    })
    .join("");
}

function Heading({ level, children }) {
  const Tag = `h${level}`;
  const id = headingId(textOf(children));
  const styles = {
    1: "text-2xl font-bold text-slate-800 mb-2",
    2: "text-xl font-semibold text-slate-800 mt-8 mb-3 pt-2 border-t border-slate-200 scroll-mt-4",
    3: "text-base font-semibold text-slate-800 mt-6 mb-2 scroll-mt-4",
    4: "text-sm font-semibold text-slate-700 mt-4 mb-1",
  };
  return (
    <Tag id={level > 1 ? id : undefined} className={styles[level]}>
      {children}
    </Tag>
  );
}

// "> **Note:** text" and "> **Warning:** text" become coloured boxes.
function Callout({ children }) {
  const text = textOf(children).trim();
  const isWarning = /^warning:/i.test(text);
  const Icon = isWarning ? AlertTriangle : Info;
  return (
    <div
      className={`my-4 flex gap-3 rounded-lg border p-3 text-sm [&_p]:m-0 ${
        isWarning
          ? "border-amber-200 bg-amber-50 text-amber-900"
          : "border-blue-200 bg-blue-50 text-blue-900"
      }`}
    >
      <Icon className="w-4 h-4 mt-0.5 flex-shrink-0" />
      <div className="min-w-0 space-y-2">{children}</div>
    </div>
  );
}

const MARKDOWN_COMPONENTS = {
  h1: (props) => <Heading level={1} {...props} />,
  h2: (props) => <Heading level={2} {...props} />,
  h3: (props) => <Heading level={3} {...props} />,
  h4: (props) => <Heading level={4} {...props} />,
  p: ({ children }) => (
    <p className="my-3 leading-relaxed text-slate-700">{children}</p>
  ),
  ul: ({ children }) => (
    <ul className="my-3 ml-5 list-disc list-outside space-y-1.5 text-slate-700">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="my-3 ml-5 list-decimal list-outside space-y-1.5 text-slate-700">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="leading-relaxed [&>p]:my-1">{children}</li>,
  strong: ({ children }) => (
    <strong className="font-semibold text-slate-900">{children}</strong>
  ),
  a: ({ href = "", children }) => {
    const className = "text-blue-600 hover:text-blue-800 underline underline-offset-2";
    if (href.startsWith("/")) {
      return (
        <Link to={href} className={className}>
          {children}
        </Link>
      );
    }
    if (href.startsWith("#")) {
      return (
        <a href={href} className={className}>
          {children}
        </a>
      );
    }
    return (
      <a href={href} target="_blank" rel="noreferrer noopener" className={className}>
        {children}
      </a>
    );
  },
  blockquote: Callout,
  code: ({ children }) => (
    <code className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 text-[0.85em] break-words">
      {children}
    </code>
  ),
  pre: ({ children }) => (
    <pre className="my-4 p-3 rounded-lg bg-slate-900 text-slate-100 text-sm overflow-x-auto [&>code]:bg-transparent [&>code]:text-inherit [&>code]:p-0 [&>code]:break-normal">
      {children}
    </pre>
  ),
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full text-sm text-left">{children}</table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="bg-slate-50 text-slate-600">{children}</thead>
  ),
  th: ({ children }) => (
    <th className="px-3 py-2 font-semibold border-b border-slate-200 whitespace-nowrap">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="px-3 py-2 border-b border-slate-100 align-top text-slate-700">
      {children}
    </td>
  ),
  hr: () => <hr className="my-6 border-slate-200" />,
};

function SideNav({ current, onPick }) {
  return (
    <nav className="space-y-5">
      {GROUPS.map((group) => (
        <div key={group.title}>
          <p className="px-3 mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
            {group.title}
          </p>
          <ul>
            {group.pages.map((page) => (
              <li key={page.slug}>
                <Link
                  to={`/docs/${page.slug}`}
                  onClick={onPick}
                  className={`block px-3 py-1.5 rounded-lg text-sm transition-colors ${
                    page.slug === current
                      ? "bg-blue-600 text-white"
                      : "text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {page.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export default function Docs() {
  const { slug } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const topRef = useRef(null);
  const [query, setQuery] = useState("");

  const page = getPage(slug || FIRST_SLUG);
  const results = useMemo(() => searchPages(query), [query]);
  const body = useMemo(
    () => (page ? page.body.replaceAll("{{SERVER}}", window.location.origin) : ""),
    [page],
  );
  const sections = useMemo(() => pageSections(body), [body]);

  // A new page starts at the top. A link with #section goes to that section.
  useEffect(() => {
    if (location.hash) {
      document.getElementById(location.hash.slice(1))?.scrollIntoView();
    } else {
      topRef.current?.scrollIntoView();
    }
  }, [slug, location.hash]);

  if (!page) return <Navigate to="/docs" replace />;

  const index = PAGES.findIndex((p) => p.slug === page.slug);
  const previous = PAGES[index - 1];
  const next = PAGES[index + 1];

  return (
    <div ref={topRef} className="flex flex-col lg:flex-row max-w-7xl mx-auto">
      {/* Page list */}
      <aside className="lg:w-72 lg:flex-shrink-0 lg:sticky lg:top-0 lg:self-start lg:max-h-[100dvh] lg:overflow-y-auto p-4 lg:p-6 lg:pr-2">
        <h1 className="text-2xl font-bold text-slate-800">Help</h1>
        <p className="text-slate-500 text-sm mt-1 mb-4">
          How to use Drishti on the web, the desktop and Android
        </p>

        <div className="relative mb-4">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search help"
            className="w-full pl-9 pr-8 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {query ? (
          <div className="space-y-1">
            <p className="px-3 text-xs text-slate-500">
              {results.length
                ? `${results.length} ${results.length === 1 ? "page" : "pages"} found`
                : "Nothing found. Try another word."}
            </p>
            {results.map((result) => (
              <Link
                key={result.slug}
                to={`/docs/${result.slug}`}
                onClick={() => setQuery("")}
                className="block px-3 py-2 rounded-lg hover:bg-slate-200"
              >
                <p className="text-sm font-medium text-slate-800">{result.title}</p>
                <p className="text-xs text-slate-500 line-clamp-2">{result.snippet}</p>
              </Link>
            ))}
          </div>
        ) : (
          <>
            {/* Small screens get a dropdown, so the text is not pushed far down. */}
            <select
              value={page.slug}
              onChange={(e) => navigate(`/docs/${e.target.value}`)}
              aria-label="Help page"
              className="lg:hidden w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {GROUPS.map((group) => (
                <optgroup key={group.title} label={group.title}>
                  {group.pages.map((p) => (
                    <option key={p.slug} value={p.slug}>
                      {p.title}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <div className="hidden lg:block">
              <SideNav current={page.slug} />
            </div>
          </>
        )}
      </aside>

      {/* The page */}
      <article className="flex-1 min-w-0 p-4 lg:p-6">
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5 md:p-8">
          <p className="text-xs font-semibold uppercase tracking-wide text-blue-600 mb-1">
            {page.group}
          </p>

          {sections.length > 2 && (
            <div className="hidden xl:block xl:float-right xl:w-56 xl:ml-6 mb-4 p-3 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-1">
                On this page
              </p>
              <ul className="space-y-1">
                {sections.map((section) => (
                  <li key={section.id}>
                    <a
                      href={`#${section.id}`}
                      className="text-sm text-slate-600 hover:text-blue-600"
                    >
                      {section.text}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {body ? (
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
              {body}
            </ReactMarkdown>
          ) : (
            <p className="text-slate-500">This page is not written yet.</p>
          )}

          <div className="clear-both mt-10 pt-4 border-t border-slate-200 flex justify-between gap-4">
            {previous ? (
              <Link
                to={`/docs/${previous.slug}`}
                className="inline-flex items-center gap-2 text-sm text-blue-600 hover:text-blue-800"
              >
                <ArrowLeft className="w-4 h-4 flex-shrink-0" />
                <span>{previous.title}</span>
              </Link>
            ) : (
              <span />
            )}
            {next && (
              <Link
                to={`/docs/${next.slug}`}
                className="inline-flex items-center gap-2 text-sm text-blue-600 hover:text-blue-800 text-right"
              >
                <span>{next.title}</span>
                <ArrowRight className="w-4 h-4 flex-shrink-0" />
              </Link>
            )}
          </div>
        </div>
      </article>
    </div>
  );
}
